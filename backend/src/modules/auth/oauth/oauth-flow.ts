import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';

export const FLOW_TTL_MS = 5 * 60_000;
export const FLOW_LIMIT = 1024;
export const FLOW_COOKIE = '__Host-ft_oauth';
export const FLOW_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
};

export type FlowPurpose = { kind: 'login' } | { kind: 'link'; userId: string; sessionHash: string };
export type OAuthFlow = FlowPurpose & {
  verifier: string;
  browserHash: string;
  expiresAt: number;
};

const random = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const valid = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export function invalidFlow() {
  return new UnauthorizedException('OAuth flow is invalid or expired', {
    errorCode: 'OAUTH_INVALID_FLOW',
  });
}

// Single backend instance. A restart safely invalidates outstanding flows.
// No asynchronous operation between lookup and deletion: one-use consumption.
@Injectable()
export class OAuthFlowStore {
  private readonly flows = new Map<string, OAuthFlow>();

  begin(purpose: FlowPurpose) {
    const now = Date.now();
    for (const [key, flow] of this.flows) {
      if (flow.expiresAt <= now) this.flows.delete(key);
    }
    if (this.flows.size >= FLOW_LIMIT) {
      throw new ServiceUnavailableException('Too many pending sign-in attempts');
    }
    const state = random();
    const browser = random();
    const verifier = random();
    this.flows.set(digest(state), {
      ...purpose, verifier, browserHash: digest(browser), expiresAt: now + FLOW_TTL_MS,
    });
    return {
      state, browser,
      challenge: createHash('sha256').update(verifier).digest('base64url'),
    };
  }

  consume(state: unknown, browser: unknown): OAuthFlow {
    if (!valid(state) || !valid(browser)) throw invalidFlow();
    const key = digest(state);
    const flow = this.flows.get(key);
    if (!flow || flow.expiresAt <= Date.now()) {
      this.flows.delete(key);
      throw invalidFlow();
    }
    if (flow.browserHash !== digest(browser)) throw invalidFlow();
    this.flows.delete(key);
    return flow;
  }
}
