import {
  Body, ConflictException, Controller, Delete, Get, HttpCode, Post,
  Query, Req, Res, UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthService } from '../auth.service.js';
import type { PublicUser } from '../../users/user-selects.js';
import { CurrentUser, Public, type AuthenticatedRequest } from '../auth.decorators.js';
import { OAuthPasswordDto } from './dto/oauth-password.dto.js';
import { GithubProvider } from './github-provider.js';
import {
  FLOW_COOKIE, FLOW_COOKIE_OPTIONS, FLOW_TTL_MS, OAuthFlowStore,
  type FlowPurpose, invalidFlow,
} from './oauth-flow.js';
import { OAuthService } from './oauth.service.js';
import { SESSION_COOKIE, SESSION_TTL_MS, sessionCookieOptions } from '../session-cookie.js';

import { TWO_FACTOR_COOKIE } from '../two-factor/two-factor-challenges.js';
import { clearTwoFactorCookie, setTwoFactorCookie } from '../two-factor/two-factor-http.js';

@Controller('auth')
export class OAuthController {
  constructor(
    private readonly github: GithubProvider,
    private readonly flows: OAuthFlowStore,
    private readonly oauth: OAuthService,
    private readonly auth: AuthService,
  ) {}

  @Public()
  @Get('providers')
  providers(@Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    return { github: this.github.configuration() !== null };
  }

  private startFlow(purpose: FlowPurpose, response: Response) {
    const config = this.github.requireConfiguration();
    const flow = this.flows.begin(purpose);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.cookie(FLOW_COOKIE, flow.browser, { ...FLOW_COOKIE_OPTIONS, maxAge: FLOW_TTL_MS });
    return this.github.authorize(config, flow.state, flow.challenge);
  }

  @Public()
  @Get('oauth/github/start')
  @UseGuards(ThrottlerGuard)
  async start(@Req() request: AuthenticatedRequest, @Res() response: Response) {
    if (await this.auth.findSession(request.cookies?.[SESSION_COOKIE])) {
      throw new ConflictException('Sign out before starting another sign-in');
    }
    response.redirect(303, this.startFlow({ kind: 'login' }, response));
  }

  @Get('oauth/connections')
  connections(@CurrentUser() user: PublicUser) {
    return this.oauth.connections(user.id);
  }

  @Post('oauth/github/link')
  @UseGuards(ThrottlerGuard)
  @HttpCode(200)
  async link(
    @CurrentUser() user: PublicUser,
    @Req() request: AuthenticatedRequest,
    @Body() dto: OAuthPasswordDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.oauth.confirmPassword(user.id, dto.password);
    const session = await this.auth.findSession(request.cookies?.[SESSION_COOKIE]);
    if (!session || session.user.id !== user.id) throw invalidFlow();
    const authorizationUrl = this.startFlow({
      kind: 'link', userId: user.id, sessionHash: session.tokenHash,
    }, response);
    return { authorizationUrl };
  }

  @Delete('oauth/github/link')
  @UseGuards(ThrottlerGuard)
  @HttpCode(204)
  async unlink(@CurrentUser() user: PublicUser, @Body() dto: OAuthPasswordDto) {
    await this.oauth.unlink(user.id, dto.password);
  }

  @Public()
  @Get('oauth/github/callback')
  @UseGuards(ThrottlerGuard)
  async callback(
    @Query() query: Record<string, unknown>,
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    let destination = '/?oauth=failed';
    try {
      const flow = this.flows.consume(query.state, request.cookies?.[FLOW_COOKIE]);
      response.clearCookie(FLOW_COOKIE, FLOW_COOKIE_OPTIONS);
      if (flow.kind === 'link') destination = '/profile?oauth=failed';
      if (query.error === 'access_denied' && query.code === undefined) {
        response.redirect(303, flow.kind === 'link' ? '/profile?oauth=cancelled' : '/?oauth=cancelled');
        return;
      }
      if (query.error !== undefined || typeof query.code !== 'string'
          || !/^[A-Za-z0-9_-]{1,512}$/.test(query.code)) throw invalidFlow();
      const result = await this.oauth.callback(flow, query.code, request.cookies?.[SESSION_COOKIE]);
      if (result.kind === 'login') {
        if ('challengeToken' in result && typeof result.challengeToken === 'string') {
          response.clearCookie(SESSION_COOKIE, sessionCookieOptions);
          setTwoFactorCookie(response, result.challengeToken);
          destination = '/?twoFactor=required';
        } else if ('token' in result && typeof result.token === 'string') {
          response.cookie(SESSION_COOKIE, result.token, { ...sessionCookieOptions, maxAge: SESSION_TTL_MS });
          if (request.cookies?.[TWO_FACTOR_COOKIE]) clearTwoFactorCookie(response);
          destination = '/dashboard';
        }
      } else {
        destination = '/profile?oauth=linked';
      }
    } catch {
      // Fixed outcome only. Never log the exception, callback URL or provider payload.
    }
    response.redirect(303, destination);
  }
}
