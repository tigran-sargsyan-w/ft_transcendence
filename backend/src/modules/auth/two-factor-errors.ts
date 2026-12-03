import { HttpException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { TwoFactorChallengeError } from './two-factor-challenges.js';

export const invalidTwoFactor = () => new UnauthorizedException('Invalid or expired two-factor verification', {
  errorCode: 'TWO_FACTOR_INVALID',
});

export const reauthenticationRequired = () => new UnauthorizedException('Confirm your password or sign in again before changing two-factor settings', {
  errorCode: 'TWO_FACTOR_REAUTH_REQUIRED',
});

// The global exception filter logs unknown exceptions. Prisma/library errors
// could include input data, so expose only fixed errors at the 2FA boundary.
export async function safeTwoFactor<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (error instanceof TwoFactorChallengeError) {
      if (error.reason === 'invalid') throw invalidTwoFactor();
      if (error.reason === 'limited') {
        throw new HttpException('Too many two-factor attempts; try again later', 429, { errorCode: 'TWO_FACTOR_LIMITED' });
      }
    }
    throw new ServiceUnavailableException('Two-factor authentication unavailable', { errorCode: 'TWO_FACTOR_UNAVAILABLE' });
  }
}
