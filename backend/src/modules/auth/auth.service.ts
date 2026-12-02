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

  constructor(private readonly prisma: PrismaService) {}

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

  // Shared completion boundary: #198 will enforce a second-factor challenge
  // before either password or OAuth authentication can create a session.
  async completeAuthentication(user: PublicUser) {
    const token = randomBytes(32).toString('base64url');

    await this.prisma.session.create({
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

  async logout(token: string) {
    const tokenHash = hashToken(token);

    await this.prisma.session.deleteMany({ where: { tokenHash } });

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
