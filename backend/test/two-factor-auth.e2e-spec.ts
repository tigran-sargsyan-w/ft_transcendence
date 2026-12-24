import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { generate } from 'otplib';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { GithubProvider, type GithubConfig } from '../src/modules/auth/oauth/github-provider.js';
import { FLOW_COOKIE } from '../src/modules/auth/oauth/oauth-flow.js';
import { TWO_FACTOR_COOKIE, TWO_FACTOR_MAX_ATTEMPTS } from '../src/modules/auth/two-factor/two-factor-challenges.js';
import { PrismaService } from '../src/shared/prisma/prisma.service.js';

const prefix = '/api/v1/auth';
const password = 'synthetic-password-198';
const email = 'two-factor-198-e2e@example.test';
const github: GithubConfig = {
  clientId: 'SyntheticClient198', clientSecret: 'synthetic-secret-198-only',
  origin: 'https://localhost:8443', redirectUri: 'https://localhost:8443/api/v1/auth/oauth/github/callback',
};
function cookie(response: request.Response, name: string) {
  const values = response.headers['set-cookie'] as unknown as string[] | undefined;
  return values?.find(value => value.startsWith(name + '='))?.split(';')[0] ?? '';
}
function code(secret: string, offset = 0) {
  return generate({ secret, epoch: Math.floor(Date.now() / 1000) + offset,
    algorithm: 'sha1', digits: 6, period: 30 });
}

