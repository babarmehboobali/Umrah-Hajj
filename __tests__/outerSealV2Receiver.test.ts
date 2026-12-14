/**
 * GAP_ANALYSIS P5 — outer seal v2 RECEIVER in Hajj (port of RoamMesh 5.1 `OuterSealV2.ts` + ZeroTrustSecurity dual open)
 * and the 24 h replay window fix (F8).
 *
 * Cross-app vectors: the envelopes below were produced by RoamMesh's own source
 * (RoamMesh-5.0/src/mesh/OuterSealV2.ts @ 4f0af65, RoamMesh's own @noble install). Vector A is the known answer pinned
 * in RoamMesh `__tests__/outerSealV2_51.test.ts`; vector B is a realistic Arabic chat body built the same way. Hajj must
 * open both and must keep SENDING v1.
 */
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }), { virtual: true });
import * as fs from 'fs';
import * as path from 'path';
import * as nodeCrypto from 'crypto';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { ZeroTrustSecurityEngine } from '@/engines/ZeroTrustSecurity';
import { deriveOuterKeysV2, isOuterV2, openOuterV2, outerCommitmentV2, sealOuterV2, type OuterEnvelope } from '@/mesh/OuterSealV2';
import { isValidForeignEnvelopeShape } from '@/mesh/RelayPolicy';
import { frameMatchesEnvelope } from '@/mesh/MeshProtocol';
import { MESSAGE_LINK_PREFIX, openMessageLink } from '@/features/share/messageLink';

const utf8 = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const hex = (s: string) => Uint8Array.from(s.match(/../g)!.map((b) => parseInt(b, 16)));
const KEY = 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA=';

/** RoamMesh 5.1 vector A (pinned known answer of the composition). */
const RM_A: OuterEnvelope = {
  nonceHex: '000102030405060708090a0b0c0d0e0f1011121314151617',
  senderId: 4242,
  timestampMs: 1_800_000_000_000,
  ciphertextBase64: '7UAefZ4e341PJaZUq3gv6RPODpR6UVuxr/98MZrSF/fO7g==',
  signatureHex: '6533da67a2aada24c0df2fbb65434212',
};
const RM_A_PLAIN = '{"t":"hello mesh"}';
/** RoamMesh 5.1 vector B (Arabic group chat body, built with RoamMesh's sealOuterV2). */
const RM_B_PLAIN = '{"id":"rm51-msg-0001","type":"text","text":"السلام عليكم — نحن عند باب الملك فهد","n":"Ayesha","_wb":"chat"}';
const RM_B: OuterEnvelope = {
  nonceHex: 'a0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7',
  senderId: 31337,
  timestampMs: 1_800_000_123_456,
  ciphertextBase64:
    'YtLgYPb1mEPFtc9FZh2o40SIzQ4lj3Xe9X2nUuKC3L0iPWBfaDde9mq8HmxPo6peUmJcOrYARz+S27506sHCB+PPxrae9Iq3EV0wPDSb4l7eBvuo8QSQx95rPGDQKLjPymldcy+4RdhstMpMgAjxz0SutpE361MvlkrxlZj78FmFZ7gQQbauM5BJTfUOj9ThDXWntKyq5TU4bQ==',
  signatureHex: '3325a2942a8e1c6c32a6405f8febee47',
};

/** Independent v1 builder (the deployed homemade seal: SHA-256 counter keystream + SHA-256 tag), straight from Node. */
function sealV1(plain: Uint8Array, key: string, senderId: number, timestampMs: number, nonceHex: string): OuterEnvelope {
  const ks = new Uint8Array(plain.length);
  for (let off = 0, ctr = 0; off < plain.length; ctr++) {
    const block = nodeCrypto.createHash('sha256').update(`${key}:${nonceHex}:${ctr}`, 'utf8').digest();
    for (let i = 0; i < 32 && off < plain.length; i++) ks[off++] = block[i]!;
  }
  const ct = Buffer.from(plain.map((b, i) => b ^ ks[i]!)).toString('base64');
  const sig = nodeCrypto.createHash('sha256').update(`${key}|${nonceHex}|${senderId}|${timestampMs}|${ct}`, 'utf8').digest('hex');
  return { nonceHex, senderId, timestampMs, ciphertextBase64: ct, signatureHex: sig };
}

