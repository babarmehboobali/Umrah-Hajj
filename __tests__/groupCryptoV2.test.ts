import { groupOpenV2, groupSealV2, deriveGroupAeadKey } from '../src/mesh/GroupCryptoV2';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { bytesToBase64 } from '../src/engines/BeaconProtocol';

jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));

const key = new Uint8Array(32).map((_, i) => i + 1);
const nonce = new Uint8Array(12).map((_, i) => 200 - i);
const msg = new TextEncoder().encode('meet at the north gate');

describe('group AEAD v2 (pure, not wired yet)', () => {
  test('round trip + HKDF is per-group', () => {
    const s = groupSealV2(msg, key, 'g1', 7, nonce, 1000);
    expect(new TextDecoder().decode(groupOpenV2(s, key, 'g1')!)).toBe('meet at the north gate');
    expect(deriveGroupAeadKey(key, 'g1')).not.toEqual(deriveGroupAeadKey(key, 'g2'));
  });
  test('tamper, wrong group, wrong sender, wrong time all fail', () => {
    const s = groupSealV2(msg, key, 'g1', 7, nonce, 1000);
    const flipped = { ...s, c: s.c.map((b, i) => (i === 3 ? b ^ 1 : b)) };
    expect(groupOpenV2(flipped, key, 'g1')).toBeNull();
    expect(groupOpenV2(s, key, 'g2')).toBeNull();
    expect(groupOpenV2({ ...s, senderId: 8 }, key, 'g1')).toBeNull();
    expect(groupOpenV2({ ...s, timestampMs: 1001 }, key, 'g1')).toBeNull();
    expect(groupOpenV2(s, new Uint8Array(32), 'g1')).toBeNull();
  });
});

describe('v1 group envelope hardening (wire-compatible)', () => {
  const gk = bytesToBase64(key);
  test('honest v1 envelopes still verify and decrypt', async () => {
    const env = await zeroTrustSecurity.sealPayload(msg, gk, 42);
    expect(await zeroTrustSecurity.verifySignatureOnly(env, gk)).toBe(true);
    expect(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(env, gk))).toBe('meet at the north gate');
  });
  test('non-canonical ciphertext text is rejected even before the MAC', async () => {
    const env = await zeroTrustSecurity.sealPayload(msg, gk, 42);
    expect(await zeroTrustSecurity.verifySignatureOnly({ ...env, ciphertextBase64: env.ciphertextBase64 + '\u0080' }, gk)).toBe(false);
    expect(await zeroTrustSecurity.verifySignatureOnly({ ...env, signatureHex: env.signatureHex.replace(/.$/, '0') === env.signatureHex ? 'x' : env.signatureHex.replace(/.$/, '0') }, gk)).toBe(false);
  });
});