describe('Complete two-factor authentication (e2e)', { timeout: 30_000 }, () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let directory: string;
  let url: string;
  const sockets: Socket[] = [];
  const oldKeyPath = process.env.TWO_FACTOR_ENCRYPTION_KEY_FILE;
  const http = () => request(app.getHttpServer());
  const keyPath = () => join(directory, 'key');
  const provider = {
    configuration: () => github, requireConfiguration: () => github,
    authorize: new GithubProvider().authorize,
    exchange: async () => 'synthetic-token-198',
    identity: async () => ({ subject: '198000001', login: 'test-198' }),
    verifiedEmail: async () => email,
  };

  beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'ft-2fa-e2e-'));
    writeFileSync(keyPath(), randomBytes(32).toString('base64url'), { mode: 0o600 });
    process.env.TWO_FACTOR_ENCRYPTION_KEY_FILE = keyPath();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GithubProvider).useValue(provider)
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureApp(app);
    await app.listen(0);
    const { port } = app.getHttpServer().address() as AddressInfo;
    url = `http://127.0.0.1:${port}`;
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => { await prisma.user.deleteMany({ where: { email } }); });
  afterEach(async () => {
    sockets.splice(0).forEach(socket => socket.close());
    await prisma.user.deleteMany({ where: { email } });
  });
  afterAll(async () => {
    if (app) await app.close();
    if (oldKeyPath === undefined) delete process.env.TWO_FACTOR_ENCRYPTION_KEY_FILE;
    else process.env.TWO_FACTOR_ENCRYPTION_KEY_FILE = oldKeyPath;
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  const login = () => http().post(prefix + '/login').send({ email, password });
  const me = (sid: string) => http().get(prefix + '/me').set('Cookie', sid);
  const verify = (challenge: string, method: 'totp' | 'recovery', value: string) =>
    http().post(prefix + '/2fa/verify').set('Cookie', challenge).send({ method, code: value });
  const status = (sid: string) => http().get(prefix + '/2fa/status').set('Cookie', sid);

  async function local() {
    await http().post(prefix + '/register').send({ email, password }).expect(201);
    return cookie(await login().expect(200), 'sid');
  }
  async function oauth() {
    const start = await http().get(prefix + '/oauth/github/start').expect(303);
    const state = new URL(start.headers.location).searchParams.get('state');
    return http().get(prefix + '/oauth/github/callback').query({ state, code: 'synthetic-code' })
      .set('Cookie', cookie(start, FLOW_COOKIE)).expect(303);
  }
  async function setup(sid: string, credentials: object = { password }) {
    const response = await http().post(prefix + '/2fa/setup').set('Cookie', sid).send(credentials).expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(response.body.data.uri).toContain('otpauth://totp/');
    expect(response.body.data).not.toHaveProperty('challengeToken');
    return { secret: response.body.data.secret as string, challenge: cookie(response, TWO_FACTOR_COOKIE) };
  }
  async function enroll(sid: string, credentials: object = { password }) {
    const { secret, challenge } = await setup(sid, credentials);
    // Use the previous valid step, so the current one is available immediately
    // after enrollment. Pin Date.now only during this verification to avoid a
    // 30-second boundary race in the test. The real database is unchanged.
    const now = Date.now();
    const first = await generate({ secret, epoch: Math.floor(now / 1000) - 30,
      algorithm: 'sha1', digits: 6, period: 30 });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const response = await http().post(prefix + '/2fa/enable').set('Cookie', `${sid}; ${challenge}`)
        .send({ code: first }).expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const codes = response.body.data.recoveryCodes as string[];
      expect(codes).toHaveLength(8);
      expect(new Set(codes).size).toBe(8);
      return { secret, codes };
    } finally { clock.mockRestore(); }
  }
  async function pending() {
    const result = await login().expect(200);
    expect(result.body.data).toEqual({ twoFactorRequired: true });
    expect(cookie(result, 'sid')).toBe('sid=');
    const challenge = cookie(result, TWO_FACTOR_COOKIE);
    expect(challenge).toMatch(/=[A-Za-z0-9_-]{43}$/);
    expect(result.text).not.toContain(challenge.split('=')[1]);
    return challenge;
  }

  it('keeps existing login unchanged and requires a session and password for enrollment', async () => {
    const sid = await local();
    expect((await status(sid).expect(200)).body.data).toEqual({ enabled: false, hasPassword: true, recoveryCodesRemaining: 0 });
    await http().get(prefix + '/2fa/status').expect(401);
    await http().post(prefix + '/2fa/setup').set('Cookie', sid).send({ password: 'wrong-password' }).expect(401);
    await http().post(prefix + '/2fa/enable').set('Cookie', sid).send({ code: '123456' }).expect(401);
    await me(sid).expect(200);
  });

  it('binds enrollment to the original session and revokes existing sessions on enable', async () => {
    const sid = await local();
    const other = cookie(await login().expect(200), 'sid');
    const setupResult = await setup(sid);
    await http().post(prefix + '/2fa/enable').set('Cookie', `${other}; ${setupResult.challenge}`)
      .send({ code: await code(setupResult.secret) }).expect(401);
    const ended: string[] = [];
    const subscription = app.get(AuthService).sessionEnded$.subscribe(hash => ended.push(hash));
    try { await enroll(sid); } finally { subscription.unsubscribe(); }
    await me(sid).expect(401);
    await me(other).expect(401);
    expect(ended).toHaveLength(2);
    const stored = await prisma.user.findUniqueOrThrow({ where: { email }, include: { sessions: true, twoFactor: { include: { recoveryCodes: true } } } });
    expect(stored.sessions).toHaveLength(0);
    expect(stored.twoFactor?.encryptedSecret).toMatch(/^v1\./);
    expect(stored.twoFactor?.recoveryCodes).toHaveLength(8);
    expect(stored.twoFactor?.recoveryCodes.every(row => row.codeHash.startsWith('$argon2id$'))).toBe(true);
  });

  it('does not issue sid before TOTP verification and rejects reuse of challenge and code', async () => {
    const enrolled = await enroll(await local());
    const challenge = await pending();
    await me(challenge).expect(401);
    await http().get(prefix + '/2fa/status').set('Cookie', challenge).expect(401);
    await verify(challenge, 'totp', 'invalid').expect(401);
    const value = await code(enrolled.secret);
    const completed = await verify(challenge, 'totp', value).expect(200);
    const sid = cookie(completed, 'sid');
    expect((await me(sid).expect(200)).body.data.email).toBe(email);
    await verify(challenge, 'totp', value).expect(401);
    await verify(await pending(), 'totp', value).expect(401);
  });

  it('uses recovery codes exactly once and disables 2FA with password plus recovery', async () => {
    const { codes } = await enroll(await local());
    const sid = cookie(await verify(await pending(), 'recovery', codes[0]).expect(200), 'sid');
    expect((await status(sid).expect(200)).body.data.recoveryCodesRemaining).toBe(7);
    await verify(await pending(), 'recovery', codes[0]).expect(401);
    await http().post(prefix + '/2fa/disable').set('Cookie', sid)
      .send({ method: 'recovery', code: codes[1], password: 'wrong-password' }).expect(401);
    await http().post(prefix + '/2fa/disable').set('Cookie', sid)
      .send({ method: 'recovery', code: codes[1], password }).expect(204);
    await me(sid).expect(401);
    const response = await login().expect(200);
    expect(response.body.data.email).toBe(email);
    expect((await status(cookie(response, 'sid')).expect(200)).body.data.enabled).toBe(false);
  });

  it('regenerates recovery codes only with a fresh TOTP and invalidates the old set', async () => {
    const { secret, codes } = await enroll(await local());
    const sid = cookie(await verify(await pending(), 'recovery', codes[0]).expect(200), 'sid');
    const response = await http().post(prefix + '/2fa/recovery-codes').set('Cookie', sid)
      .send({ password, code: await code(secret) }).expect(200);
    expect(response.body.data.recoveryCodes).toHaveLength(8);
    await verify(await pending(), 'recovery', codes[1]).expect(401);
    await verify(await pending(), 'recovery', response.body.data.recoveryCodes[0]).expect(200);
  });

  it('allows repeated successful logins beyond the account attempt limit', async () => {
    const { secret, codes } = await enroll(await local());
    let sid = '';
    for (const recovery of codes) {
      sid = cookie(await verify(await pending(), 'recovery', recovery).expect(200), 'sid');
      await me(sid).expect(200);
      if (recovery !== codes[codes.length - 1]) {
        await http().post(prefix + '/logout').set('Cookie', sid).expect(204);
      }
    }
    const regenerated = await http().post(prefix + '/2fa/recovery-codes').set('Cookie', sid)
      .send({ password, code: await code(secret) }).expect(200);
    await http().post(prefix + '/logout').set('Cookie', sid).expect(204);
    const fresh = regenerated.body.data.recoveryCodes as string[];
    expect(fresh).toHaveLength(8);
    // Twelve successful logins within one budget window, without reusing codes.
    for (const recovery of fresh.slice(0, 4)) {
      const authenticated = cookie(await verify(await pending(), 'recovery', recovery).expect(200), 'sid');
      await me(authenticated).expect(200);
      await http().post(prefix + '/logout').set('Cookie', authenticated).expect(204);
    }
  });

  it('blocks new challenges after ten failed verifications even across replacements', async () => {
    const { codes } = await enroll(await local());
    const sid = cookie(await verify(await pending(), 'recovery', codes[0]).expect(200), 'sid');
    await http().post(prefix + '/logout').set('Cookie', sid).expect(204);
    // A consumed recovery code is deterministically invalid and cannot be reused.
    for (let i = 0; i < TWO_FACTOR_MAX_ATTEMPTS; i++) {
      const response = await verify(await pending(), 'recovery', codes[0]).expect(401);
      expect(cookie(response, 'sid')).toBe('');
    }
    const limited = await login().expect(429);
    expect(limited.body.error.code).toBe('TWO_FACTOR_LIMITED');
    expect(cookie(limited, 'sid')).toBe('');
  });

  it('requires 2FA after GitHub OAuth for a passwordless account', async () => {
    const first = await oauth();
    expect(first.headers.location).toBe('/dashboard');
    const { codes } = await enroll(cookie(first, 'sid'), {});
    const next = await oauth();
    expect(next.headers.location).toBe('/?twoFactor=required');
    expect(cookie(next, 'sid')).toBe('sid=');
    const challenge = cookie(next, TWO_FACTOR_COOKIE);
    await me(challenge).expect(401);
    const verified = await verify(challenge, 'recovery', codes[0]).expect(200);
    expect((await me(cookie(verified, 'sid')).expect(200)).body.data.email).toBe(email);
  });

  it('applies the same second factor to both login methods for a linked account', async () => {
    const sid = await local();
    const link = await http().post(prefix + '/oauth/github/link').set('Cookie', sid).send({ password }).expect(200);
    const state = new URL(link.body.data.authorizationUrl).searchParams.get('state');
    const linked = await http().get(prefix + '/oauth/github/callback').query({ state, code: 'synthetic-code' })
      .set('Cookie', `${sid}; ${cookie(link, FLOW_COOKIE)}`).expect(303);
    expect(linked.headers.location).toBe('/profile?oauth=linked');
    const { codes } = await enroll(sid);
    const first = await pending();
    const next = await oauth();
    expect(next.headers.location).toBe('/?twoFactor=required');
    await verify(first, 'recovery', codes[0]).expect(401);
    const response = await verify(cookie(next, TWO_FACTOR_COOKIE), 'recovery', codes[0]).expect(200);
    expect((await me(cookie(response, 'sid')).expect(200)).body.data.email).toBe(email);
  });

  it('disconnects old sockets on enrollment and refuses a challenge-only handshake', async () => {
    const sid = await local();
    const socket = io(url, { transports: ['websocket'], reconnection: false, forceNew: true,
      autoConnect: false, timeout: 5000, extraHeaders: { cookie: sid } });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
      socket.connect();
    });
    const disconnected = new Promise<string>(resolve => socket.once('disconnect', resolve));
    await enroll(sid);
    expect(await disconnected).toBe('io server disconnect');
    const challenge = await pending();
    const pendingSocket = io(url, { transports: ['websocket'], reconnection: false, forceNew: true,
      autoConnect: false, timeout: 5000, extraHeaders: { cookie: challenge } });
    sockets.push(pendingSocket);
    const error = await new Promise<string>((resolve, reject) => {
      pendingSocket.once('connect', () => reject(new Error('Challenge granted a socket')));
      pendingSocket.once('connect_error', (err: Error & { data?: { code: string } }) => resolve(err.data?.code ?? 'NO_DATA'));
      pendingSocket.connect();
    });
    expect(error).toBe('UNAUTHORIZED');
  });

  it('fails closed if the Vault key is unavailable during enrollment', async () => {
    const sid = await local();
    process.env.TWO_FACTOR_ENCRYPTION_KEY_FILE = join(directory, 'missing');
    try {
      await http().post(prefix + '/2fa/setup').set('Cookie', sid).send({ password }).expect(503);
      expect((await status(sid).expect(200)).body.data.enabled).toBe(false);
    } finally { process.env.TWO_FACTOR_ENCRYPTION_KEY_FILE = keyPath(); }
  });
});
