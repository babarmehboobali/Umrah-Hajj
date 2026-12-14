/**
 * The only file that touches cryptographic primitives. Everything is an established construction from the
 * audited @noble libraries both applications already ship (MIT): Ed25519 (RFC 8032), X25519 (RFC 7748),
 * HKDF-SHA256 (RFC 5869), HMAC-SHA256, SHA-256, XChaCha20-Poly1305. Nothing home-made lives here or elsewhere.
 */
import { ed25519, x25519 } from '@noble/curves/ed25519';
import { sha256 as nobleSha256 } from '@noble/hashes/sha256';
import { hkdf as nobleHkdf } from '@noble/hashes/hkdf';
import { hmac as nobleHmac } from '@noble/hashes/hmac';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { concat, isZero, utf8 } from './bytes';

export class UmeshCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UmeshCryptoError';
  }
}

export type RandomSource = (n: number) => Uint8Array;

let randomSource: RandomSource | null = null;

/** The apps pass expo-crypto's getRandomBytes; tests may pass a seeded generator. Never falls back to Math.random. */
export function setRandomSource(fn: RandomSource | null): void {
  randomSource = fn;
}

export function randomBytes(n: number): Uint8Array {
  if (randomSource) {
    const out = randomSource(n);
    if (!(out instanceof Uint8Array) || out.length !== n) throw new UmeshCryptoError('random source returned a wrong length');
    return out;
  }
  const g = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (!g || typeof g.getRandomValues !== 'function') throw new UmeshCryptoError('no secure random source');
  const out = new Uint8Array(n);
  g.getRandomValues(out);
  return out;
}

export function sha256(...parts: Uint8Array[]): Uint8Array {
  return nobleSha256(parts.length === 1 ? parts[0]! : concat(...parts));
}

/** Incremental SHA-256 for data that does not fit in memory at once (file transfer). */
export interface HashStream {
  update(chunk: Uint8Array): HashStream;
  digest(): Uint8Array;
}
export function sha256Stream(): HashStream {
  const h = nobleSha256.create();
  const s: HashStream = {
    update(chunk: Uint8Array) {
      h.update(chunk);
      return s;
    },
    digest() {
      return h.digest();
    },
  };
  return s;
}

export function hmacSha256(key: Uint8Array, ...parts: Uint8Array[]): Uint8Array {
  return nobleHmac(nobleSha256, key, parts.length === 1 ? parts[0]! : concat(...parts));
}

export function hkdf(ikm: Uint8Array, salt: Uint8Array | string, info: Uint8Array | string, length: number): Uint8Array {
  return nobleHkdf(nobleSha256, ikm, typeof salt === 'string' ? utf8(salt) : salt, typeof info === 'string' ? utf8(info) : info, length);
}

// ------------------------------------------------------------------ signatures
export const SIGN_PK_BYTES = 32;
export const SIGNATURE_BYTES = 64;

export function signPublicKey(seed: Uint8Array): Uint8Array {
  return ed25519.getPublicKey(seed);
}

export function sign(seed: Uint8Array, message: Uint8Array): Uint8Array {
  return ed25519.sign(message, seed);
}

/** Strict RFC 8032 verification (no ZIP-215 leniency), so the result matches WebCrypto on the hub. */
export function verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  if (publicKey.length !== SIGN_PK_BYTES || signature.length !== SIGNATURE_BYTES) return false;
  try {
    return ed25519.verify(signature, message, publicKey, { zip215: false });
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ key agreement
export const DH_BYTES = 32;

export function dhPublicKey(priv: Uint8Array): Uint8Array {
  return x25519.getPublicKey(priv);
}

/** X25519. Throws on low-order points (all-zero output), as RFC 7748 §6.1 recommends. */
export function dh(priv: Uint8Array, peerPublic: Uint8Array): Uint8Array {
  if (priv.length !== DH_BYTES || peerPublic.length !== DH_BYTES) throw new UmeshCryptoError('bad key length');
  let out: Uint8Array;
  try {
    out = x25519.getSharedSecret(priv, peerPublic);
  } catch {
    throw new UmeshCryptoError('invalid public key');
  }
  if (isZero(out)) throw new UmeshCryptoError('invalid public key');
  return out;
}

// ------------------------------------------------------------------ AEAD
export const AEAD_KEY_BYTES = 32;
export const AEAD_NONCE_BYTES = 24;
export const AEAD_TAG_BYTES = 16;

export function aeadSeal(key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Uint8Array {
  if (key.length !== AEAD_KEY_BYTES || nonce.length !== AEAD_NONCE_BYTES) throw new UmeshCryptoError('bad AEAD parameters');
  return xchacha20poly1305(key, nonce, aad).encrypt(plaintext);
}

/** Returns null when the tag does not verify (never throws on bad ciphertext). */
export function aeadOpen(key: Uint8Array, nonce: Uint8Array, ciphertext: Uint8Array, aad: Uint8Array): Uint8Array | null {
  if (key.length !== AEAD_KEY_BYTES || nonce.length !== AEAD_NONCE_BYTES || ciphertext.length < AEAD_TAG_BYTES) return null;
  try {
    return xchacha20poly1305(key, nonce, aad).decrypt(ciphertext);
  } catch {
    return null;
  }
}

/** 24-byte nonce from a 64-bit counter (link and session ciphers: one key per direction, strictly increasing counter). */
export function counterNonce(counter: number): Uint8Array {
  if (!Number.isSafeInteger(counter) || counter < 0) throw new UmeshCryptoError('bad counter');
  const n = new Uint8Array(AEAD_NONCE_BYTES);
  let v = counter;
  for (let i = AEAD_NONCE_BYTES - 1; i >= AEAD_NONCE_BYTES - 8; i--) {
    n[i] = v % 256;
    v = Math.floor(v / 256);
  }
  return n;
}
