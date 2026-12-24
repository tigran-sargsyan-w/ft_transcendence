import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { type Observable, Subject } from 'rxjs';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../shared/prisma/prisma.service.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { SESSION_TTL_MS } from './session-cookie.js';
import { TwoFactorChallengeStore } from './two-factor/two-factor-challenges.js';
import { readTwoFactorKey } from './two-factor/two-factor-crypto.js';
import { consumeRecoveryCode, consumeTotp, lockTwoFactorUser } from './two-factor/two-factor-persistence.js';
import { invalidTwoFactor, safeTwoFactor } from './two-factor/two-factor-errors.js';

// The user fields safe to send to a client (never the password hash).
export const PUBLIC_USER = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof PUBLIC_USER }>;
type SessionResult = { token: string; user: PublicUser };
type AuthenticationResult = SessionResult | { challengeToken: string };

// Hashed once at startup. Checked when the email is unknown, so that an
// unknown email and a wrong password take the same time to answer.
const dummyHash = argon2.hash('dummy-password', { type: argon2.argon2id });

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  private readonly sessionEnded = new Subject<string>();

  // The token hash of each session that a logout ends, for the realtime
  // gateway to close the sockets of that session.
  readonly sessionEnded$: Observable<string> = this.sessionEnded.asObservable();

  constructor(
    private readonly prisma: PrismaService,
    private readonly twoFactorChallenges: TwoFactorChallengeStore,
  ) {}

  async register(dto: RegisterDto) {
    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });

    const id = randomUUID();

    try {
      return await this.prisma.user.create({
        data: {
          id,
          email: dto.email,
          passwordHash,
          displayName: dto.displayName ?? `User ${id.slice(0, 8)}`,
        },
        select: PUBLIC_USER,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email is already registered', {
          errorCode: 'EMAIL_ALREADY_EXISTS',
        });
      }

      throw error;
    }
  }

  // Returns the session token in clear text: it is only ever sent in the
  // cookie, the database keeps its hash.
  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    const passwordMatches = await argon2.verify(
      user?.passwordHash ?? (await dummyHash),
      dto.password,
    );

    if (!user?.passwordHash || !passwordMatches) {
      throw new UnauthorizedException('Invalid credentials', {
        errorCode: 'AUTH_INVALID_CREDENTIALS',
      });
    }

    return this.completeAuthentication(user);
  }

  async verifyUserPassword(userId: string, password: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const matches = await argon2.verify(user?.passwordHash ?? (await dummyHash), password);
    return Boolean(user?.passwordHash) && matches;
  }

  // Both first-factor methods use the same locked completion boundary.
  // There is no session until the current credential has been verified.
  async completeAuthentication(user: PublicUser): Promise<AuthenticationResult> {
    return safeTwoFactor<AuthenticationResult>(() => this.prisma.$transaction(async tx => {
      if (!await lockTwoFactorUser(tx, user.id)) throw invalidTwoFactor();
      const credential = await tx.twoFactorCredential.findUnique({
        where: { userId: user.id }, select: { id: true },
      });
      if (credential) {
        return { challengeToken: this.twoFactorChallenges.beginLogin(user.id, credential.id) };
      }
      return this.createSession(tx, user);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }));
  }

  async verifyTwoFactor(challengeToken: unknown, code: string, method: 'totp' | 'recovery') {
    return safeTwoFactor(async () => {
      const attempt = this.twoFactorChallenges.reserveLogin(challengeToken);
      try {
        const result = await this.prisma.$transaction(async tx => {
          const { userId, credentialId } = attempt.challenge;
          if (!await lockTwoFactorUser(tx, userId)) throw invalidTwoFactor();
          attempt.assertActive();
          const credential = await tx.twoFactorCredential.findUnique({ where: { userId } });
          if (!credential || credential.id !== credentialId) throw invalidTwoFactor();
          const accepted = method === 'totp'
            ? await consumeTotp(tx, credential, code, readTwoFactorKey())
            : await consumeRecoveryCode(tx, credential.id, code);
          if (!accepted) throw invalidTwoFactor();
          attempt.assertActive();
          const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: PUBLIC_USER });
          const session = await this.createSession(tx, user);
          attempt.assertActive();
          return session;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000 });
        attempt.finish();
        return result;
      } finally {
        attempt.release();
      }
    });
  }

  // Call only inside a transaction holding the same user row lock.
  private async createSession(tx: Prisma.TransactionClient, user: PublicUser) {
    const token = randomBytes(32).toString('base64url');

    await tx.session.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      },
    });

    const publicUser: PublicUser = {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };

    return { token, user: publicUser };
  }

  // Emit only after the revocation transaction commits.
  notifySessionsEnded(tokenHashes: string[]): void {
    for (const tokenHash of tokenHashes) this.sessionEnded.next(tokenHash);
  }

  async logout(token: string) {
    const tokenHash = hashToken(token);

    // Serialize logout with enrollment/disable and session issuance.
    await this.prisma.$transaction(async tx => {
      const session = await tx.session.findUnique({ where: { tokenHash }, select: { userId: true } });
      if (session && await lockTwoFactorUser(tx, session.userId)) {
        await tx.session.deleteMany({ where: { tokenHash } });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

    this.sessionEnded.next(tokenHash);
  }

  // The session behind a session cookie, or null if it is unknown or
  // expired. An expired session is deleted on the way.
  async findSession(token: string | undefined) {
    if (!token) {
      return null;
    }

    const tokenHash = hashToken(token);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: { user: { select: PUBLIC_USER } },
    });

    if (!session) {
      return null;
    }

    if (session.expiresAt <= new Date()) {
      await this.prisma.session.deleteMany({ where: { id: session.id } });
      return null;
    }

    return { tokenHash, expiresAt: session.expiresAt, user: session.user };
  }

  async findSessionUser(token: string | undefined) {
    return (await this.findSession(token))?.user ?? null;
  }
}
