import { GithubProvider, type GithubConfig } from '../../src/modules/auth/oauth/github-provider.js';

const config: GithubConfig = {
  clientId: 'Ov23TestClientId',
  clientSecret: 'synthetic-test-secret-only',
  origin: 'https://localhost:8443',
  redirectUri: 'https://localhost:8443/api/v1/auth/oauth/github/callback',
};
const token = 'gho_synthetic_test_token';

describe('GitHub OAuth provider', () => {
  const provider = new GithubProvider();
  afterEach(() => vi.unstubAllGlobals());

  it('uses exact redirect URI, minimal identity scopes and S256', () => {
    const url = new URL(provider.authorize(config, 'state', 'challenge'));
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      scope: 'read:user user:email',
      state: 'state', code_challenge: 'challenge', code_challenge_method: 'S256',
    });
    expect(url.toString()).not.toContain(config.clientSecret);
  });

  it('exchanges the code using a fixed TLS endpoint and PKCE verifier', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({
      access_token: token, token_type: 'bearer', refresh_token: 'discarded',
    }));
    vi.stubGlobal('fetch', fetch);
    expect(await provider.exchange(config, 'code', 'verifier')).toBe(token);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('https://github.com/login/oauth/access_token');
    expect(options.redirect).toBe('error');
    expect(options.method).toBe('POST');
    expect(options.body.get('client_secret')).toBe(config.clientSecret);
    expect(options.body.get('code_verifier')).toBe('verifier');
    expect(options.body.get('redirect_uri')).toBe(config.redirectUri);
  });

  it('rejects provider errors and non-bearer tokens without disclosing their bodies', async () => {
    for (const body of [
      { error: 'secret-provider-detail' },
      { access_token: token, token_type: 'invalid' },
      { access_token: 123, token_type: 'bearer' },
    ]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body)));
      await expect(provider.exchange(config, 'code', 'verifier')).rejects.toThrow('GitHub sign-in is unavailable');
    }
  });

  it('uses the authenticated stable numeric identity, not email or username as key', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ id: 12345, login: 'renamed-user', email: 'untrusted@example.test' }));
    vi.stubGlobal('fetch', fetch);
    expect(await provider.identity(token)).toEqual({ subject: '12345', login: 'renamed-user' });
    expect(fetch.mock.calls[0][0]).toBe('https://api.github.com/user');
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer ' + token);
  });

  it('rejects malformed or unsafe provider identity', async () => {
    for (const body of [{ id: '123', login: 'name' }, { id: 0, login: 'name' }, { id: 123, login: 'a\0b' }]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body)));
      await expect(provider.identity(token)).rejects.toThrow();
    }
  });

  it('accepts only a unique verified primary email and normalizes it', async () => {
    const email = { primary: true, verified: true, email: ' User@Example.test ' };
    for (const [body, expected] of [
      [[email], 'user@example.test'],
      [[{ ...email, verified: false }], null],
      [[{ ...email, primary: false }], null],
      [[email, email], null],
      [[{ ...email, email: 'invalid' }], null],
    ] as const) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body)));
      expect(await provider.verifiedEmail(token)).toBe(expected);
    }
  });

  it('fails closed on transport and oversized provider responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('private-detail')));
    await expect(provider.identity(token)).rejects.toThrow('GitHub sign-in is unavailable');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x'.repeat(262145))));
    await expect(provider.identity(token)).rejects.toThrow('GitHub sign-in is unavailable');
  });
});
