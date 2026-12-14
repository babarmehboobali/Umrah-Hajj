import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { sha256 } from '@noble/hashes/sha256';
import { hmac } from '@noble/hashes/hmac';
import {
  deriveDmKey,
  dmOpen,
  dmSeal,
  isDmSealed,
  publicKeyFromPrivate,
  type DmSealed,
} from '../src/mesh/DirectCrypto';

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function legacyV1Seal(plaintext: string, key: Uint8Array, nonce: Uint8Array, includeV1 = false): DmSealed {
  const enc = new TextEncoder();
  const p = enc.encode(plaintext);
  const ks = new Uint8Array(p.length);
  for (let block = 0, o = 0; o < p.length; block++) {
    const ctr = new Uint8Array([(block >>> 24) & 0xff, (block >>> 16) & 0xff, (block >>> 8) & 0xff, block & 0xff]);
    const buf = new Uint8Array(key.length + nonce.length + 4);
    buf.set(key, 0);
    buf.set(nonce, key.length);
    buf.set(ctr, key.length + nonce.length);
    const digest = sha256(buf);
    const take = Math.min(digest.length, p.length - o);
    ks.set(digest.subarray(0, take), o);
    o += take;
  }
  const c = new Uint8Array(p.length);
  for (let i = 0; i < p.length; i++) c[i] = p[i]! ^ ks[i]!;
  const macInput = new Uint8Array(nonce.length + c.length);
  macInput.set(nonce, 0);
  macInput.set(c, nonce.length);
  const m = hmac(sha256, key, macInput).subarray(0, 16);
  const out: DmSealed = {
    n: Buffer.from(nonce).toString('base64'),
    c: Buffer.from(c).toString('base64'),
    m: Buffer.from(m).toString('base64'),
  };
  if (includeV1) out.v = 1;
  return out;
}

describe('DirectCrypto ChaCha20-Poly1305 AEAD + v11.1 backward compatibility', () => {
  it('matches the RFC 8439 Section 2.8.2 ChaCha20-Poly1305 test vector', () => {
    const key = hexToBytes('808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f');
    const nonce = hexToBytes('070000004041424344454647');
    const aad = hexToBytes('50515253c0c1c2c3c4c5c6c7');
    const pt = new TextEncoder().encode("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
    const expectedCt =
      'd31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d6' +
      '3dbea45e8ca9671282fafb69da92728b1a71de0a9e060b2905d6a5b67ecd3b36' +
      '92ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc' +
      '3ff4def08e4b7a9de576d26586cec64b6116';
    const expectedTag = '1ae10b594f09e26a7e902ecbd0600691';

    const out = chacha20poly1305(key, nonce, aad).encrypt(pt);
    expect(bytesToHex(out.subarray(0, out.length - 16))).toBe(expectedCt);
    expect(bytesToHex(out.subarray(out.length - 16))).toBe(expectedTag);
    expect(chacha20poly1305(key, nonce, aad).decrypt(out)).toEqual(pt);
  });

  it('seals v2 AEAD DMs between X25519 peers and rejects tampering/downgrade', () => {
    const privA = new Uint8Array(32).fill(11);
    const privB = new Uint8Array(32).fill(22);
    const privC = new Uint8Array(32).fill(33);
    const pubA = publicKeyFromPrivate(privA);
    const pubB = publicKeyFromPrivate(privB);

    const kAB = deriveDmKey(privA, pubB, 10, 20);
    const kBA = deriveDmKey(privB, pubA, 20, 10);
    const kCA = deriveDmKey(privC, pubA, 30, 10);

    const sealed = dmSeal('Meet at Gate 79 after Maghrib 🕋', kAB, new Uint8Array(12).fill(5));
    expect(sealed.v).toBe(2);
    expect(isDmSealed(sealed)).toBe(true);
    expect(dmOpen(sealed, kBA)).toBe('Meet at Gate 79 after Maghrib 🕋');
    expect(dmOpen(sealed, kCA)).toBeNull();

    // Tampered ciphertext, tag, nonce, or downgrade v:2 -> v:1 must fail
    const badC = Buffer.from(sealed.c, 'base64');
    badC[0] = (badC[0]! ^ 0xff) & 0xff;
    expect(dmOpen({ ...sealed, c: badC.toString('base64') }, kBA)).toBeNull();

    const badM = Buffer.from(sealed.m, 'base64');
    badM[0] = (badM[0]! ^ 0xff) & 0xff;
    expect(dmOpen({ ...sealed, m: badM.toString('base64') }, kBA)).toBeNull();

    expect(dmOpen({ ...sealed, v: 1 }, kBA)).toBeNull();
    // Stripped version byte still opens as v2
    const { v: _omit, ...noVersion } = sealed;
    expect(dmOpen(noVersion, kBA)).toBe('Meet at Gate 79 after Maghrib 🕋');
  });

  it('stays backward-compatible with legacy v11.1 DirectCrypto envelopes', () => {
    const key = new Uint8Array(32).fill(9);
    const nonce = new Uint8Array(12).fill(4);
    const legacyNoV = legacyV1Seal('Legacy v11.1 phone message', key, nonce, false);
    const legacyV1 = legacyV1Seal('Legacy explicit v1 message', key, nonce, true);

    expect(isDmSealed(legacyNoV)).toBe(true);
    expect(isDmSealed(legacyV1)).toBe(true);
    expect(dmOpen(legacyNoV, key)).toBe('Legacy v11.1 phone message');
    expect(dmOpen(legacyV1, key)).toBe('Legacy explicit v1 message');

    // Tampering legacy MAC must fail
    const badM = Buffer.from(legacyNoV.m, 'base64');
    badM[0] = (badM[0]! ^ 1) & 0xff;
    expect(dmOpen({ ...legacyNoV, m: badM.toString('base64') }, key)).toBeNull();
  });
});
