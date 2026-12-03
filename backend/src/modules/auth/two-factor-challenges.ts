import { createHash, randomBytes } from 'node:crypto';

export const TWO_FACTOR_TTL_MS = 5 * 60_000;
export const TWO_FACTOR_MAX_ATTEMPTS = 10;
export const TWO_FACTOR_LIMIT = 1024;
export const TWO_FACTOR_COOKIE = '__Host-ft_2fa';
export const TWO_FACTOR_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
};

export class TwoFactorChallengeError extends Error {
  constructor(readonly reason: 'invalid' | 'limited' | 'capacity') {
    super('Two-factor challenge unavailable');
  }
}

// A fresh credential identifier must be generated on every enrollment; the
// verifier must compare it with the current DB credential in its transaction.
type Login = { purpose: 'login'; userId: string; credentialId: string };
type Enrollment = { purpose: 'enroll'; userId: string; sessionHash: string; secret: string };
type Challenge = Login | Enrollment;
type Entry = {
  challenge: Challenge;
  expiresAt: number;
  attempts: number;
  busy: boolean;
};
type Budget = { attempts: number; expiresAt: number };
export type Attempt<T> = {
  challenge: Readonly<T>;
  assertActive(): void;
  finish(): void;
  release(): void;
};

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const validToken = (token: unknown): token is string =>
  typeof token === 'string' && token.length === 43 && /^[A-Za-z0-9_-]{43}$/.test(token);
const budgetKey = (userId: string, purpose: Challenge['purpose'] | 'manage') => `${purpose}:${userId}`;

// Single backend instance, like OAuthFlowStore. The token is only delivered in
// an HttpOnly cookie; only its hash is stored here. Enrollment is additionally
// bound to the initiating authenticated session. A restart invalidates flows.
export class TwoFactorChallengeStore {
  private readonly entries = new Map<string, Entry>();
  private readonly budgets = new Map<string, Budget>();

  constructor(private readonly now: () => number = Date.now) {}

  private prune(now: number) {
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
    for (const [key, budget] of this.budgets) {
      if (budget.expiresAt <= now) this.budgets.delete(key);
    }
  }

  private begin(challenge: Challenge): string {
    const now = this.now();
    this.prune(now);
    const budget = this.budgets.get(budgetKey(challenge.userId, challenge.purpose));
    if (budget && budget.attempts >= TWO_FACTOR_MAX_ATTEMPTS) {
      throw new TwoFactorChallengeError('limited');
    }
    // At most one outstanding challenge per account/purpose. Do not replace
    // an active verification, and never reset its account attempt budget.
    for (const [key, entry] of this.entries) {
      if (entry.challenge.userId === challenge.userId && entry.challenge.purpose === challenge.purpose) {
        if (entry.busy) throw new TwoFactorChallengeError('limited');
        this.entries.delete(key);
      }
    }
    if (this.entries.size >= TWO_FACTOR_LIMIT) throw new TwoFactorChallengeError('capacity');
    const token = randomBytes(32).toString('base64url');
    this.entries.set(digest(token), { challenge, expiresAt: now + TWO_FACTOR_TTL_MS, attempts: 0, busy: false });
    return token;
  }

  beginLogin(userId: string, credentialId: string): string {
    return this.begin({ purpose: 'login', userId, credentialId });
  }

  beginEnrollment(userId: string, sessionHash: string, secret: string): string {
    return this.begin({ purpose: 'enroll', userId, sessionHash, secret });
  }

  private reserve<T extends Challenge>(token: unknown, matches: (challenge: Challenge) => challenge is T): Attempt<T> {
    const now = this.now();
    this.prune(now);
    if (!validToken(token)) throw new TwoFactorChallengeError('invalid');
    const key = digest(token);
    const entry = this.entries.get(key);
    if (!entry || !matches(entry.challenge)) throw new TwoFactorChallengeError('invalid');
    if (entry.busy || entry.attempts >= TWO_FACTOR_MAX_ATTEMPTS) throw new TwoFactorChallengeError('limited');
    const account = budgetKey(entry.challenge.userId, entry.challenge.purpose);
    let budget = this.budgets.get(account);
    if (!budget) {
      if (this.budgets.size >= TWO_FACTOR_LIMIT) throw new TwoFactorChallengeError('capacity');
      budget = { attempts: 0, expiresAt: now + TWO_FACTOR_TTL_MS };
      this.budgets.set(account, budget);
    }
    if (budget.attempts >= TWO_FACTOR_MAX_ATTEMPTS) throw new TwoFactorChallengeError('limited');
    // Reserve synchronously before async DB/crypto work. Failed or aborted
    // verifications keep their charge; only a committed success refunds it.
    budget.attempts++;
    entry.attempts++;
    entry.busy = true;
    let active = true;
    const assertActive = () => {
      if (!active || this.entries.get(key) !== entry || entry.expiresAt <= this.now()) {
        throw new TwoFactorChallengeError('invalid');
      }
    };
    return {
      challenge: Object.freeze({ ...entry.challenge }),
      assertActive,
      finish: () => {
        if (!active) return;
        active = false;
        if (this.entries.get(key) === entry) this.entries.delete(key);
        // Refund exactly this reservation, not previous failures. The same
        // account may already have a new budget after expiry; never touch it.
        if (this.budgets.get(account) === budget) {
          budget.attempts--;
          if (budget.attempts === 0) this.budgets.delete(account);
        }
      },
      release: () => {
        if (!active) return;
        active = false;
        if (this.entries.get(key) !== entry) return;
        if (entry.attempts >= TWO_FACTOR_MAX_ATTEMPTS || entry.expiresAt <= this.now()) {
          this.entries.delete(key);
        } else {
          entry.busy = false;
        }
      },
    };
  }

  // Authenticated settings operations share a separate bounded account budget.
  chargeManagementAttempt(userId: string): void {
    const now = this.now();
    this.prune(now);
    const account = budgetKey(userId, 'manage');
    let budget = this.budgets.get(account);
    if (!budget) {
      if (this.budgets.size >= TWO_FACTOR_LIMIT) throw new TwoFactorChallengeError('capacity');
      budget = { attempts: 0, expiresAt: now + TWO_FACTOR_TTL_MS };
      this.budgets.set(account, budget);
    }
    if (budget.attempts >= TWO_FACTOR_MAX_ATTEMPTS) throw new TwoFactorChallengeError('limited');
    budget.attempts++;
  }

  reserveLogin(token: unknown): Attempt<Login> {
    return this.reserve(token, (challenge): challenge is Login => challenge.purpose === 'login');
  }

  reserveEnrollment(token: unknown, userId: string, sessionHash: string): Attempt<Enrollment> {
    return this.reserve(token, (challenge): challenge is Enrollment => challenge.purpose === 'enroll'
      && challenge.userId === userId && challenge.sessionHash === sessionHash);
  }

  // On credential changes/logout, invalidate flows without clearing rate limits.
  revokeUser(userId: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.challenge.userId === userId) this.entries.delete(key);
    }
  }
}
