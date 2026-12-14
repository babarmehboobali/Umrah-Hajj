/**
 * v11.2 end-to-end encryption for private (1:1) messages — PURE (no React Native imports).
 *
 * Every phone has its own X25519 key pair (private key in the secure store). Public keys travel in the
 * signed "hello" presence frame. Two members derive the same 32-byte key:
 *   key = SHA-256("umrah-dm-v1" | X25519(myPriv, theirPub) | min(idA,idB) | max(idA,idB))
 *
 * v11.2 seals with audited RFC 8439 ChaCha20-Poly1305 AEAD (`@noble/ciphers/chacha`) bound to AAD
 * `"umrah-dm-aead-v2"` and marks `{ v: 2, n, c, m }` (where `m` is the 16-byte Poly1305 tag).
 *
 * Backward compatibility: `dmOpen` keeps a legacy v10.2/v11.1 fallback (SHA-256 counter keystream +
 * truncated 16-byte HMAC-SHA-256) ONLY when `v !== 2`, so older phones on the mesh can still talk
 * with v11.2 phones during rollout, while v11.2 envelopes (`v: 2`) strictly require Poly1305 AEAD.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { x25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { hmac } from '@noble/hashes/hmac';

export interface DmSealed {
  /** Envelope version: 2 = ChaCha20-Poly1305 AEAD; 1/omitted = legacy v11.1 SHA-256 CTR + HMAC. */
  v?: 1 | 2;
  /** nonce, base64 (12 bytes) */
  n: string;
  /** ciphertext, base64 */
  c: string;
  /** Poly1305 tag (v2) or truncated HMAC-SHA-256 (v1), base64 (16 bytes) */
  m: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const DM_AAD_V2 = enc.encode('umrah-dm-aead-v2');
const TAG_LEN = 16;

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return typeof btoa === 'function' ? btoa(s) : Buffer.from(bytes).toString('base64');
}

function unb64(str: string): Uint8Array {
  if (typeof atob === 'function') {
    const s = atob(str);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(str, 'base64'));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function u16(n: number): Uint8Array {
  return new Uint8Array([(n >> 8) & 0xff, n & 0xff]);
}

export function publicKeyFromPrivate(privateKey: Uint8Array): string {
  return b64(x25519.getPublicKey(privateKey));
}

export function isPublicKey(pk: unknown): pk is string {
  if (typeof pk !== 'string' || pk.length < 40 || pk.length > 48) return false;
  try {
    return unb64(pk).length === 32;
  } catch {
    return false;
  }
}

export function deriveDmKey(myPrivate: Uint8Array, theirPublicB64: string, myId: number, theirId: number): Uint8Array {
  const shared = x25519.getSharedSecret(myPrivate, unb64(theirPublicB64));
  const lo = Math.min(myId, theirId);
  const hi = Math.max(myId, theirId);
  return sha256(concat(enc.encode('umrah-dm-v1'), shared, u16(lo), u16(hi)));
}

function legacyKeystream(key: Uint8Array, nonce: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let block = 0, o = 0; o < length; block++) {
    const ks = sha256(concat(key, nonce, new Uint8Array([(block >>> 24) & 0xff, (block >>> 16) & 0xff, (block >>> 8) & 0xff, block & 0xff])));
    const take = Math.min(ks.length, length - o);
    out.set(ks.subarray(0, take), o);
    o += take;
  }
  return out;
}

/** Legacy v10.2/v11.1 decrypt helper (kept strictly for backward compatibility with older app versions). */
function openLegacyV1(nonce: Uint8Array, c: Uint8Array, tag: Uint8Array, key: Uint8Array): string | null {
  if (key.length !== 32 || nonce.length !== 12 || tag.length !== TAG_LEN) return null;
  const want = hmac(sha256, key, concat(nonce, c)).subarray(0, TAG_LEN);
  let diff = 0;
  for (let i = 0; i < TAG_LEN; i++) diff |= want[i]! ^ tag[i]!;
  if (diff !== 0) return null;
  const ks = legacyKeystream(key, nonce, c.length);
  const p = new Uint8Array(c.length);
  for (let i = 0; i < c.length; i++) p[i] = c[i]! ^ ks[i]!;
  return dec.decode(p);
}

/**
 * Seals a private DM with RFC 8439 ChaCha20-Poly1305 AEAD (`v: 2`).
 */
export function dmSeal(plaintext: string, key: Uint8Array, nonce: Uint8Array): DmSealed {
  if (key.length !== 32) throw new Error('key must be 32 bytes');
  if (nonce.length !== 12) throw new Error('nonce must be 12 bytes');
  const p = enc.encode(plaintext);
  const sealedWithTag = chacha20poly1305(key, nonce, DM_AAD_V2).encrypt(p);
  const c = sealedWithTag.subarray(0, sealedWithTag.length - TAG_LEN);
  const m = sealedWithTag.subarray(sealedWithTag.length - TAG_LEN);
  return { v: 2, n: b64(nonce), c: b64(c), m: b64(m) };
}

/**
 * Returns the plaintext, or null if authentication fails (wrong key, tampered, or not for us).
 * Accepts `v: 2` (ChaCha20-Poly1305 AEAD) and legacy v1 (`v === 1` or omitted) payloads.
 */
export function dmOpen(sealed: DmSealed, key: Uint8Array): string | null {
  try {
    if (key.length !== 32) return null;
    const nonce = unb64(sealed.n);
    const c = unb64(sealed.c);
    const m = unb64(sealed.m);
    if (nonce.length !== 12 || m.length !== TAG_LEN) return null;

    if (sealed.v === 2) {
      const pt = chacha20poly1305(key, nonce, DM_AAD_V2).decrypt(concat(c, m));
      return dec.decode(pt);
    }

    if (sealed.v === 1) {
      return openLegacyV1(nonce, c, m, key);
    }

    // Version omitted: try AEAD v2 first (in case an intermediary stripped `v`), then legacy v1.
    try {
      const pt = chacha20poly1305(key, nonce, DM_AAD_V2).decrypt(concat(c, m));
      return dec.decode(pt);
    } catch {
      return openLegacyV1(nonce, c, m, key);
    }
  } catch {
    return null;
  }
}

export function isDmSealed(x: unknown): x is DmSealed {
  const s = x as DmSealed;
  if (!s || typeof s.n !== 'string' || typeof s.c !== 'string' || typeof s.m !== 'string') return false;
  return s.v === undefined || s.v === 1 || s.v === 2;
}