afterEach(() => jest.useRealTimers());
const atTime = (ms: number) => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
  jest.setSystemTime(ms);
};

describe('P5 — the v2 opener is RoamMesh 5.1 byte for byte', () => {
  it('the primitive is the standard XChaCha20-Poly1305 (draft-irtf-cfrg-xchacha-03, A.3.1)', () => {
    const out = xchacha20poly1305(
      hex('808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f'),
      hex('404142434445464748494a4b4c4d4e4f5051525354555657'),
      hex('50515253c0c1c2c3c4c5c6c7'),
    ).encrypt(utf8("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it."));
    const h = Buffer.from(out).toString('hex');
    expect(h.slice(0, 32)).toBe('bd6d179d3e83d43b9576579493c0e939');
    expect(h.slice(-32)).toBe('c0875924c1c7987947deafd8780acf49');
  });

  it('Hajj opens both RoamMesh v2 frames and reproduces them exactly from the same inputs', () => {
    const keys = deriveOuterKeysV2(KEY);
    expect(isOuterV2(RM_A)).toBe(true);
    expect(dec(openOuterV2(RM_A, keys)!)).toBe(RM_A_PLAIN);
    expect(dec(openOuterV2(RM_B, keys)!)).toBe(RM_B_PLAIN);
    expect(outerCommitmentV2(RM_A, keys)).toBe(RM_A.signatureHex);
    expect(sealOuterV2(utf8(RM_A_PLAIN), keys, RM_A.senderId, RM_A.timestampMs, hex(RM_A.nonceHex))).toEqual(RM_A);
    expect(sealOuterV2(utf8(RM_B_PLAIN), keys, RM_B.senderId, RM_B.timestampMs, hex(RM_B.nonceHex))).toEqual(RM_B);
  });

  it('every field is authenticated; a wrong key, truncation or a v1-length nonce never opens', () => {
    const keys = deriveOuterKeysV2(KEY);
    const bad: OuterEnvelope[] = [
      { ...RM_B, senderId: RM_B.senderId + 1 },
      { ...RM_B, timestampMs: RM_B.timestampMs + 1 },
      { ...RM_B, nonceHex: RM_B.nonceHex.replace(/^a0/, 'a1') },
      { ...RM_B, signatureHex: RM_B.signatureHex.replace(/.$/, (c) => (c === '0' ? '1' : '0')) },
      { ...RM_B, ciphertextBase64: Buffer.from(Buffer.from(RM_B.ciphertextBase64, 'base64').map((b, i) => (i === 3 ? b ^ 1 : b))).toString('base64') },
      { ...RM_B, ciphertextBase64: RM_B.ciphertextBase64.slice(0, -4) },
      { ...RM_B, ciphertextBase64: '' },
      { ...RM_B, nonceHex: RM_B.nonceHex.slice(0, 24) },
    ];
    for (const b of bad) expect(openOuterV2(b, keys)).toBeNull();
    expect(openOuterV2(RM_B, deriveOuterKeysV2(KEY.replace('q8', 'q9')))).toBeNull();
    expect(openOuterV2(null, keys)).toBeNull();
    expect(openOuterV2({ ...RM_B, senderId: 1.5 }, keys)).toBeNull();
  });

  it('relays and frame identity accept the v2 shape unchanged (no wire change)', () => {
    expect(isValidForeignEnvelopeShape({ o: RM_B.senderId, ch: 'chat', env: RM_B } as never, RM_B.timestampMs + 1000)).toBe(true);
    expect(frameMatchesEnvelope({ id: RM_B.nonceHex, o: RM_B.senderId }, RM_B)).toBe(true);
  });
});

