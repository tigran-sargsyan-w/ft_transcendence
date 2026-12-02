import type { Response } from 'express';
import { TWO_FACTOR_COOKIE, TWO_FACTOR_COOKIE_OPTIONS, TWO_FACTOR_TTL_MS } from './two-factor-challenges.js';

export function setTwoFactorCookie(response: Response, token: string) {
  response.setHeader('Cache-Control', 'no-store');
  response.cookie(TWO_FACTOR_COOKIE, token, { ...TWO_FACTOR_COOKIE_OPTIONS, maxAge: TWO_FACTOR_TTL_MS });
}

export function clearTwoFactorCookie(response: Response) {
  response.clearCookie(TWO_FACTOR_COOKIE, TWO_FACTOR_COOKIE_OPTIONS);
}
