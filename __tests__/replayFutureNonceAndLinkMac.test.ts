/**
 * Review follow-ups to the RoamMesh 5.1 F8 replay port (GAP_ANALYSIS section 4):
 *  1. A frame stamped AHEAD of the receiver's clock stays acceptable until timestampMs + 24 h. Its nonce must be kept
 *     that long too (it was kept only 24 h 10 min after receipt, so a captured frame could be replayed in between).
 *  2. macFor failed open with '' for a 48-character nonce that is not valid v2, so a message link with an EMPTY
 *     signature passed the group MAC check and reached decryption.
 */
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }), { virtual: true });
import { ZeroTrustSecurityEngine, zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { MESSAGE_LINK_PREFIX, buildMessageLink, openMessageLink } from '@/features/share/messageLink';

const utf8 = (s: string) => new TextEncoder().encode(s);
const KEY = 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA=';
const H = 3600_000;
const T0 = 1_800_000_000_000;

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});
const atTime = (ms: number) => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(ms);
};

describe('F8 follow-up — a frame dated in the future cannot be replayed once its nonce would have been pruned', () => {
  it('a v1 frame stamped now+23h is accepted once and refused at +24h15m, +25h, +40h and +46h', async () => {
    const z = new ZeroTrustSecurityEngine();
    atTime(T0 + 23 * H); // the sender's clock runs 23 h fast
    const env = await z.sealPayload(utf8('{"t":"future"}'), KEY, 9);
    expect(env.timestampMs).toBe(T0 + 23 * H);
    jest.setSystemTime(T0);
    expect(await z.openPayload(env, KEY)).not.toBeNull();
    for (const t of [24.25, 25, 40, 46]) {
      jest.setSystemTime(T0 + t * H);
      // Other traffic keeps flowing (and runs the prune) meanwhile.
      expect(z.acceptFresh({ nonceHex: `other-${t}`.padEnd(24, '0'), timestampMs: T0 + t * H })).toBe(true);
      expect(z.acceptFresh(env)).toBe(false);
      expect(await z.openPayload({ ...env }, KEY)).toBeNull();
    }
    // Past timestampMs + 24 h the clock window refuses it on its own.
    jest.setSystemTime(T0 + 47.5 * H);
    expect(z.acceptFresh(env)).toBe(false);
  });

  it('the same through acceptFresh with a 6 h fast clock (the example in the finding)', () => {
    const z = new ZeroTrustSecurityEngine();
    atTime(T0);
    const frame = { nonceHex: 'aabbccddeeff001122334455', timestampMs: T0 + 6 * H };
    expect(z.acceptFresh(frame)).toBe(true);
    for (const t of [24.2, 26, 29.9]) {
      jest.setSystemTime(T0 + t * H);
      expect(z.acceptFresh(frame)).toBe(false);
    }
  });

  it('expired nonces are still pruned (memory stays bounded), and a future-dated one is kept', () => {
    const z = new ZeroTrustSecurityEngine();
    atTime(T0);
    for (let i = 0; i < 100; i++) expect(z.acceptFresh({ nonceHex: i.toString(16).padStart(24, '0'), timestampMs: T0 })).toBe(true);
    expect(z.acceptFresh({ nonceHex: 'f'.repeat(24), timestampMs: T0 + 20 * H })).toBe(true);
    expect((z as any).seenNonces.size).toBe(101);
    jest.setSystemTime(T0 + 25 * H);
    expect(z.acceptFresh({ nonceHex: 'e'.repeat(24), timestampMs: T0 + 25 * H })).toBe(true);
    const left = [...(z as any).seenNonces.keys()];
    expect(left.sort()).toEqual(['e'.repeat(24), 'f'.repeat(24)]);
  });

  it('a non-finite timestamp is never fresh', () => {
    const z = new ZeroTrustSecurityEngine();
    expect(z.acceptFresh({ nonceHex: '1'.repeat(24), timestampMs: Number.NaN })).toBe(false);
    expect(z.acceptFresh({ nonceHex: '2'.repeat(24), timestampMs: Number.POSITIVE_INFINITY })).toBe(false);
  });
});

describe('macFor fails closed on a 48-character nonce that is not valid v2', () => {
  const base = { senderId: 1, timestampMs: T0, ciphertextBase64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA' };

  it('throws instead of returning an empty MAC', async () => {
    const z = new ZeroTrustSecurityEngine();
    await expect(z.macFor({ ...base, nonceHex: 'G'.repeat(48) }, KEY)).rejects.toThrow();
    await expect(z.macFor({ ...base, nonceHex: 'A'.repeat(48) }, KEY)).rejects.toThrow(); // uppercase hex
    for (const senderId of [-1, 1.5, Number.NaN]) {
      await expect(z.macFor({ ...base, senderId, nonceHex: 'a'.repeat(48) }, KEY)).rejects.toThrow();
    }
    // A well-formed v2 header still yields its 32-hex commitment, and v1 its SHA-256 MAC.
    expect(await z.macFor({ ...base, nonceHex: 'a'.repeat(48) }, KEY)).toMatch(/^[0-9a-f]{32}$/);
    expect(await z.macFor({ ...base, nonceHex: 'a'.repeat(24) }, KEY)).toMatch(/^[0-9a-f]{64}$/);
  });

  const pack = (arr: unknown[]) =>
    Buffer.from(JSON.stringify(arr), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const groups = [{ groupId: 'g1', groupKeyBase64: KEY }];

  it('a crafted link with a non-hex 48-character nonce and an empty signature is tampered and never decrypted', async () => {
    const decrypt = jest.spyOn(zeroTrustSecurity, 'decryptVerified');
    const now = Date.now();
    for (const nonce of ['G'.repeat(48), 'A'.repeat(48)]) {
      const r = await openMessageLink(`${MESSAGE_LINK_PREFIX}g=g1&e=${pack([nonce, 1, now, base.ciphertextBase64, ''])}`, groups, now);
      expect(r).toEqual({ ok: false, reason: 'tampered' });
    }
    const badHeader = await openMessageLink(`${MESSAGE_LINK_PREFIX}g=g1&e=${pack(['a'.repeat(48), -1, now, base.ciphertextBase64, ''])}`, groups, now);
    expect(badHeader).toEqual({ ok: false, reason: 'tampered' });
    expect(decrypt).not.toHaveBeenCalled();
  });

  it('an empty signature is refused before any MAC work; a genuine link still opens', async () => {
    const mac = jest.spyOn(zeroTrustSecurity, 'macFor');
    const now = Date.now();
    const r = await openMessageLink(`${MESSAGE_LINK_PREFIX}g=g1&e=${pack(['a'.repeat(24), 1, now, base.ciphertextBase64, ''])}`, groups, now);
    expect(r).toEqual({ ok: false, reason: 'tampered' });
    expect(mac).not.toHaveBeenCalled();
    const link = await buildMessageLink(groups[0]!, { id: 'm-ok', senderId: 7, senderName: 'Ayesha', text: 'At gate 79', timestampMs: now });
    const ok = await openMessageLink(link!, groups);
    expect(ok.ok && ok.message.text).toBe('At gate 79');
  });
});
