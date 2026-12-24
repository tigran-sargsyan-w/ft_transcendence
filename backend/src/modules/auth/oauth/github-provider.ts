import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { isEmail } from 'class-validator';

export const GITHUB_PROVIDER = 'github';
export const CALLBACK_PATH = '/api/v1/auth/oauth/github/callback';

export function oauthUnavailable() {
  return new ServiceUnavailableException('GitHub sign-in is unavailable', {
    errorCode: 'OAUTH_UNAVAILABLE',
  });
}

export interface GithubConfig {
  clientId: string;
  clientSecret: string;
  origin: string;
  redirectUri: string;
}

export interface GithubIdentity {
  subject: string;
  login: string;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw oauthUnavailable();
  }
  return value as Record<string, unknown>;
}

// Only fixed HTTPS provider URLs, bounded response bodies and no redirects.
// Never propagate provider errors, headers, response bodies or tokens to logs.
async function requestJson(url: string, init: RequestInit): Promise<unknown> {
  try {
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw oauthUnavailable();
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 256 * 1024) {
          await reader.cancel();
          throw oauthUnavailable();
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw oauthUnavailable();
  }
}

@Injectable()
export class GithubProvider {
  // Read on demand so the application never stores credentials in the
  // process environment or silently falls back to a plaintext config file.
  configuration(): GithubConfig | null {
    const clientId = process.env.GITHUB_CLIENT_ID ?? '';
    const path = process.env.GITHUB_CLIENT_SECRET_FILE;
    const origin = process.env.APP_ORIGIN;
    if (!/^[A-Za-z0-9_]{8,128}$/.test(clientId) || !path || !origin) {
      return null;
    }
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'https:' || parsed.origin !== origin) return null;
      const clientSecret = readFileSync(path, 'utf8').trim();
      if (!/^[A-Za-z0-9_-]{20,256}$/.test(clientSecret)) return null;
      return { clientId, clientSecret, origin, redirectUri: origin + CALLBACK_PATH };
    } catch {
      return null;
    }
  }

  requireConfiguration(): GithubConfig {
    const config = this.configuration();
    if (!config) throw oauthUnavailable();
    return config;
  }

  authorize(config: GithubConfig, state: string, challenge: string): string {
    const url = new URL('https://github.com/login/oauth/authorize');
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      scope: 'read:user user:email',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString();
    return url.toString();
  }

  async exchange(config: GithubConfig, code: string, verifier: string): Promise<string> {
    const body = record(await requestJson('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.redirectUri,
        code_verifier: verifier,
      }),
    }));
    if (body.error !== undefined || typeof body.access_token !== 'string'
        || !/^[A-Za-z0-9_-]{10,512}$/.test(body.access_token)
        || typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer') {
      throw oauthUnavailable();
    }
    // Access and refresh tokens are never persisted or returned to the browser.
    return body.access_token;
  }

  private async api(path: '/user' | '/user/emails', token: string): Promise<unknown> {
    return requestJson('https://api.github.com' + path, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'User-Agent': 'ft-transcendence-oauth',
      },
    });
  }

  async identity(token: string): Promise<GithubIdentity> {
    const body = record(await this.api('/user', token));
    if (typeof body.id !== 'number' || !Number.isSafeInteger(body.id) || body.id <= 0
        || typeof body.login !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(body.login)) {
      throw oauthUnavailable();
    }
    return { subject: String(body.id), login: body.login };
  }

  async verifiedEmail(token: string): Promise<string | null> {
    const body = await this.api('/user/emails', token);
    if (!Array.isArray(body)) throw oauthUnavailable();
    const primary = body.map(record).filter(item => item.primary === true && item.verified === true);
    if (primary.length !== 1 || typeof primary[0].email !== 'string') return null;
    const email = primary[0].email.trim().toLowerCase();
    return email.length <= 254 && isEmail(email) ? email : null;
  }
}
