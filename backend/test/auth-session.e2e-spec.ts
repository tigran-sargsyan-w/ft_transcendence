import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { AuthService, hashToken } from '../src/modules/auth/auth.service.js';
import { PrismaService } from '../src/shared/prisma/prisma.service.js';

describe('Sessions (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  const email = 'session-e2e@example.com';
  const password = 'password123';

  const invalidCredentials = {
    error: {
      code: 'AUTH_INVALID_CREDENTIALS',
      message: 'Invalid credentials',
    },
  };

  // Returns the `sid` cookie value set by a successful login.
  async function login() {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    const cookie = response.get('Set-Cookie')?.[0] ?? '';

    return cookie.split(';')[0].replace('sid=', '');
  }

  beforeAll(async () => {
    // The login rate limit has its own spec (auth-throttle); these tests log
    // in more often than it allows.
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);

    await app.init();

    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await prisma.user.deleteMany({ where: { email } });

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password })
      .expect(201);
  });

  afterEach(async () => {
    // Sessions go with the user (onDelete: Cascade).
    await prisma.user.deleteMany({ where: { email } });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('logs in, sets the session cookie and stores only its hash', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: ' Session-E2E@Example.com ', password })
      .expect(200);

    expect(response.body.data.email).toBe(email);
    expect(response.body.data).toHaveProperty('id');
    expect(response.body.data.displayName).toBe(
      `User ${response.body.data.id.slice(0, 8)}`,
    );
    expect(response.body.data.avatarUrl).toBeNull();
    expect(response.body.data).not.toHaveProperty('passwordHash');

    const cookie = response.get('Set-Cookie')?.[0] ?? '';

    expect(cookie).toMatch(/^sid=[\w-]+;/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=');

    const token = cookie.split(';')[0].replace('sid=', '');
    const sessions = await prisma.session.findMany({
      where: { user: { email } },
    });

    expect(sessions).toHaveLength(1);
    expect(sessions[0].tokenHash).toBe(hashToken(token));
    expect(sessions[0].tokenHash).not.toBe(token);
  });

  it('answers a wrong password and an unknown email the same way', async () => {
    const wrongPassword = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrong-password' })
      .expect(401);

    const unknownEmail = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'nobody-e2e@example.com', password })
      .expect(401);

    expect(wrongPassword.body).toEqual(invalidCredentials);
    expect(unknownEmail.body).toEqual(invalidCredentials);
    expect(wrongPassword.get('Set-Cookie')).toBeUndefined();
  });

  it('creates a new session at each login', async () => {
    const first = await login();
    const second = await login();

    expect(first).not.toBe(second);
    expect(await prisma.session.count({ where: { user: { email } } })).toBe(2);
  });

  it('rejects unknown login fields', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password, remember: true })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual({
      remember: ['property remember should not exist'],
    });
  });

  it('ignores form-encoded bodies, as a cross-site form would send', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .type('form')
      .send({ email, password })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.get('Set-Cookie')).toBeUndefined();
  });

  it('returns the current user with a valid session', async () => {
    const token = await login();

    const response = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `sid=${token}`)
      .expect(200);

    expect(response.body.data.email).toBe(email);
    expect(response.body.data.displayName).toMatch(/^User [0-9a-f]{8}$/);
    expect(response.body.data.avatarUrl).toBeNull();
    expect(response.body.data).not.toHaveProperty('passwordHash');
  });

  it('refuses the current user without a session', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .expect(401);

    expect(response.body).toEqual({
      error: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
    });
  });

  it('refuses a made-up session cookie', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', 'sid=made-up-token')
      .expect(401);
  });

  it('logs out: deletes the session and clears the cookie', async () => {
    const token = await login();

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', `sid=${token}`)
      .expect(204);

    expect(response.text).toBe('');
    expect(response.get('Set-Cookie')?.[0]).toMatch(
      /^sid=;.*Expires=Thu, 01 Jan 1970/,
    );

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `sid=${token}`)
      .expect(401);
  });

  it('refuses a logout without a session', async () => {
    await request(app.getHttpServer()).post('/api/v1/auth/logout').expect(401);
  });

  it('announces the session that a logout ends', async () => {
    const token = await login();
    const ended: string[] = [];
    const subscription = app
      .get(AuthService)
      .sessionEnded$.subscribe((hash) => ended.push(hash));

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', `sid=${token}`)
      .expect(204);

    subscription.unsubscribe();

    expect(ended).toEqual([hashToken(token)]);
  });

  it('finds a session with its expiry date', async () => {
    const token = await login();
    const authService = app.get(AuthService);
    const stored = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashToken(token) },
    });

    expect(await authService.findSession(token)).toEqual({
      tokenHash: hashToken(token),
      expiresAt: stored.expiresAt,
      user: expect.objectContaining({ email }),
    });
    expect(await authService.findSession('made-up-token')).toBeNull();
    expect(await authService.findSession(undefined)).toBeNull();
  });

  it('refuses an expired session and deletes it', async () => {
    const token = await login();

    await prisma.session.update({
      where: { tokenHash: hashToken(token) },
      data: { expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    });

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `sid=${token}`)
      .expect(401);

    expect(
      await prisma.session.count({ where: { tokenHash: hashToken(token) } }),
    ).toBe(0);
  });

  // GET /auth/session: the startup check of the frontend. An anonymous
  // visitor is a normal state, so it answers 200 instead of 401.
  async function session(cookie?: string) {
    const call = request(app.getHttpServer()).get('/api/v1/auth/session');
    if (cookie) call.set('Cookie', cookie);
    const response = await call.expect(200);
    expect(response.get('Cache-Control')).toBe('no-store');
    return response.body;
  }

  it('gives the session user, the same object as /auth/me', async () => {
    const token = await login();
    const me = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `sid=${token}`)
      .expect(200);

    expect(await session(`sid=${token}`)).toEqual({
      data: { user: me.body.data },
    });
  });

  it('gives no user without a session or with a made-up one', async () => {
    expect(await session()).toEqual({ data: { user: null } });
    expect(await session('sid=made-up-token')).toEqual({
      data: { user: null },
    });
  });

  it('gives no user after a logout or once the session expired', async () => {
    const loggedOut = await login();
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', `sid=${loggedOut}`)
      .expect(204);
    expect(await session(`sid=${loggedOut}`)).toEqual({
      data: { user: null },
    });

    const expired = await login();
    await prisma.session.update({
      where: { tokenHash: hashToken(expired) },
      data: { expiresAt: new Date(Date.now() - 60 * 1000) },
    });
    expect(await session(`sid=${expired}`)).toEqual({ data: { user: null } });
    expect(
      await prisma.session.count({ where: { tokenHash: hashToken(expired) } }),
    ).toBe(0);
  });
});
