import { generateSecret, generateURI, verify } from 'otplib';
import { validTotpSecret } from './two-factor-crypto.js';

export const TOTP_PERIOD = 30;
const issuer = 'ft_transcendence';

export function newTotpEnrollment(label: string) {
  try {
    const secret = generateSecret({ length: 20 });
    if (!validTotpSecret(secret)) throw new Error();
    const uri = generateURI({ issuer, label, secret, algorithm: 'sha1', digits: 6, period: TOTP_PERIOD });
    return { secret, uri };
  } catch {
    throw new Error('Two-factor setup unavailable');
  }
}

// Return the matched time step, not just a boolean. The caller must enforce
// monotonic step consumption atomically in PostgreSQL before creating a session.
export async function matchedTotpStep(
  secret: string, token: unknown, epoch = Math.floor(Date.now() / 1000),
): Promise<number | null> {
  if (!validTotpSecret(secret) || typeof token !== 'string' || token.length !== 6 || !/^\d{6}$/.test(token)) return null;
  try {
    const result = await verify({
      secret, token, algorithm: 'sha1', digits: 6, period: TOTP_PERIOD,
      epoch, epochTolerance: TOTP_PERIOD,
    });
    if (!result.valid || !('timeStep' in result) || typeof result.timeStep !== 'number'
        || !Number.isSafeInteger(result.timeStep) || result.timeStep < 0
        || Math.abs(result.timeStep - Math.floor(epoch / TOTP_PERIOD)) > 1) return null;
    return result.timeStep;
  } catch {
    // Do not surface library errors with secret/token values.
    throw new Error('Two-factor verification unavailable');
  }
}
