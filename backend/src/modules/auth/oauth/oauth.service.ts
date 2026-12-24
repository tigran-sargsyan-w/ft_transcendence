import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/prisma/prisma.service.js';
import { AuthService } from '../auth.service.js';
import { PUBLIC_USER, type PublicUser } from '../../users/user-selects.js';
import { GithubProvider, GITHUB_PROVIDER } from './github-provider.js';
import type { OAuthFlow } from './oauth-flow.js';

function conflict() {
  return new ConflictException('GitHub account cannot be connected', {
    errorCode: 'OAUTH_ACCOUNT_CONFLICT',
  });
}

function reauthenticationRequired() {
  return new UnauthorizedException('Password confirmation required', {
    errorCode: 'OAUTH_REAUTH_REQUIRED',
  });
}

@Injectable()
export class OAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly github: GithubProvider,
  ) {}

  async connections(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true, oauthIdentities: { select: { provider: true } } },
    });
    return {
      github: user.oauthIdentities.some(item => item.provider === GITHUB_PROVIDER),
      hasPassword: user.passwordHash !== null,
    };
  }

  async confirmPassword(userId: string, password: string) {
    if (!await this.auth.verifyUserPassword(userId, password)) throw reauthenticationRequired();
  }

  async unlink(userId: string, password: string) {
    // No password removal or password reset exists in this version. Never
    // remove the last login method from an OAuth-only account.
    await this.confirmPassword(userId, password);
    await this.prisma.oAuthIdentity.deleteMany({ where: { userId, provider: GITHUB_PROVIDER } });
  }

  async callback(flow: OAuthFlow, code: string, sessionToken: string | undefined) {
    // A login flow must not silently replace an already authenticated account.
    await this.assertBrowserSession(flow, sessionToken);
    const config = this.github.requireConfiguration();
    const token = await this.github.exchange(config, code, flow.verifier);
    const identity = await this.github.identity(token);
    const key = { provider: GITHUB_PROVIDER, providerUserId: identity.subject };

    try {
      if (flow.kind === 'link') {
        // Recheck after network I/O; a logout or session switch invalidates linking.
        await this.assertBrowserSession(flow, sessionToken);
        await this.prisma.$transaction(async (tx) => {
          const session = await tx.session.findUnique({
            where: { tokenHash: flow.sessionHash },
            select: { userId: true, expiresAt: true },
          });
          if (!session || session.userId !== flow.userId || session.expiresAt <= new Date()) {
            throw reauthenticationRequired();
          }
          await tx.oAuthIdentity.create({ data: { ...key, userId: flow.userId } });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        return { kind: 'link' as const };
      }
      const existing = await this.prisma.oAuthIdentity.findUnique({
        where: { provider_providerUserId: key },
        select: { user: { select: PUBLIC_USER } },
      });
      let user: PublicUser;
      if (existing) {
        user = existing.user;
      } else {
        const email = await this.github.verifiedEmail(token);
        if (!email) throw conflict();
        // Atomic user + identity creation. An existing email or a concurrent
        // registration fails uniquely; no implicit linking or password reset.
        user = await this.prisma.user.create({
          data: {
            email, displayName: identity.login, passwordHash: null,
            oauthIdentities: { create: key },
          },
          select: PUBLIC_USER,
        });
      }
      await this.assertBrowserSession(flow, sessionToken);
      return { kind: 'login' as const, ...(await this.auth.completeAuthentication(user)) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict();
      }
      throw error;
    }
  }

  private async assertBrowserSession(flow: OAuthFlow, token: string | undefined) {
    const session = await this.auth.findSession(token);
    if (flow.kind === 'login') {
      if (session) throw conflict();
    } else if (!session || session.user.id !== flow.userId || session.tokenHash !== flow.sessionHash) {
      throw reauthenticationRequired();
    }
  }
}
