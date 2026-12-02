import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/shared/prisma/prisma.service.js';

describe('User registration (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  const email = 'registration-e2e@example.com';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(app);

    await app.init();

    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await prisma.user.deleteMany({
      where: { email },
    });
  });

  afterEach(async () => {
    await prisma.user.deleteMany({
      where: { email },
    });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('registers a user with a normalized email and hashed password', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: '  Registration-E2E@Example.COM ',
        password: 'password123',
      })
      .expect(201);

    expect(response.body.data.email).toBe(email);
    expect(response.body.data).toHaveProperty('id');
    expect(response.body.data).toHaveProperty('createdAt');
    expect(response.body.data).toHaveProperty('updatedAt');

    expect(response.body.data).not.toHaveProperty('password');
    expect(response.body.data).not.toHaveProperty('passwordHash');

    const storedUser = await prisma.user.findUnique({
      where: { email },
    });

    expect(storedUser).not.toBeNull();
    expect(storedUser?.passwordHash).not.toBe('password123');
    expect(storedUser?.passwordHash?.startsWith('$argon2id$')).toBe(true);

    const passwordMatches = await argon2.verify(
      storedUser!.passwordHash!,
      'password123',
    );

    expect(passwordMatches).toBe(true);
  });

  it('gives a default display name and no avatar when none is sent', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'password123' })
      .expect(201);

    expect(response.body.data.displayName).toBe(
      `User ${response.body.data.id.slice(0, 8)}`,
    );
    expect(response.body.data.avatarUrl).toBeNull();
  });

  it('stores the display name trimmed, and HTML as it is', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'password123',
        displayName: '  <b>Ada</b> Lovelace ',
      })
      .expect(201);

    expect(response.body.data.displayName).toBe('<b>Ada</b> Lovelace');

    const storedUser = await prisma.user.findUnique({ where: { email } });

    expect(storedUser?.displayName).toBe('<b>Ada</b> Lovelace');
  });

  it('accepts a display name of 64 characters', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'password123', displayName: 'a'.repeat(64) })
      .expect(201);
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['too long', 'a'.repeat(65)],
    ['not a string', 42],
    ['containing a NUL character', 'a\u0000b'],
  ])('rejects a display name that is %s', async (_label, displayName) => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'password123', displayName })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toHaveProperty('displayName');
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it('rejects invalid registration input', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: 'not-an-email',
        password: '123',
      })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.message).toBe('Request validation failed');
    expect(response.body.error.details).toHaveProperty('email');
    expect(response.body.error.details).toHaveProperty('password');
  });

  it('rejects missing required fields', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({})
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toHaveProperty('email');
    expect(response.body.error.details).toHaveProperty('password');
  });

  it('rejects unknown registration fields', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'password123',
        isAdmin: true,
      })
      .expect(400);

    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details).toEqual({
      isAdmin: ['property isAdmin should not exist'],
    });
  });

  it('rejects a duplicate normalized email', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'password123',
      })
      .expect(201);

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: ' REGISTRATION-E2E@EXAMPLE.COM ',
        password: 'another-password',
      })
      .expect(409);

    expect(response.body).toEqual({
      error: {
        code: 'EMAIL_ALREADY_EXISTS',
        message: 'Email is already registered',
      },
    });
  });
});
