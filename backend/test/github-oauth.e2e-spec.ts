import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { GithubProvider, oauthUnavailable, type GithubConfig } from '../src/modules/auth/oauth/github-provider.js';
import { FLOW_COOKIE } from '../src/modules/auth/oauth/oauth-flow.js';
import { PrismaService } from '../src/shared/prisma/prisma.service.js';

const email = 'oauth197-e2e@example.test';
const otherEmail = 'oauth197-other-e2e@example.test';
const password = 'test-password-197';
const config: GithubConfig = {
  clientId: 'Ov23SyntheticClient197',
  clientSecret: 'synthetic-client-secret-197',
  origin: 'https://localhost:8443',
  redirectUri: 'https://localhost:8443/api/v1/auth/oauth/github/callback',
};
const prefix = '/api/v1/auth';
const provider = {
  configuration: vi.fn(),
  requireConfiguration: vi.fn(),
  authorize: new GithubProvider().authorize,
  exchange: vi.fn(),
  identity: vi.fn(),
  verifiedEmail: vi.fn(),
};

function cookie(response: request.Response, name: string) {
  const values = response.headers['set-cookie'] as unknown as string[] | undefined;
  return values?.find(value => value.startsWith(name + '='))?.split(';')[0] ?? '';
}

describe('GitHub OAuth with real local accounts and sessions (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  async function cleanup() {
    await prisma.user.deleteMany({ where: { email: { in: [email, otherEmail] } } });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GithubProvider).useValue(provider)
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await cleanup();
    provider.configuration.mockReset().mockReturnValue(config);
    provider.requireConfiguration.mockReset().mockReturnValue(config);
    provider.exchange.mockReset().mockResolvedValue('gho_test_only_token');
    provider.identity.mockReset().mockResolvedValue({ subject: '197000001', login: 'oauth-test-user' });
    provider.verifiedEmail.mockReset().mockResolvedValue(email);
  });

  afterEach(cleanup);
  afterAll(async () => { if (app) await app.close(); });

  async function start() {
    const result = await http().get(prefix + '/oauth/github/start').expect(303);
    const url = new URL(result.headers.location);
    expect(url.origin).toBe('https://github.com');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(result.headers['cache-control']).toBe('no-store');
    const flowCookie = cookie(result, FLOW_COOKIE);
    expect(flowCookie).not.toBe('');
    const raw = result.headers['set-cookie'] as unknown as string[];
    expect(raw[0]).toContain('HttpOnly');
    expect(raw[0]).toContain('Secure');
    expect(raw[0]).toContain('SameSite=Lax');
    return { state: url.searchParams.get('state')!, flowCookie };
  }

  const callback = (state: string, cookies: string, code = 'provider-code') =>
    http().get(prefix + '/oauth/github/callback').query({ state, code }).set('Cookie', cookies);

  async function oauthLogin() {
    const flow = await start();
    const result = await callback(flow.state, flow.flowCookie).expect(303);
    expect(result.headers.location).toBe('/dashboard');
    const sid = cookie(result, 'sid');
    expect(sid).not.toBe('');
    return sid;
  }

  async function localLogin(address = email) {
    await http().post(prefix + '/register').send({ email: address, password }).expect(201);
    return cookie(await http().post(prefix + '/login').send({ email: address, password }).expect(200), 'sid');
  }

  async function me(sid: string) {
    return (await http().get(prefix + '/me').set('Cookie', sid).expect(200)).body.data;
  }

  it('creates one passwordless local user and an existing-style session', async () => {
    const sid = await oauthLogin();
    const user = await me(sid);
    expect(user.email).toBe(email);
    expect(user).not.toHaveProperty('passwordHash');
    expect(user).not.toHaveProperty('access_token');
    const stored = await prisma.user.findUniqueOrThrow({ where: { email }, include: { oauthIdentities: true, sessions: true } });
    expect(stored.passwordHash).toBeNull();
    expect(stored.oauthIdentities).toHaveLength(1);
    expect(stored.oauthIdentities[0].providerUserId).toBe('197000001');
    expect(stored.sessions).toHaveLength(1);
    expect(stored.sessions[0].tokenHash).not.toBe(sid.replace('sid=', ''));
    await http().post(prefix + '/logout').set('Cookie', sid).expect(204);
    await http().get(prefix + '/me').set('Cookie', sid).expect(401);
  });

  it('resolves returning users by stable provider ID despite changed email or username', async () => {
    const first = await me(await oauthLogin());
    provider.identity.mockResolvedValue({ subject: '197000001', login: 'new-name' });
    provider.verifiedEmail.mockResolvedValue(otherEmail);
    const second = await me(await oauthLogin());
    expect(second.id).toBe(first.id);
    expect(second.email).toBe(email);
    expect(await prisma.user.count({ where: { email: { in: [email, otherEmail] } } })).toBe(1);
    expect(provider.verifiedEmail).toHaveBeenCalledTimes(1);
  });

  it('cannot use a local password, including the dummy password, on an OAuth-only account', async () => {
    await oauthLogin();
    for (const candidate of [password, 'dummy-password']) {
      await http().post(prefix + '/login').send({ email, password: candidate }).expect(401);
    }
  });

  it('does not merge a verified email with an existing local account', async () => {
    const sid = await localLogin();
    const id = (await me(sid)).id;
    const flow = await start();
    const result = await callback(flow.state, flow.flowCookie).expect(303);
    expect(result.headers.location).toBe('/?oauth=failed');
    expect(cookie(result, 'sid')).toBe('');
    expect(await prisma.oAuthIdentity.count({ where: { userId: id } })).toBe(0);
    expect((await me(sid)).id).toBe(id);
  });

  it('rejects first-time signup without a verified primary email', async () => {
    provider.verifiedEmail.mockResolvedValue(null);
    const flow = await start();
    expect((await callback(flow.state, flow.flowCookie).expect(303)).headers.location).toBe('/?oauth=failed');
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it('rejects wrong-browser state without consuming the legitimate flow, and rejects replay', async () => {
    const flow = await start();
    const other = await start();
    expect((await callback(flow.state, other.flowCookie).expect(303)).headers.location).toBe('/?oauth=failed');
    expect(provider.exchange).not.toHaveBeenCalled();
    expect((await callback(flow.state, flow.flowCookie).expect(303)).headers.location).toBe('/dashboard');
    expect((await callback(flow.state, flow.flowCookie).expect(303)).headers.location).toBe('/?oauth=failed');
    expect(provider.exchange).toHaveBeenCalledTimes(1);
  });

  it('rejects repeated query parameters before calling GitHub', async () => {
    const flow = await start();
    const result = await http().get(prefix + '/oauth/github/callback')
      .query({ state: [flow.state, flow.state], code: 'provider-code' })
      .set('Cookie', flow.flowCookie).expect(303);
    expect(result.headers.location).toBe('/?oauth=failed');
    expect(provider.exchange).not.toHaveBeenCalled();
  });

  it('handles cancellation and consumes the flow without a session', async () => {
    const flow = await start();
    const result = await http().get(prefix + '/oauth/github/callback')
      .query({ state: flow.state, error: 'access_denied' }).set('Cookie', flow.flowCookie).expect(303);
    expect(result.headers.location).toBe('/?oauth=cancelled');
    expect(cookie(result, 'sid')).toBe('');
    expect(provider.exchange).not.toHaveBeenCalled();
    expect((await callback(flow.state, flow.flowCookie).expect(303)).headers.location).toBe('/?oauth=failed');
  });

  it('returns a fixed failure redirect for provider errors', async () => {
    provider.exchange.mockRejectedValue(new Error('secret-provider-detail'));
    const flow = await start();
    const result = await callback(flow.state, flow.flowCookie).expect(303);
    expect(result.headers.location).toBe('/?oauth=failed');
    expect(result.text).not.toContain('secret-provider-detail');
    expect(cookie(result, 'sid')).toBe('');
  });

  it('blocks starting a login from an authenticated browser', async () => {
    const sid = await localLogin();
    await http().get(prefix + '/oauth/github/start').set('Cookie', sid).expect(409);
  });

  it('requires an authenticated session and password confirmation for linking', async () => {
    await http().get(prefix + '/oauth/connections').expect(401);
    await http().post(prefix + '/oauth/github/link').send({ password }).expect(401);
    const sid = await localLogin();
    await http().post(prefix + '/oauth/github/link').set('Cookie', sid).send({ password: 'wrong-password' }).expect(401);
  });

  it('links and unlinks an existing local user, preserving the local account', async () => {
    const sid = await localLogin();
    const id = (await me(sid)).id;
    const link = await http().post(prefix + '/oauth/github/link').set('Cookie', sid).send({ password }).expect(200);
    const state = new URL(link.body.data.authorizationUrl).searchParams.get('state')!;
    const result = await callback(state, sid + '; ' + cookie(link, FLOW_COOKIE)).expect(303);
    expect(result.headers.location).toBe('/profile?oauth=linked');
    expect(cookie(result, 'sid')).toBe('');
    expect((await me(await oauthLogin())).id).toBe(id);
    expect((await http().get(prefix + '/oauth/connections').set('Cookie', sid).expect(200)).body.data)
      .toEqual({ github: true, hasPassword: true });
    await http().delete(prefix + '/oauth/github/link').set('Cookie', sid).send({ password: 'wrong-password' }).expect(401);
    await http().delete(prefix + '/oauth/github/link').set('Cookie', sid).send({ password }).expect(204);
    expect((await me(sid)).id).toBe(id);
    expect(await prisma.oAuthIdentity.count({ where: { userId: id } })).toBe(0);
  });

  it('rejects a link callback after logout', async () => {
    const sid = await localLogin();
    const link = await http().post(prefix + '/oauth/github/link').set('Cookie', sid).send({ password }).expect(200);
    const state = new URL(link.body.data.authorizationUrl).searchParams.get('state')!;
    await http().post(prefix + '/logout').set('Cookie', sid).expect(204);
    const result = await callback(state, sid + '; ' + cookie(link, FLOW_COOKIE)).expect(303);
    expect(result.headers.location).toBe('/profile?oauth=failed');
    expect(provider.exchange).not.toHaveBeenCalled();
  });

  it('cannot link a provider identity already owned by another user', async () => {
    await oauthLogin();
    const sid = await localLogin(otherEmail);
    const link = await http().post(prefix + '/oauth/github/link').set('Cookie', sid).send({ password }).expect(200);
    const state = new URL(link.body.data.authorizationUrl).searchParams.get('state')!;
    expect((await callback(state, sid + '; ' + cookie(link, FLOW_COOKIE)).expect(303)).headers.location)
      .toBe('/profile?oauth=failed');
    expect(await prisma.oAuthIdentity.count({ where: { providerUserId: '197000001' } })).toBe(1);
  });

  it('does not allow removing the last sign-in method', async () => {
    const sid = await oauthLogin();
    expect((await http().get(prefix + '/oauth/connections').set('Cookie', sid).expect(200)).body.data)
      .toEqual({ github: true, hasPassword: false });
    await http().delete(prefix + '/oauth/github/link').set('Cookie', sid).send({ password: 'dummy-password' }).expect(401);
  });

  it('keeps password authentication working when provider configuration is absent', async () => {
    provider.configuration.mockReturnValue(null);
    provider.requireConfiguration.mockImplementation(() => { throw oauthUnavailable(); });
    expect((await http().get(prefix + '/providers').expect(200)).body.data).toEqual({ github: false });
    await http().get(prefix + '/oauth/github/start').expect(503);
    expect((await me(await localLogin())).email).toBe(email);
  });
});
