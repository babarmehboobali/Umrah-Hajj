/**
 * Stage 1 review: in a device-qa build where the phone's dk1 key could not be loaded (secure storage unavailable,
 * loadBridgeDeviceSigner() -> null), ensureAttestSession still ran with no signer and appKey '' and signed
 * POST /v1/attest/android with an HMAC under an EMPTY key (always a 401; a wasted Play Integrity token, two schemes
 * mixed). Attestation is now skipped when there is neither a device signer nor an app key, and P2PMeshBridge does not
 * start it in device mode without a signer.
 */
import * as fs from 'fs';
import * as path from 'path';
import { ensureAttestSession, resetAttestForTests } from '@/mesh/BridgeAttest';

describe('Stage 1: never sign /v1/attest/android with an empty key', () => {
  beforeEach(() => resetAttestForTests());

  it('no device signer and no app key: nothing is fetched or signed', async () => {
    const fetchFn = jest.fn(async () => ({ ok: true, json: async () => ({ attest: 'observe', session: 'x' }) }));
    const sign = jest.fn(() => 'sig');
    const getToken = jest.fn(async () => 'token');
    await ensureAttestSession({ baseUrl: 'http://10.0.2.2:8787', appKey: '', installId: 'a'.repeat(32), fetchFn: fetchFn as unknown as typeof fetch, sign, deviceSigner: null, platform: 'android', getToken } as never);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
    expect(getToken).not.toHaveBeenCalled();
  });

  it('with an app key (legacy hmac mode) attestation still runs as before', async () => {
    const calls: string[] = [];
    const fetchFn = jest.fn(async (url: string) => {
      calls.push(url);
      return { ok: true, json: async () => ({ attest: 'observe', session: 'x' }) };
    });
    const sign = jest.fn(() => 'sig');
    await ensureAttestSession({ baseUrl: 'https://b.test', appKey: 'k', installId: 'a'.repeat(32), fetchFn: fetchFn as unknown as typeof fetch, sign, deviceSigner: null, platform: 'android', getToken: async () => 'token' } as never);
    expect(calls).toEqual(['https://b.test/v1/health', 'https://b.test/v1/attest/android']);
    expect(sign).toHaveBeenCalledWith('k', 'POST', '/v1/attest/android', {}, expect.any(Number), 'a'.repeat(32), expect.any(String));
  });

  it('P2PMeshBridge starts attestation only with a key for the mode in use', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(src).toMatch(/if \(bridgePermitted && \(bridgeCfg\.auth === 'hmac' \|\| deviceSigner\)\) void ensureAttestSession\(/);
  });
});
