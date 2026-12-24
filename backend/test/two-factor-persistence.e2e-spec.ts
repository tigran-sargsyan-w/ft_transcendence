import { randomBytes, randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { generate } from 'otplib';
import { PrismaService } from '../src/shared/prisma/prisma.service.js';
import { encryptTotpSecret } from '../src/modules/auth/two-factor/two-factor-crypto.js';
import { consumeRecoveryCode, consumeTotp, lockTwoFactorUser } from '../src/modules/auth/two-factor/two-factor-persistence.js';

// Disposable PostgreSQL E2E only. Fixed test key/secret are public synthetic
// fixtures; never read the real development Vault key or database credentials.
const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const key = Buffer.alloc(32, 7);
const epoch = 59;

describe('Two-factor persistence (e2e)', () => {
  let prisma: PrismaService;
  let userId: string;
  let credential: { id: string; userId: string; encryptedSecret: string };

  beforeAll(async () => {
    if (process.env.DATABASE_URL_FILE !== undefined || !process.env.DATABASE_URL) {
      throw new Error('Use the disposable DATABASE_URL E2E database');
    }
    prisma = new PrismaService();
    await prisma.$connect();
  });

  beforeEach(async () => {
    userId = randomUUID();
    await prisma.user.create({ data: {
      id: userId, email: `two-factor-${userId}@example.invalid`, displayName: '2FA test',
    } });
    credential = await prisma.twoFactorCredential.create({ data: {
      userId, encryptedSecret: encryptTotpSecret(secret, userId, key), lastUsedStep: 0,
    } });
  });

  afterEach(async () => {
    if (prisma && userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  afterAll(async () => { if (prisma) await prisma.$disconnect(); });

  async function totp(code: string, time = epoch) {
    return prisma.$transaction(async tx => {
      expect(await lockTwoFactorUser(tx, userId)).toBe(true);
      return consumeTotp(tx, credential, code, key, time);
    });
  }

  async function recovery(code: string) {
    return prisma.$transaction(async tx => {
      expect(await lockTwoFactorUser(tx, userId)).toBe(true);
      return consumeRecoveryCode(tx, credential.id, code);
    });
  }

  async function createRecovery() {
    const selector = randomBytes(8).toString('hex');
    const value = randomBytes(16).toString('base64url');
    await prisma.twoFactorRecoveryCode.create({ data: {
      selector, credentialId: credential.id,
      codeHash: await argon2.hash(value, { type: argon2.argon2id }),
    } });
    return { selector, code: `${selector}.${value}` };
  }

  it('accepts a TOTP time step exactly once even with two simultaneous transactions', async () => {
    const results = await Promise.all([totp('287082'), totp('287082')]);
    expect(results.sort()).toEqual([false, true]);
    expect((await prisma.twoFactorCredential.findUniqueOrThrow({ where: { id: credential.id } })).lastUsedStep).toBe(1);
    expect(await totp('287082', 60)).toBe(false);
    const next = await generate({ secret, epoch: 60, digits: 6, period: 30, algorithm: 'sha1' });
    expect(await totp(next, 60)).toBe(true);
  });

  it('rolls back consumed TOTP on failure of the enclosing transaction', async () => {
    await expect(prisma.$transaction(async tx => {
      expect(await lockTwoFactorUser(tx, userId)).toBe(true);
      expect(await consumeTotp(tx, credential, '287082', key, epoch)).toBe(true);
      throw new Error('synthetic rollback');
    })).rejects.toThrow('synthetic rollback');
    expect(await totp('287082')).toBe(true);
  });

  it('rejects a stale credential generation after removal and reenrollment', async () => {
    await prisma.$transaction(async tx => {
      expect(await lockTwoFactorUser(tx, userId)).toBe(true);
      await tx.twoFactorCredential.delete({ where: { id: credential.id } });
      await tx.twoFactorCredential.create({ data: {
        userId, encryptedSecret: encryptTotpSecret(secret, userId, key), lastUsedStep: 0,
      } });
    });
    expect(await totp('287082')).toBe(false);
  });

  it('rejects invalid recovery input without consuming the valid code', async () => {
    const { selector, code } = await createRecovery();
    const bad = `${selector}.${Buffer.alloc(16, 0).toString('base64url')}`;
    expect(await recovery(bad)).toBe(false);
    expect(await prisma.twoFactorRecoveryCode.count({ where: { selector } })).toBe(1);
    expect(await recovery(code)).toBe(true);
    expect(await recovery(code)).toBe(false);
  });

  it('consumes recovery codes once under concurrent attempts and cascades remaining codes', async () => {
    const { code } = await createRecovery();
    const remaining = await createRecovery();
    const results = await Promise.all([recovery(code), recovery(code)]);
    expect(results.sort()).toEqual([false, true]);
    await prisma.twoFactorCredential.delete({ where: { id: credential.id } });
    expect(await prisma.twoFactorRecoveryCode.count({ where: { selector: remaining.selector } })).toBe(0);
  });

  it('does not consume another credential’s recovery code', async () => {
    const { selector, code } = await createRecovery();
    expect(await prisma.$transaction(tx => consumeRecoveryCode(tx, randomUUID(), code))).toBe(false);
    expect(await prisma.twoFactorRecoveryCode.count({ where: { selector } })).toBe(1);
  });
});
