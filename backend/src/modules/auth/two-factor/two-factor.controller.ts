import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser, Public, type AuthenticatedRequest } from '../auth.decorators.js';
import { AuthService } from '../auth.service.js';
import type { PublicUser } from '../../users/user-selects.js';
import { TwoFactorDisableDto, TwoFactorEnableDto, TwoFactorRegenerateDto, TwoFactorSetupDto, TwoFactorVerifyDto } from './dto/two-factor.dto.js';
import { SESSION_COOKIE, SESSION_TTL_MS, sessionCookieOptions } from '../session-cookie.js';
import { TWO_FACTOR_COOKIE } from './two-factor-challenges.js';
import { invalidTwoFactor } from './two-factor-errors.js';
import { clearTwoFactorCookie, setTwoFactorCookie } from './two-factor-http.js';
import { TwoFactorService } from './two-factor.service.js';

@Controller('auth/2fa')
@UseGuards(ThrottlerGuard)
export class TwoFactorController {
  constructor(private readonly twoFactor: TwoFactorService, private readonly auth: AuthService) {}

  @Get('status')
  status(@CurrentUser() user: PublicUser, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    return this.twoFactor.status(user.id);
  }

  @Post('setup')
  @HttpCode(200)
  async setup(@CurrentUser() user: PublicUser, @Req() request: AuthenticatedRequest,
    @Body() dto: TwoFactorSetupDto, @Res({ passthrough: true }) response: Response) {
    const { challengeToken, ...enrollment } = await this.twoFactor.setup(user.id, request.cookies[SESSION_COOKIE], dto.password);
    setTwoFactorCookie(response, challengeToken);
    return enrollment;
  }

  @Post('enable')
  @HttpCode(200)
  async enable(@CurrentUser() user: PublicUser, @Req() request: AuthenticatedRequest,
    @Body() dto: TwoFactorEnableDto, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    const result = await this.twoFactor.enable(user.id, request.cookies[SESSION_COOKIE], request.cookies[TWO_FACTOR_COOKIE], dto.code);
    response.clearCookie(SESSION_COOKIE, sessionCookieOptions);
    clearTwoFactorCookie(response);
    return result;
  }

  @Post('disable')
  @HttpCode(204)
  async disable(@CurrentUser() user: PublicUser, @Req() request: AuthenticatedRequest,
    @Body() dto: TwoFactorDisableDto, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    await this.twoFactor.disable(user.id, request.cookies[SESSION_COOKIE], dto.code, dto.method, dto.password);
    response.clearCookie(SESSION_COOKIE, sessionCookieOptions);
    clearTwoFactorCookie(response);
  }

  @Post('recovery-codes')
  @HttpCode(200)
  regenerate(@CurrentUser() user: PublicUser, @Req() request: AuthenticatedRequest,
    @Body() dto: TwoFactorRegenerateDto, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    return this.twoFactor.regenerate(user.id, request.cookies[SESSION_COOKIE], dto.code, dto.password);
  }

  @Public()
  @Post('verify')
  @HttpCode(200)
  async verify(@Req() request: AuthenticatedRequest, @Body() dto: TwoFactorVerifyDto,
    @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    if (await this.auth.findSession(request.cookies?.[SESSION_COOKIE])) throw invalidTwoFactor();
    const { token, user } = await this.auth.verifyTwoFactor(request.cookies?.[TWO_FACTOR_COOKIE], dto.code, dto.method);
    response.cookie(SESSION_COOKIE, token, { ...sessionCookieOptions, maxAge: SESSION_TTL_MS });
    clearTwoFactorCookie(response);
    return user;
  }
}
