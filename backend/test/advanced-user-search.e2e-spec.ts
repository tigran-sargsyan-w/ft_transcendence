import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/shared/prisma/prisma.service.js';

describe('Advanced user search (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const prefix = 'AdvSearchCase';
  const names = ['Alpha', 'Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Élodie', '100%_\\'];
  const emails = names.map((_, i) => 'advanced-search-e2e-' + i + '@example.com');
  type Account = { id: string; cookie: string; displayName: string; createdAt: Date };
  let accounts: Account[];
  let viewer: Account;
  let accepted: Account[];
  let incoming: Account[];
  let outgoing: Account[];
  let unconnected: Account[];
  let incomingRequestId: string;
  const path = '/api/v1/users/search';
  const http = () => request(app.getHttpServer());

  async function register(email: string, displayName: string, createdAt: Date) {
    const created = await http().post('/api/v1/auth/register')
      .send({ email, displayName, password: 'password123' }).expect(201);
    const login = await http().post('/api/v1/auth/login')
      .send({ email, password: 'password123' }).expect(200);
    const id = created.body.data.id as string;
    await prisma.user.update({ where: { id }, data: { createdAt } });
    return { id, cookie: (login.get('Set-Cookie')?.[0] ?? '').split(';')[0], displayName, createdAt };
  }

  async function send(from: Account, to: Account) {
    const res = await http().post('/api/v1/users/me/friend-requests')
      .set('Cookie', from.cookie).send({ targetUserId: to.id }).expect(201);
    return res.body.data.id as string;
  }

  async function accept(who: Account, id: string) {
    await http().post('/api/v1/users/me/friend-requests/' + id + '/accept')
      .set('Cookie', who.cookie).expect(200);
  }

  const search = (query: Record<string, unknown> = {}, who = viewer) =>
    http().get(path).set('Cookie', who.cookie).query(query);

  const ids = (data: { items: { id: string }[] }) => data.items.map(({ id }) => id);
  const sortedIds = (group: Account[]) => group.map(({ id }) => id).sort();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    accounts = [];
    for (let i = 0; i < names.length; i++) {
      // Deliberate timestamp ties for deterministic sorting.
      accounts.push(await register(emails[i], prefix + names[i], new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 2)))));
    }
    const ordered = [...accounts].sort((a, b) => a.id < b.id ? -1 : 1);
    // Keep the duplicate and special names out of the viewer account so
    // literal matching and name ties are always exercised, regardless of UUIDs.
    for (let i = 0; i < ordered.length; i++) {
      const account = ordered[i];
      account.displayName = prefix + names[i];
      account.createdAt = new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 2)));
      await prisma.user.update({
        where: { id: account.id },
        data: { displayName: account.displayName, createdAt: account.createdAt },
      });
    }
    // Each relationship category exercises both sides of the canonical pair.
    viewer = ordered[4];
    accepted = [ordered[0], ordered[8]];
    incoming = [ordered[1], ordered[7]];
    outgoing = [ordered[2], ordered[6]];
    unconnected = [ordered[3], ordered[5]];
    for (const other of accepted) await accept(other, await send(viewer, other));
    incomingRequestId = await send(incoming[0], viewer);
    await send(incoming[1], viewer);
    for (const other of outgoing) await send(viewer, other);
    // A friendship between two strangers must not affect viewer's filters.
    await accept(unconnected[1], await send(unconnected[0], unconnected[1]));
  }, 30_000);

  afterAll(async () => {
    if (app) {
      if (prisma) await prisma.user.deleteMany({ where: { email: { in: emails } } });
      await app.close();
    }
  });

  it('requires authentication and preserves the UUID profile route and legacy array contract', async () => {
    await http().get(path).expect(401);
    const other = accepted[0];
    const profile = await http().get('/api/v1/users/' + other.id).set('Cookie', viewer.cookie).expect(200);
    expect(profile.body.data).toEqual({ id: other.id, displayName: other.displayName, avatarUrl: null });
    const legacy = await http().get('/api/v1/users').set('Cookie', viewer.cookie)
      .query({ search: prefix, limit: 20 }).expect(200);
    expect(Array.isArray(legacy.body.data)).toBe(true);
    expect(legacy.body.data).toHaveLength(8);
  });

  it('allows omitted or blank text and returns public fields only', async () => {
    const omitted = (await search().expect(200)).body.data;
    const blank = (await search({ search: '   ' }).expect(200)).body.data;
    expect(omitted).toEqual(blank);
    expect(omitted.pagination).toMatchObject({ page: 1, limit: 10 });
    const result = (await search({ search: '  advsearchcase  ', limit: 20 }).expect(200)).body.data;
    expect(result.pagination).toEqual({ page: 1, limit: 20, total: 8, totalPages: 1 });
    expect(ids(result).sort()).toEqual(sortedIds(accounts.filter(a => a.id !== viewer.id)));
    for (const item of result.items) expect(Object.keys(item).sort()).toEqual(['avatarUrl', 'displayName', 'id']);
    expect(JSON.stringify(result)).not.toContain('@example.com');
    expect((await search({ search: 'advanced-search-e2e' }).expect(200)).body.data.pagination.total).toBe(0);
  });

  it.each(['friends', 'incoming', 'outgoing', 'none'] as const)(
    'filters %s across the complete dataset and isolates the viewer', async (relationship) => {
      const expected = { friends: accepted, incoming, outgoing, none: unconnected }[relationship];
      const result = (await search({ search: prefix, relationship, limit: 1 }).expect(200)).body.data;
      const second = (await search({ search: prefix, relationship, limit: 1, page: 2 }).expect(200)).body.data;
      expect(result.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
      expect([...ids(result), ...ids(second)].sort()).toEqual(sortedIds(expected));
      // Filtered search counts must also honor the name predicate.
      const absent = (await search({ search: prefix + 'Absent', relationship }).expect(200)).body.data;
      expect(absent).toEqual({ items: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } });
    },
  );

  it('reports the relationship from the authenticated account perspective', async () => {
    const result = (await search({ search: prefix, relationship: 'outgoing' }, incoming[0]).expect(200)).body.data;
    expect(ids(result)).toEqual([viewer.id]);
    const friends = (await search({ search: prefix, relationship: 'friends' }, unconnected[0]).expect(200)).body.data;
    expect(ids(friends)).toEqual([unconnected[1].id]);
  });

  it.each(['name_asc', 'name_desc', 'newest', 'oldest'] as const)(
    'paginates the full %s ordering deterministically', async (sort) => {
      const whole = (await search({ search: prefix, sort, limit: 20 }).expect(200)).body.data;
      const actual = [];
      for (let page = 1; page <= 3; page++) {
        const part = (await search({ search: prefix, sort, page, limit: 3 }).expect(200)).body.data;
        expect(part.pagination).toEqual({ page, limit: 3, total: 8, totalPages: 3 });
        actual.push(...ids(part));
      }
      expect(actual).toEqual(ids(whole));
      expect(new Set(actual).size).toBe(8);
      // Let the real DB collation define name order; verify independently
      // against a direct query with the expected ordering and tiebreaker.
      const orderBy = sort === 'name_asc' ? [{ displayName: 'asc' }, { id: 'asc' }] as const
        : sort === 'name_desc' ? [{ displayName: 'desc' }, { id: 'asc' }] as const
        : sort === 'newest' ? [{ createdAt: 'desc' }, { id: 'asc' }] as const
        : [{ createdAt: 'asc' }, { id: 'asc' }] as const;
      const expected = await prisma.user.findMany({
        where: { id: { in: accounts.filter(a => a.id !== viewer.id).map(a => a.id) } },
        orderBy: [...orderBy], select: { id: true },
      });
      expect(actual).toEqual(expected.map(a => a.id));
    },
  );

  it('handles literal pattern characters and Unicode names', async () => {
    for (const [term, suffix] of [['100%_\\', '100%_\\'], ['Élodie', 'Élodie']]) {
      const expected = accounts.filter(a => a.id !== viewer.id && a.displayName === prefix + suffix);
      const result = (await search({ search: term }).expect(200)).body.data;
      expect(ids(result)).toEqual(expected.map(a => a.id));
    }
  });

  it('returns honest empty out-of-range pages', async () => {
    const result = (await search({ search: prefix, page: 1000, limit: 20 }).expect(200)).body.data;
    expect(result).toEqual({ items: [], pagination: { page: 1000, limit: 20, total: 8, totalPages: 1 } });
  });

  it('rejects invalid, unknown, repeated and private search parameters', async () => {
    for (const query of [
      { search: 'x' }, { search: 'x'.repeat(65) }, { search: 'ab\0c' },
      { search: ['ab', 'cd'] }, { relationship: 'online' }, { relationship: ['all', 'none'] },
      { sort: 'email' }, { sort: ['oldest', 'newest'] }, { userId: viewer.id },
      { avatar: 'custom' }, { page: '0' }, { page: '1001' }, { page: '01' },
      { page: '1e1' }, { page: ['1', '2'] }, { limit: '21' }, { limit: '0' },
      { limit: '1.5' }, { limit: '0x10' }, { limit: ['1', '2'] },
    ]) {
      const response = await search(query).expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('reflects relationship mutations on the next search without cached categories', async () => {
    await accept(viewer, incomingRequestId);
    try {
      const friends = (await search({ search: prefix, relationship: 'friends' }).expect(200)).body.data;
      expect(ids(friends).sort()).toEqual(sortedIds([...accepted, incoming[0]]));
      const pending = (await search({ search: prefix, relationship: 'incoming' }).expect(200)).body.data;
      expect(ids(pending)).toEqual([incoming[1].id]);
    } finally {
      // Restore fixture relationships even when an assertion fails.
      await http().delete('/api/v1/users/me/friends/' + incoming[0].id).set('Cookie', viewer.cookie).expect(204);
      incomingRequestId = await send(incoming[0], viewer);
    }
  });

  it('enforces the real advanced search rate limit', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const limited = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureApp(limited);
    try {
      await limited.init();
      const call = () => request(limited.getHttpServer()).get(path)
        .set('Cookie', viewer.cookie).query({ search: prefix, limit: 1 });
      for (let i = 0; i < 60; i++) await call().expect(200);
      await call().expect(429);
    } finally {
      await limited.close();
    }
  }, 30_000);
});
