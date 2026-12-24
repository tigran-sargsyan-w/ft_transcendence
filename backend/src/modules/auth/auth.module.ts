import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from '../../shared/prisma/prisma.module.js';
import { AuthController } from './auth.controller.js';
import { GithubProvider } from './oauth/github-provider.js';
import { OAuthController } from './oauth/oauth.controller.js';
import { OAuthFlowStore } from './oauth/oauth-flow.js';
import { OAuthService } from './oauth/oauth.service.js';
import { AuthService } from './auth.service.js';
import { SessionGuard } from './session.guard.js';

import { TwoFactorChallengeStore } from './two-factor/two-factor-challenges.js';
import { TwoFactorController } from './two-factor/two-factor.controller.js';
import { TwoFactorService } from './two-factor/two-factor.service.js';

@Module({
  imports: [
    PrismaModule,
    // 10 login attempts per minute, applied to the login route only: the
    // routes that want a limit add the guard themselves (the analyses ask for
    // 30 per minute). Counted per IP in memory; behind Nginx, enable
    // `trust proxy` or every client shares the proxy's IP.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
  ],
  controllers: [AuthController, OAuthController, TwoFactorController],
  providers: [
    AuthService, GithubProvider, OAuthFlowStore, OAuthService, TwoFactorService,
    { provide: TwoFactorChallengeStore, useFactory: () => new TwoFactorChallengeStore() },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  // The realtime gateway checks the session cookie of a handshake with it.
  exports: [AuthService],
})
export class AuthModule {}
