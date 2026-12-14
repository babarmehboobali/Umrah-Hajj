/**
 * OUTER SEAL v2 — RECEIVER (port of RoamMesh 5.1 `src/mesh/OuterSealV2.ts`, commit 4f0af65, byte-for-byte the same format).
 *
 * Hajj & Umrah keeps SENDING v1 (the homemade SHA-256 keystream + SHA-256 tag every deployed phone reads). This module
 * only lets Hajj OPEN a v2 envelope from a RoamMesh 5.1+ phone in a shared group, which is the prerequisite for any
 * future v2 send (GAP_ANALYSIS P5). There is deliberately no send switch here and none in ZeroTrustSecurity: the engine
 * never calls `sealOuterV2`; it is exported only so the cross-app known-answer tests can rebuild a RoamMesh frame.
 *
 * v2 uses only established pieces from libraries already in the app:
 *   - XChaCha20-Poly1305 (draft-irtf-cfrg-xchacha, `@noble/ciphers`), 24-byte random nonces;
 *   - HKDF-SHA256 (RFC 5869) key separation: the shared key string is never used directly;
 *   - an explicit key commitment (HMAC-SHA256), because ChaCha20-Poly1305 does not commit to its key.
 *
 * The envelope keeps the v1 SHAPE, so frame ids, relay rules, duplicate handling and message links are unchanged and a
 * phone that only relays carries a v2 frame exactly like a v1 one:
 *
 *   nonceHex          48 hex chars = 24 random bytes   (v1: 24 hex chars). This length is the version discriminator.
 *   senderId          authenticated (associated data)
 *   timestampMs       authenticated (associated data)
 *   ciphertextBase64  ciphertext || 16-byte Poly1305 tag
 *   signatureHex      32 hex chars = 16-byte key commitment (v1: 64 hex chars)
 *
 *   salt      = "roammesh-outer-seal-v2"           (part of the shared wire format: never rename)
 *   encKey    = HKDF-SHA256(ikm = UTF-8(key string), salt, info = "enc",    32)
 *   commitKey = HKDF-SHA256(ikm = UTF-8(key string), salt, info = "commit", 32)
 *   aad       = UTF-8("rm-outer-v2|" + senderId + "|" + timestampMs)
 *   commit    = HMAC-SHA256(commitKey, nonce || aad)[0..16]
 *   ct        = XChaCha20-Poly1305(encKey, nonce, aad).encrypt(plaintext)
 *
 * Replay protection and the clock window are version-independent (nonce cache in ZeroTrustSecurity).
 * PURE: no I/O, randomness is passed in.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { hkdf } from '@noble/hashes/hkdf';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { fromBase64, toBase64 } from '@/crypto/bytes';

export const OUTER_V2_NONCE_BYTES = 24;
export const OUTER_V2_COMMIT_BYTES = 16;
/** Largest plaintext one envelope may carry (a sealed mesh body is far smaller; this only bounds allocation). */
export const OUTER_V2_MAX_PLAINTEXT = 256 * 1024;

export interface OuterEnvelope {
  nonceHex: string;
  senderId: number;
  timestampMs: number;
  ciphertextBase64: string;
  signatureHex: string;
}
export interface OuterKeysV2 {
  enc: Uint8Array;
  commit: Uint8Array;
}

