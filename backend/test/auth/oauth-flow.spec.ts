import { createHash } from 'node:crypto';
import { FLOW_LIMIT, FLOW_TTL_MS, OAuthFlowStore } from '../../src/modules/auth/oauth/oauth-flow.js';

describe('OAuth browser-bound flow state', () => {
  afterEach(() => vi.useRealTimers());

  it('uses independent random state, browser binding and S256 verifier', () => {
    const store = new OAuthFlowStore();
    const first = store.begin({ kind: 'login' });
    const second = store.begin({ kind: 'login' });
    expect(first.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Set([first.state, first.browser, second.state, second.browser]).size).toBe(4);
    const flow = store.consume(first.state, first.browser);
    expect(first.challenge).toBe(createHash('sha256').update(flow.verifier).digest('base64url'));
    expect(() => store.consume(first.state, first.browser)).toThrow();
  });

  it('does not consume another browser’s flow on a binding mismatch', () => {
    const store = new OAuthFlowStore();
    const first = store.begin({ kind: 'login' });
    const other = store.begin({ kind: 'login' });
    expect(() => store.consume(first.state, other.browser)).toThrow();
    expect(store.consume(first.state, first.browser).kind).toBe('login');
  });

  it('rejects repeated or malformed state values and missing cookies', () => {
    const store = new OAuthFlowStore();
    const flow = store.begin({ kind: 'login' });
    for (const invalid of [undefined, '', {}, [flow.state, flow.state]]) {
      expect(() => store.consume(invalid, flow.browser)).toThrow();
    }
    expect(() => store.consume(flow.state, undefined)).toThrow();
  });

  it('expires at the exact TTL boundary', () => {
    vi.useFakeTimers();
    const store = new OAuthFlowStore();
    const flow = store.begin({ kind: 'login' });
    vi.advanceTimersByTime(FLOW_TTL_MS);
    expect(() => store.consume(flow.state, flow.browser)).toThrow();
  });

  it('bounds state capacity, then reclaims expired entries', () => {
    vi.useFakeTimers();
    const store = new OAuthFlowStore();
    for (let i = 0; i < FLOW_LIMIT; i++) store.begin({ kind: 'login' });
    expect(() => store.begin({ kind: 'login' })).toThrow();
    vi.advanceTimersByTime(FLOW_TTL_MS);
    expect(store.begin({ kind: 'login' }).state).toHaveLength(43);
  });

  it('preserves the link purpose and original session binding', () => {
    const store = new OAuthFlowStore();
    const flow = store.begin({ kind: 'link', userId: 'local-user', sessionHash: 'session-hash' });
    expect(store.consume(flow.state, flow.browser)).toMatchObject({
      kind: 'link', userId: 'local-user', sessionHash: 'session-hash',
    });
  });
});
