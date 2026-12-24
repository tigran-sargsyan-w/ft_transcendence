import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  type AuthenticatedRequest,
  CurrentUser,
  Public,
} from './auth.decorators.js';
import { AuthService } from './auth.service.js';
import type { PublicUser } from '../users/user-selects.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  sessionCookieOptions,
} from './session-cookie.js';

import { TWO_FACTOR_COOKIE } from './two-factor/two-factor-challenges.js';
import { clearTwoFactorCookie, setTwoFactorCookie } from './two-factor/two-factor-http.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  // passthrough: we set the cookie ourselves but still return the user,
  // so the response keeps its { data } envelope.
  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(dto);
    response.setHeader('Cache-Control', 'no-store');
    if ('challengeToken' in result) {
      response.clearCookie(SESSION_COOKIE, sessionCookieOptions);
      setTwoFactorCookie(response, result.challengeToken);
      return { twoFactorRequired: true as const };
    }
    const { token, user } = result;
    response.cookie(SESSION_COOKIE, token, {
      ...sessionCookieOptions,
      maxAge: SESSION_TTL_MS,
    });
    if (request.cookies?.[TWO_FACTOR_COOKIE]) clearTwoFactorCookie(response);

    return user;
  }

  // Protected: the guard has already checked the session cookie.
  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.authService.logout(request.cookies[SESSION_COOKIE]);

    response.clearCookie(SESSION_COOKIE, sessionCookieOptions);
    if (request.cookies?.[TWO_FACTOR_COOKIE]) clearTwoFactorCookie(response);
  }

  @Get('me')
  me(@CurrentUser() user: PublicUser) {
    return user;
  }

  // Public: the frontend asks it at startup. An anonymous visitor is a normal
  // state, so it gets 200 with no user, not a 401 in the browser console.
  // Protected routes, /me included, still answer 401 without a session.
  @Public()
  @Get('session')
  async session(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const user = await this.authService.findSessionUser(
      request.cookies?.[SESSION_COOKIE],
    );
    return { user };
  }
}
