import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/prisma/prisma.service.js';
import { AuthService, hashToken } from '../auth.service.js';
import { TwoFactorChallengeStore, TWO_FACTOR_TTL_MS } from './two-factor-challenges.js';
import { encryptTotpSecret, readTwoFactorKey } from './two-factor-crypto.js';
import { consumeRecoveryCode, consumeTotp, lockTwoFactorUser } from './two-factor-persistence.js';
import { newRecoveryCodes } from './two-factor-recovery.js';
import { matchedTotpStep, newTotpEnrollment } from './two-factor-totp.js';
import { invalidTwoFactor, reauthenticationRequired, safeTwoFactor } from './two-factor-errors.js';

const conflict = () => new ConflictException('Two-factor settings have changed', {
  errorCode: 'TWO_FACTOR_CONFLICT',
});

@Injectable()
export class TwoFactorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly challenges: TwoFactorChallengeStore,
  ) {}

  async status(userId: string) {
    return safeTwoFactor(async () => {
      const user = await this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { passwordHash: true, twoFactor: { select: { _count: { select: { recoveryCodes: true } } } } },
      });
      return { enabled: user.twoFactor !== null, hasPassword: user.passwordHash !== null,
        recoveryCodesRemaining: user.twoFactor?._count.recoveryCodes ?? 0 };
    });
  }

  // Recheck the session inside the user lock rather than trusting a guard
  // result obtained before an asynchronous credential/session change.
  private async requireSession(tx: Prisma.TransactionClient, userId: string, sessionHash: string) {
    if (!await lockTwoFactorUser(tx, userId)) throw reauthenticationRequired();
    const session = await tx.session.findUnique({ where: { tokenHash: sessionHash } });
    if (!session || session.userId !== userId || session.expiresAt <= new Date()) throw reauthenticationRequired();
    return session;
  }

  private async revokeSessions(tx: Prisma.TransactionClient, userId: string) {
    const sessions = await tx.session.findMany({ where: { userId }, select: { tokenHash: true } });
    await tx.session.deleteMany({ where: { userId } });
    return sessions.map(item => item.tokenHash);
  }

  // Password accounts require password confirmation. OAuth-only accounts
  // cannot present a password; initial enrollment requires a recent session.
  // Already enrolled OAuth-only accounts confirm changes with a second factor.
  private async confirmPassword(userId: string, hasPassword: boolean, password: string | undefined) {
    if (hasPassword && (password === undefined || !await this.auth.verifyUserPassword(userId, password))) {
      throw reauthenticationRequired();
    }
  }

  async setup(userId: string, sessionToken: string, password?: string) {
    return safeTwoFactor(async () => {
      this.challenges.chargeManagementAttempt(userId);
      const sessionHash = hashToken(sessionToken);
      const user = await this.prisma.user.findUniqueOrThrow({
        where: { id: userId }, select: { email: true, passwordHash: true },
      });
      await this.confirmPassword(userId, user.passwordHash !== null, password);
      // Refuse to display enrollment material if the key is unavailable.
      readTwoFactorKey();
      return this.prisma.$transaction(async tx => {
        const session = await this.requireSession(tx, userId, sessionHash);
        if (await tx.twoFactorCredential.findUnique({ where: { userId }, select: { id: true } })) throw conflict();
        if (user.passwordHash === null && Date.now() - session.createdAt.getTime() >= TWO_FACTOR_TTL_MS) {
          throw reauthenticationRequired();
        }
        const enrollment = newTotpEnrollment(user.email);
        const challengeToken = this.challenges.beginEnrollment(userId, sessionHash, enrollment.secret);
        return { ...enrollment, challengeToken };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    });
  }

  async enable(userId: string, sessionToken: string, challengeToken: unknown, code: string) {
    return safeTwoFactor(async () => {
      const sessionHash = hashToken(sessionToken);
      const attempt = this.challenges.reserveEnrollment(challengeToken, userId, sessionHash);
      try {
        const step = await matchedTotpStep(attempt.challenge.secret, code);
        if (step === null) throw invalidTwoFactor();
        const encryptedSecret = encryptTotpSecret(attempt.challenge.secret, userId, readTwoFactorKey());
        const recovery = await newRecoveryCodes();
        const revoked = await this.prisma.$transaction(async tx => {
          await this.requireSession(tx, userId, sessionHash);
          attempt.assertActive();
          if (await tx.twoFactorCredential.findUnique({ where: { userId }, select: { id: true } })) throw conflict();
          await tx.twoFactorCredential.create({ data: {
            userId, encryptedSecret, lastUsedStep: step,
            recoveryCodes: { create: recovery.verifiers },
          } });
          const hashes = await this.revokeSessions(tx, userId);
          attempt.assertActive();
          return hashes;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000 });
        attempt.finish();
        this.challenges.revokeUser(userId);
        this.auth.notifySessionsEnded(revoked);
        return { recoveryCodes: recovery.codes };
      } finally {
        attempt.release();
      }
    });
  }

  private async changeCredential(userId: string, sessionToken: string, code: string,
    method: 'totp' | 'recovery', password: string | undefined, regenerate: boolean) {
    return safeTwoFactor(async () => {
      this.challenges.chargeManagementAttempt(userId);
      const sessionHash = hashToken(sessionToken);
      const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
      await this.confirmPassword(userId, user.passwordHash !== null, password);
      const result = await this.prisma.$transaction(async tx => {
        await this.requireSession(tx, userId, sessionHash);
        const credential = await tx.twoFactorCredential.findUnique({ where: { userId } });
        if (!credential) throw conflict();
        const accepted = method === 'totp'
          ? await consumeTotp(tx, credential, code, readTwoFactorKey())
          : await consumeRecoveryCode(tx, credential.id, code);
        if (!accepted) throw invalidTwoFactor();
        if (regenerate) {
          const recovery = await newRecoveryCodes();
          await tx.twoFactorRecoveryCode.deleteMany({ where: { credentialId: credential.id } });
          await tx.twoFactorRecoveryCode.createMany({ data: recovery.verifiers.map(item => ({ ...item, credentialId: credential.id })) });
          return { codes: recovery.codes, revoked: [] as string[] };
        }
        await tx.twoFactorCredential.delete({ where: { id: credential.id } });
        return { codes: [] as string[], revoked: await this.revokeSessions(tx, userId) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000 });
      if (!regenerate) {
        this.challenges.revokeUser(userId);
        this.auth.notifySessionsEnded(result.revoked);
      }
      return { recoveryCodes: result.codes };
    });
  }

  async disable(userId: string, sessionToken: string, code: string, method: 'totp' | 'recovery', password?: string) {
    await this.changeCredential(userId, sessionToken, code, method, password, false);
  }

  regenerate(userId: string, sessionToken: string, code: string, password?: string) {
    return this.changeCredential(userId, sessionToken, code, 'totp', password, true);
  }
}
