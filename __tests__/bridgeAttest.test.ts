import { attestHeaders, attestNonce, attestQueryValue, ensureAttestSession, resetAttestForTests } from '../src/mesh/BridgeAttest';
import { signBridgeRequest } from '../src/mesh/InternetBridge';

const INSTALL = 'ab'.repeat(16);
const mkFetch = (health: unknown, attest?: { status: number; body: unknown }) =>
  jest.fn(async (url: string) => {
    if (String(url).endsWith('/v1/health')) return { ok: true, json: async () => health } as Response;
    return { ok: (attest?.status ?? 200) < 300, status: attest?.status ?? 200, json: async () => attest?.body } as Response;
  });

describe('BridgeAttest (client, inert unless the Worker enables it)', () => {
  beforeEach(() => resetAttestForTests());

  it('is a no-op when the Worker reports attest=off or has no such field (old Worker)', async () => {
    for (const health of [{ attest: 'off' }, { ok: true }]) {
      resetAttestForTests();
      const f = mkFetch(health);
      const getToken = jest.fn(async () => 'tok');
      await ensureAttestSession({ baseUrl: 'https://x', installId: INSTALL, appKey: 'k', fetchFn: f as never, platform: 'android', getToken, sign: signBridgeRequest });
      expect(getToken).not.toHaveBeenCalled();
      expect(f).toHaveBeenCalledTimes(1); // health only
      expect(attestHeaders()).toEqual({});
    }
  });

  it('on iOS it never asks for a token (App Attest is not implemented yet)', async () => {
    const f = mkFetch({ attest: 'observe' });
    const getToken = jest.fn(async () => 'tok');
    await ensureAttestSession({ baseUrl: 'https://x', installId: INSTALL, appKey: 'k', fetchFn: f as never, platform: 'ios', getToken, sign: signBridgeRequest });
    expect(getToken).not.toHaveBeenCalled();
    expect(attestHeaders()).toEqual({});
  });

  it('observe mode: asks Play Integrity with the bound nonce, posts a signed request, keeps the session in memory', async () => {
    const f = mkFetch({ attest: 'observe' }, { status: 200, body: { ok: true, session: 'SESSION.TOKEN' } });
    const now = 1_800_000_000_000;
    let seenNonce = '';
    await ensureAttestSession({
      baseUrl: 'https://x', installId: INSTALL, appKey: 'k', fetchFn: f as never, now: () => now, platform: 'android',
      getToken: async (n) => { seenNonce = n; return 'INTEGRITY_TOKEN'; }, sign: signBridgeRequest,
    });
    expect(seenNonce).toBe(attestNonce(INSTALL, now));
    const call = (f.mock.calls as unknown as [string, RequestInit][]).find((c) => c[0].endsWith('/v1/attest/android'))!;
    const headers = call[1].headers as Record<string, string>;
    expect(headers['x-umb-install']).toBe(INSTALL);
    expect(headers['x-umb-sig']).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.parse(call[1].body as string)).toEqual({ token: 'INTEGRITY_TOKEN', ts: String(now) });
    expect(attestHeaders(now + 1000)).toEqual({ 'x-umb-session': 'SESSION.TOKEN' });
    expect(attestQueryValue(now + 1000)).toBe('SESSION.TOKEN');
    expect(attestHeaders(now + 6 * 3600 * 1000)).toEqual({}); // stale sessions are not sent
  });

  it('never throws when the token is unavailable or the server rejects it', async () => {
    const f = mkFetch({ attest: 'require' }, { status: 401, body: { error: 'attest_failed' } });
    await expect(ensureAttestSession({ baseUrl: 'https://x', installId: INSTALL, appKey: 'k', fetchFn: f as never, platform: 'android', getToken: async () => null, sign: signBridgeRequest })).resolves.toBeUndefined();
    resetAttestForTests();
    const f2 = mkFetch({ attest: 'require' }, { status: 401, body: {} });
    await expect(ensureAttestSession({ baseUrl: 'https://x', installId: INSTALL, appKey: 'k', fetchFn: f2 as never, platform: 'android', getToken: async () => 'T', sign: signBridgeRequest })).resolves.toBeUndefined();
    expect(attestHeaders()).toEqual({});
  });

  it("the 'ses' query parameter is excluded from the signed canonical query (WebSocket upgrades)", () => {
    const a = signBridgeRequest('k', 'GET', '/v1/ws', { rt: 'r' }, 1, INSTALL, '');
    const b = signBridgeRequest('k', 'GET', '/v1/ws', { rt: 'r', ses: 'whatever' }, 1, INSTALL, '');
    expect(a).toBe(b);
  });
});