const enc = new TextEncoder();
const SALT = enc.encode('roammesh-outer-seal-v2');
const HEX_RE = /^[0-9a-f]+$/;
const CANONICAL_B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function toHex(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += b[i]!.toString(16).padStart(2, '0');
  return s;
}
function fromHex(s: string): Uint8Array {
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** Both keys of one shared key string. Callers cache this (two HKDF runs). */
export function deriveOuterKeysV2(keyString: string): OuterKeysV2 {
  if (typeof keyString !== 'string' || keyString.length < 16) throw new Error('outer key too short');
  const ikm = enc.encode(keyString);
  return { enc: hkdf(sha256, ikm, SALT, enc.encode('enc'), 32), commit: hkdf(sha256, ikm, SALT, enc.encode('commit'), 32) };
}

function aadFor(senderId: number, timestampMs: number): Uint8Array {
  return enc.encode(`rm-outer-v2|${senderId}|${timestampMs}`);
}
function commitment(keys: OuterKeysV2, nonce: Uint8Array, aad: Uint8Array): Uint8Array {
  const msg = new Uint8Array(nonce.length + aad.length);
  msg.set(nonce, 0);
  msg.set(aad, nonce.length);
  return hmac(sha256, keys.commit, msg).subarray(0, OUTER_V2_COMMIT_BYTES);
}
function validHeader(senderId: unknown, timestampMs: unknown): boolean {
  return typeof senderId === 'number' && Number.isSafeInteger(senderId) && senderId >= 0 && typeof timestampMs === 'number' && Number.isSafeInteger(timestampMs) && timestampMs >= 0;
}

/** True when the envelope claims to be v2 (shape only; says nothing about authenticity). */
export function isOuterV2(env: unknown): boolean {
  const e = env as OuterEnvelope | null | undefined;
  return Boolean(
    e && typeof e.nonceHex === 'string' && e.nonceHex.length === OUTER_V2_NONCE_BYTES * 2 && HEX_RE.test(e.nonceHex) &&
    typeof e.signatureHex === 'string' && e.signatureHex.length === OUTER_V2_COMMIT_BYTES * 2 && HEX_RE.test(e.signatureHex),
  );
}

/**
 * TEST VECTORS ONLY in Hajj: rebuilds a RoamMesh v2 envelope for the cross-app known-answer tests. No Hajj code path
 * calls this (asserted by __tests__/outerSealV2Receiver.test.ts); Hajj sends v1 only.
 */
export function sealOuterV2(plaintext: Uint8Array, keys: OuterKeysV2, senderId: number, timestampMs: number, nonce: Uint8Array): OuterEnvelope {
  if (nonce.length !== OUTER_V2_NONCE_BYTES) throw new Error('nonce must be 24 bytes');
  if (!validHeader(senderId, timestampMs)) throw new Error('bad header');
  if (plaintext.length > OUTER_V2_MAX_PLAINTEXT) throw new Error('too long');
  const aad = aadFor(senderId, timestampMs);
  const ct = xchacha20poly1305(keys.enc, nonce, aad).encrypt(plaintext);
  return { nonceHex: toHex(nonce), senderId, timestampMs, ciphertextBase64: toBase64(ct), signatureHex: toHex(commitment(keys, nonce, aad)) };
}

/** The key commitment this envelope must carry (hex). Cheap: no decryption. Not, by itself, proof of authenticity. */
export function outerCommitmentV2(env: Pick<OuterEnvelope, 'nonceHex' | 'senderId' | 'timestampMs'>, keys: OuterKeysV2): string | null {
  if (typeof env.nonceHex !== 'string' || env.nonceHex.length !== OUTER_V2_NONCE_BYTES * 2 || !HEX_RE.test(env.nonceHex) || !validHeader(env.senderId, env.timestampMs)) return null;
  return toHex(commitment(keys, fromHex(env.nonceHex), aadFor(env.senderId, env.timestampMs)));
}

/** Plaintext, or null when anything does not verify (wrong key, any changed field, truncated, not v2). Never throws. */
export function openOuterV2(input: unknown, keys: OuterKeysV2): Uint8Array | null {
  try {
    if (!isOuterV2(input)) return null;
    const env = input as OuterEnvelope;
    if (!validHeader(env.senderId, env.timestampMs)) return null;
    if (typeof env.ciphertextBase64 !== 'string' || !CANONICAL_B64.test(env.ciphertextBase64)) return null;
    // 16-byte tag at least; bound the allocation before decoding.
    if (env.ciphertextBase64.length < 24 || env.ciphertextBase64.length > Math.ceil(((OUTER_V2_MAX_PLAINTEXT + 16) * 4) / 3) + 4) return null;
    const nonce = fromHex(env.nonceHex);
    const aad = aadFor(env.senderId, env.timestampMs);
    if (!constantTimeEqual(fromHex(env.signatureHex), commitment(keys, nonce, aad))) return null;
    return xchacha20poly1305(keys.enc, nonce, aad).decrypt(fromBase64(env.ciphertextBase64));
  } catch {
    return null;
  }
}