describe('P5 — ZeroTrustSecurity: dual open, v1 send unchanged', () => {
  it('Hajj opens a RoamMesh v2 group frame through every receive entry point', async () => {
    atTime(RM_B.timestampMs + 60_000);
    const z = new ZeroTrustSecurityEngine();
    expect(await z.verifySignatureOnly(RM_B, KEY)).toBe(true);
    expect(await z.verifySignatureOnly(RM_B, KEY.replace('q8', 'q9'))).toBe(false);
    expect(dec(await z.decryptVerified(RM_B, KEY))).toBe(RM_B_PLAIN);
    expect(await z.macFor(RM_B, KEY)).toBe(RM_B.signatureHex);
    expect(await z.verifyEnvelope(RM_B, KEY)).toBe(true);
    expect(await z.verifyEnvelope(RM_B, KEY)).toBe(false); // replay
    const z2 = new ZeroTrustSecurityEngine();
    expect(dec((await z2.openPayload(RM_B, KEY))!.plaintext)).toBe(RM_B_PLAIN);
    expect(await z2.openPayload(RM_B, KEY)).toBeNull(); // replay
  });

  it('a corrupted v2 copy is not authentic for a relay, decryptVerified throws, and the genuine frame still opens', async () => {
    atTime(RM_B.timestampMs + 1000);
    const z = new ZeroTrustSecurityEngine();
    const raw = Buffer.from(RM_B.ciphertextBase64, 'base64');
    raw[0] = raw[0]! ^ 0x40;
    const corrupted = { ...RM_B, ciphertextBase64: raw.toString('base64') };
    expect(await z.macFor(corrupted, KEY)).toBe(corrupted.signatureHex); // header commitment still matches
    expect(await z.verifySignatureOnly(corrupted, KEY)).toBe(false);
    await expect(z.decryptVerified(corrupted, KEY)).rejects.toThrow();
    expect(await z.openPayload(corrupted, KEY)).toBeNull();
    expect(await z.openPayload(RM_B, KEY)).not.toBeNull();
  });

  it('Hajj still SENDS v1 only, byte-compatible with the deployed seal (no send switch exists)', async () => {
    const z = new ZeroTrustSecurityEngine();
    const body = utf8(JSON.stringify({ text: 'السلام عليكم', n: 1 }));
    // Even an options argument shaped like RoamMesh's `{ v: 2 }` cannot select v2 here.
    const sent = await (z.sealPayload as (...a: unknown[]) => Promise<OuterEnvelope>)(body, KEY, 21, { v: 2 });
    expect(sent.nonceHex).toHaveLength(24);
    expect(sent.signatureHex).toHaveLength(64);
    expect(isOuterV2(sent)).toBe(false);
    // Recompute it with the independent v1 builder: identical ciphertext and tag.
    expect(sealV1(body, KEY, 21, sent.timestampMs, sent.nonceHex)).toEqual(sent);
    expect(await z.verifySignatureOnly(sent, KEY)).toBe(true);
    expect(Buffer.from(await z.decryptVerified(sent, KEY)).equals(Buffer.from(body))).toBe(true);
    expect(await z.macFor(sent, KEY)).toBe(sent.signatureHex);
  });

  it('a v1 frame from an older phone opens exactly as before', async () => {
    atTime(1_800_000_500_000);
    const z = new ZeroTrustSecurityEngine();
    const v1 = sealV1(utf8('legacy body'), KEY, 7, 1_800_000_400_000, '00112233445566778899aabb');
    expect(dec((await z.openPayload(v1, KEY))!.plaintext)).toBe('legacy body');
    expect(await z.openPayload(v1, KEY)).toBeNull();
    expect(await z.verifySignatureOnly({ ...v1, signatureHex: v1.signatureHex.replace(/^./, (c) => (c === 'a' ? 'b' : 'a')) }, KEY)).toBe(false);
  });

  it('no Hajj source calls the v2 sealer (receive-only), and ZeroTrustSecurity does not import it', () => {
    const root = path.join(__dirname, '../src');
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name) && !p.endsWith(path.join('mesh', 'OuterSealV2.ts')) && /sealOuterV2/.test(fs.readFileSync(p, 'utf8'))) hits.push(p);
      }
    };
    walk(root);
    expect(hits).toEqual([]);
    const zts = fs.readFileSync(path.join(root, 'engines/ZeroTrustSecurity.ts'), 'utf8');
    expect(zts).toMatch(/openOuterV2/);
    expect(zts).not.toMatch(/OuterSealPolicy|SealOptions|opts\?\.v/);
  });
});

