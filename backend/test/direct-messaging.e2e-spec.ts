import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/shared/prisma/prisma.service.js';

type Account = { id: string; cookie: string };
const origin = 'https://transcendence.test:8443';
const path = '/api/v1/messages';

describe('Direct messaging (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let url: string;
  let ada: Account;
  let bob: Account;
  let carol: Account;
  let testNumber = 0;
  const sockets: Socket[] = [];
  const emails: string[] = [];
  const previousOrigin = process.env.APP_ORIGIN;
  const http = () => request(app.getHttpServer());
  const clientIp = () => '192.0.2.' + (testNumber + 10);
  const accounts = () => [ada, bob, carol].filter(Boolean);
  const ids = () => accounts().map((a) => a.id);
  const body = (content = 'Hello') => ({ clientMessageId: randomUUID(), content });
  const send = (who: Account, peerId: string, data: object) =>
    http().post(path + '/' + peerId).set('Cookie', who.cookie)
      .set('X-Forwarded-For', clientIp()).send(data);
  const history = (who: Account, peerId: string, query = '') =>
    http().get(path + '/' + peerId + query).set('Cookie', who.cookie)
      .set('X-Forwarded-For', clientIp());
  const list = (who: Account, query = '') =>
    http().get(path + '/conversations' + query).set('Cookie', who.cookie)
      .set('X-Forwarded-For', clientIp());

  async function register(name: string): Promise<Account> {
    const email = 'direct-message-' + randomUUID() + '@example.com';
    emails.push(email);
    const password = 'password123';
    const created = await http().post('/api/v1/auth/register')
      .send({ email, password, displayName: name }).expect(201);
    const login = await http().post('/api/v1/auth/login')
      .send({ email, password }).expect(200);
    return { id: created.body.data.id as string,
      cookie: (login.get('Set-Cookie')?.[0] ?? '').split(';')[0] };
  }

  async function befriend(first: Account, second: Account) {
    const created = await http().post('/api/v1/users/me/friend-requests')
      .set('Cookie', first.cookie).set('X-Forwarded-For', clientIp())
      .send({ targetUserId: second.id }).expect(201);
    await http().post('/api/v1/users/me/friend-requests/' + created.body.data.id + '/accept')
      .set('Cookie', second.cookie).set('X-Forwarded-For', clientIp()).expect(200);
  }

  const remove = (first: Account, second: Account) =>
    http().delete('/api/v1/users/me/friends/' + second.id)
      .set('Cookie', first.cookie).set('X-Forwarded-For', clientIp());

  async function cleanMessages() {
    await prisma.directMessage.deleteMany({
      where: { OR: [{ senderId: { in: ids() } }, { recipientId: { in: ids() } }] },
    });
  }

  async function cleanFriendships() {
    await prisma.friendship.deleteMany({
      where: { OR: [{ userLowId: { in: ids() } }, { userHighId: { in: ids() } }] },
    });
  }

  async function connect(who: Account) {
    const socket = io(url, { forceNew: true, reconnection: false,
      transports: ['websocket'], autoConnect: false,
      extraHeaders: { cookie: who.cookie, origin } });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
      socket.connect();
    });
    return socket;
  }

  beforeAll(async () => {
    process.env.APP_ORIGIN = origin;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureApp(app);
    await app.listen(0);
    prisma = app.get(PrismaService);
    url = 'http://127.0.0.1:' + (app.getHttpServer().address() as AddressInfo).port;
    ada = await register('Ada');
    bob = await register('Bob');
    carol = await register('Carol');
  });

  beforeEach(async () => {
    testNumber++;
    await cleanMessages();
    await cleanFriendships();
    await befriend(ada, bob);
  });

  afterEach(() => {
    sockets.splice(0).forEach((socket) => socket.disconnect());
  });

  afterAll(async () => {
    if (previousOrigin === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = previousOrigin;
    if (app) {
      try {
        if (prisma) {
          await cleanMessages();
          await prisma.user.deleteMany({ where: { email: { in: emails } } });
        }
      } finally {
        await app.close();
      }
    }
  });

  it('protects all routes and returns only the caller’s conversations', async () => {
    await http().get(path + '/conversations').expect(401);
    await http().get(path + '/' + bob.id).expect(401);
    await http().post(path + '/' + bob.id).send(body()).expect(401);
    await history(carol, ada.id).expect(404);
    await send(carol, ada.id, body()).expect(404);
    const sent = (await send(ada, bob.id, body()).expect(201)).body.data;
    const result = (await list(bob).expect(200)).body.data;
    expect(result.items).toMatchObject([{ user: { id: ada.id, displayName: 'Ada' },
      canSend: true, lastMessage: { id: sent.id } }]);
    expect(result.items[0].user).not.toHaveProperty('email');
    expect((await list(carol).expect(200)).body.data.items).toEqual([]);
    await history(carol, ada.id, '?before=' + sent.id).expect(404);
  });

  it('permits an empty accepted conversation and rejects a pending friendship', async () => {
    expect((await history(ada, bob.id).expect(200)).body.data)
      .toEqual({ canSend: true, messages: [], nextCursor: null, hasMore: false });
    await http().post('/api/v1/users/me/friend-requests').set('Cookie', carol.cookie)
      .set('X-Forwarded-For', clientIp()).send({ targetUserId: ada.id }).expect(201);
    await history(carol, ada.id).expect(404);
    await send(carol, ada.id, body()).expect(404);
  });

  it('validates length, content, identity and browser origin', async () => {
    for (const invalid of [
      {}, body(''), body(' \n\t '), body('\u00a0\ufeff'), body('a'.repeat(2001)),
      body('😀'.repeat(2001)), body('✈️'.repeat(1001)), body('bad\0text'),
      body('\ud800'), { ...body(), senderId: carol.id },
      { ...body(), clientMessageId: 'invalid' }, { ...body(), content: 42 },
    ]) await send(ada, bob.id, invalid).expect(400);
    await http().post(path + '/' + bob.id).set('Cookie', ada.cookie)
      .set('X-Forwarded-For', clientIp()).set('Content-Type', 'text/plain').send('not JSON').expect(400);
    await send(ada, ada.id, body()).expect(400);
    await send(ada, randomUUID(), body()).expect(404);
    await send(ada, bob.id, body()).set('Origin', 'https://untrusted.example').expect(403);
    await send(ada, bob.id, body()).set('Sec-Fetch-Site', 'cross-site').expect(403);
    const content = '😀'.repeat(2000);
    const accepted = await send(ada, bob.id, body(content)).set('Origin', origin).expect(201);
    expect(accepted.body.data.content).toBe(content);
    expect(accepted.body.data.senderId).toBe(ada.id);
    expect(await prisma.directMessage.count({ where: { senderId: ada.id } })).toBe(1);
  });

  it('keeps immutable history after removing a friend and permits sending after reacceptance', async () => {
    const draft = body('Before removal');
    const first = (await send(ada, bob.id, draft).expect(201)).body.data;
    await remove(bob, ada).expect(204);
    for (const [who, other] of [[ada, bob], [bob, ada]]) {
      const response = (await history(who, other.id).expect(200)).body.data;
      expect(response.canSend).toBe(false);
      expect(response.messages).toMatchObject([{ id: first.id }]);
      expect((await list(who).expect(200)).body.data.items[0].canSend).toBe(false);
      await send(who, other.id, body()).expect(404);
    }
    expect((await send(ada, bob.id, draft).expect(200)).body.data.id).toBe(first.id);
    await befriend(ada, bob);
    await send(bob, ada.id, body('After reacceptance')).expect(201);
    expect((await history(ada, bob.id).expect(200)).body.data.messages).toHaveLength(2);
  });

  it('deduplicates concurrent retries and rejects changed content or recipient', async () => {
    const draft = body();
    const responses = await Promise.all([send(ada, bob.id, draft), send(ada, bob.id, draft)]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(responses[0].body.data.id).toBe(responses[1].body.data.id);
    await send(ada, bob.id, { ...draft, content: 'Changed' }).expect(409);
    await send(ada, carol.id, draft).expect(409);
    expect(await prisma.directMessage.count({ where: { senderId: ada.id } })).toBe(1);
  });

  it('serializes sending against friendship removal and refuses later writes', async () => {
    const [message, removal] = await Promise.all([send(ada, bob.id, body()), remove(bob, ada)]);
    expect(removal.status).toBe(204);
    expect([201, 404]).toContain(message.status);
    const count = await prisma.directMessage.count({ where: { senderId: ada.id } });
    expect(count).toBe(message.status === 201 ? 1 : 0);
    await send(ada, bob.id, body()).expect(404);
    expect(await prisma.directMessage.count({ where: { senderId: ada.id } })).toBe(count);
  });

  it('paginates both directions with a stable tie-breaker and rejects foreign cursors', async () => {
    await befriend(ada, carol);
    const createdAt = new Date('2020-01-01T00:00:00.000Z');
    const messages = Array.from({ length: 105 }, (_, index) => ({
      id: randomUUID(), senderId: index % 2 ? ada.id : bob.id,
      recipientId: index % 2 ? bob.id : ada.id,
      clientMessageId: randomUUID(), content: 'Message ' + index, createdAt,
    }));
    await prisma.directMessage.createMany({ data: messages });
    const other = (await send(ada, carol.id, body('Other conversation')).expect(201)).body.data;
    await history(ada, bob.id, '?before=' + other.id).expect(400);
    await list(bob, '?before=' + other.id).expect(400);
    for (const invalid of ['?limit=0', '?limit=51', '?limit=1e1', '?before=invalid', '?unknown=1'])
      await history(ada, bob.id, invalid).expect(400);
    const first = (await history(ada, bob.id).expect(200)).body.data;
    expect(first.messages).toHaveLength(50);
    const inserted = (await send(bob, ada.id, body('New during pagination')).expect(201)).body.data;
    const second = (await history(ada, bob.id, '?before=' + first.nextCursor).expect(200)).body.data;
    const third = (await history(ada, bob.id, '?before=' + second.nextCursor).expect(200)).body.data;
    expect(second.messages).toHaveLength(50);
    expect(third.messages).toHaveLength(5);
    expect(third.nextCursor).toBeNull();
    const actual = [...first.messages, ...second.messages, ...third.messages].map((m) => m.id);
    expect(actual).toEqual(messages.map((m) => m.id).sort().reverse());
    expect(actual).not.toContain(inserted.id);
    const one = (await list(ada, '?limit=1').expect(200)).body.data;
    const two = (await list(ada, '?limit=1&before=' + one.nextCursor).expect(200)).body.data;
    expect(one.items[0].user.id).not.toBe(two.items[0].user.id);
    expect(two.nextCursor).toBeNull();
  });

  it('delivers only to both participants and their tabs; offline history remains available', async () => {
    const [a, b, b2, c] = await Promise.all([connect(ada), connect(bob), connect(bob), connect(carol)]);
    const received: unknown[][] = [[], [], [], []];
    [a, b, b2, c].forEach((socket, index) => {
      socket.on('message:created', (event: unknown) => received[index].push(event));
    });
    const draft = body('Private text');
    const message = (await send(ada, bob.id, draft).expect(201)).body.data;
    await vi.waitFor(() => expect(received.slice(0, 3).map((events) => events.length)).toEqual([1, 1, 1]));
    for (const events of received.slice(0, 3)) {
      expect(events[0]).toMatchObject({ event: 'message:created', payload: message });
    }
    await send(ada, bob.id, draft).expect(200);
    // A subsequent Socket.IO acknowledgement gives the outsider a transport
    // round-trip after the sends, without relying solely on a sleep.
    await new Promise<void>((resolve) => { c.emit('topology:unsubscribe', () => resolve()); });
    expect(received[3]).toEqual([]);
    expect(received.slice(0, 3).map((events) => events.length)).toEqual([1, 1, 1]);
    b.disconnect();
    b2.disconnect();
    const offline = (await send(ada, bob.id, body('Offline')).expect(201)).body.data;
    await connect(bob);
    expect((await history(bob, ada.id).expect(200)).body.data.messages)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: offline.id })]));
  });

  it('keeps literal text and closes revoked sessions without exposing private events', async () => {
    const login = await http().post('/api/v1/auth/login')
      .set('X-Forwarded-For', clientIp())
      .send({ email: emails[1], password: 'password123' }).expect(200);
    const extraSession = { id: bob.id, cookie: (login.get('Set-Cookie')?.[0] ?? '').split(';')[0] };
    const socket = await connect(extraSession);
    const disconnected = new Promise<void>((resolve) => socket.once('disconnect', () => resolve()));
    await http().post('/api/v1/auth/logout').set('Cookie', extraSession.cookie).expect(204);
    await disconnected;
    await history(extraSession, ada.id).expect(401);
    await send(extraSession, ada.id, body()).expect(401);
    const content = '<script>alert("literal text")</script>';
    const sent = (await send(ada, bob.id, body(content)).expect(201)).body.data;
    expect(sent.content).toBe(content);
    expect((await history(bob, ada.id).expect(200)).body.data.messages[0].content).toBe(content);
  });

  it('enforces the send rate limit independently of read routes', async () => {
    for (let i = 0; i < 30; i++) await send(ada, bob.id, body('Message ' + i)).expect(201);
    await send(ada, bob.id, body()).expect(429);
    await history(ada, bob.id).expect(200);
  });
});