describe('F8 — replay window: a nonce is remembered for as long as its frame is acceptable (was 6 h of 24 h)', () => {
  it('a RoamMesh v2 frame replayed at 1, 7, 12 and 23 h is refused; after 24 h the clock window refuses it', async () => {
    const t0 = RM_B.timestampMs;
    atTime(t0);
    const z = new ZeroTrustSecurityEngine();
    expect(await z.verifySignatureOnly(RM_B, KEY)).toBe(true);
    expect(z.acceptFresh(RM_B)).toBe(true);
    for (const h of [1, 7, 12, 23]) {
      jest.setSystemTime(t0 + h * 3600_000);
      expect(z.acceptFresh(await z.sealPayload(utf8(`other ${h}`), KEY, 9))).toBe(true); // other traffic passes meanwhile
      expect(z.acceptFresh(RM_B)).toBe(false);
      expect(await z.openPayload(RM_B, KEY)).toBeNull();
    }
    jest.setSystemTime(t0 + 25 * 3600_000);
    expect(z.acceptFresh(RM_B)).toBe(false);
  });

  it('the same holds for a v1 frame, and a busy mesh (5,000 other frames) does not evict the nonce', async () => {
    const t0 = 1_800_000_000_000;
    atTime(t0);
    const z = new ZeroTrustSecurityEngine();
    const v1 = sealV1(utf8('once'), KEY, 9, t0, 'ffeeddccbbaa998877665544');
    expect(z.acceptFresh(v1)).toBe(true);
    for (let i = 0; i < 5000; i++) z.acceptFresh({ nonceHex: i.toString(16).padStart(24, '0'), timestampMs: t0 });
    jest.setSystemTime(t0 + 8 * 3600_000);
    expect(z.acceptFresh(v1)).toBe(false);
  });
});

describe('P5 — a shared message link carrying a v2 envelope opens in Hajj', () => {
  it('opens and is rejected when tampered', async () => {
    const keys = deriveOuterKeysV2(KEY);
    const now = 1_800_000_000_000 + 3600_000;
    const env = sealOuterV2(utf8(JSON.stringify({ i: 'm1', n: 'Ayesha', x: 'At gate 79', t: 1_800_000_000_000 })), keys, 77, 1_800_000_000_000, hex(RM_B.nonceHex));
    const pack = (e: OuterEnvelope) =>
      Buffer.from(JSON.stringify([e.nonceHex, e.senderId, e.timestampMs, e.ciphertextBase64, e.signatureHex]), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const groups = [{ groupId: 'g1', groupKeyBase64: KEY }];
    const ok = await openMessageLink(`${MESSAGE_LINK_PREFIX}g=g1&e=${pack(env)}`, groups, now);
    expect(ok.ok && ok.message.text).toBe('At gate 79');
    const raw = Buffer.from(env.ciphertextBase64, 'base64');
    raw[2] = raw[2]! ^ 1;
    const bad = await openMessageLink(`${MESSAGE_LINK_PREFIX}g=g1&e=${pack({ ...env, ciphertextBase64: raw.toString('base64') })}`, groups, now);
    expect(bad).toEqual({ ok: false, reason: 'tampered' });
  });
});
