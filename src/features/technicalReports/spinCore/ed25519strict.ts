/**
 * SPIN-Ed25519-strict (API_CONTRACT.md §2.1a, D-21): the one verification predicate used on phones and on the server.
 *
 * 1. Signature is 64 bytes and S (bytes 32–63, little-endian) < L.
 * 2. A and R are canonical encodings: y < p, and not (x = 0 with the sign bit set).
 * 3. A and R are not of small order: the 8 small-order points, by their canonical encodings (their non-canonical
 *    encodings are already refused by 2; together this is the libsodium list).
 * 4. Cofactorless equation encode([S]B − [k]A) == R, delegated to the injected adapter.
 *
 * Checks 1–3 run here on the bytes only, with no field arithmetic, so no host adapter (OpenSSL, @noble with its ZIP-215
 * default) can weaken them and they cost well under a microsecond (the earlier BigInt decompression cost about 1 ms per
 * call, before any authorization). x = 0 only occurs at y = 1 and y = p − 1, so check 2's sign rule is two fixed
 * encodings. Whether A and R are points at all is left to step 4: an A that does not decode cannot verify, and an R
 * that does not decode can never equal the encoding step 4 computes, so the valid/invalid result is unchanged
 * (test/strict.test.mjs compares this with the decompression version over a large generated set).
 */

import type { Ed25519Verifier } from './crypto';

function hex32(h: string): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return out;
}

/** L = 2^252 + 27742317777372353535851937790883648493, little-endian. */
const L_LE = hex32('edd3f55c1a631258d69cf7a2def9de1400000000000000000000000000000010');

/** Canonical encodings of the 8 points of order 1, 2, 4 and 8. */
const SMALL_ORDER = [
  '0100000000000000000000000000000000000000000000000000000000000000', // identity (order 1)
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', // (0, −1), order 2
  '0000000000000000000000000000000000000000000000000000000000000000', // (±√−1, 0), order 4
  '0000000000000000000000000000000000000000000000000000000000000080',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05', // order 8
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa',
].map(hex32);

/** x = 0 with the sign bit set: y = 1 and y = p − 1 (both small order; refused by check 2). */
const X_ZERO_SIGNED = [
  '0100000000000000000000000000000000000000000000000000000000000080',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
].map(hex32);

function equal32(a: Uint8Array, b: Uint8Array): boolean {
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** y (the low 255 bits) >= p = 2^255 − 19: bytes ed..ff ff…ff 7f/ff. */
function yNotCanonical(b: Uint8Array): boolean {
  if ((b[31]! & 0x7f) !== 0x7f) return false;
  for (let i = 30; i > 0; i--) if (b[i] !== 0xff) return false;
  return b[0]! >= 0xed;
}

/** Little-endian 32-byte S < L. */
function lessThanL(s: Uint8Array): boolean {
  for (let i = 31; i >= 0; i--) {
    if (s[i]! !== L_LE[i]!) return s[i]! < L_LE[i]!;
  }
  return false;
}

/**
 * 'not_on_curve' is no longer produced: on-curve is decided by step 4 (see the header). It stays in the union so code
 * that switches on these values keeps compiling.
 */
export type PointClass = 'ok' | 'non_canonical' | 'not_on_curve' | 'small_order';

/** Classifies a 32-byte point encoding for checks 2 and 3, from the bytes alone. */
export function classifyPoint(bytes: Uint8Array): PointClass {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) return 'non_canonical';
  if (yNotCanonical(bytes)) return 'non_canonical';
  for (const e of X_ZERO_SIGNED) if (equal32(bytes, e)) return 'non_canonical';
  for (const e of SMALL_ORDER) if (equal32(bytes, e)) return 'small_order';
  return 'ok';
}

/** 'a_not_on_curve' and 'r_not_on_curve' are no longer produced (step 4 refuses such inputs as 'equation'). */
export type StrictFailure =
  | 'bad_length'
  | 's_not_canonical'
  | 'a_non_canonical'
  | 'a_not_on_curve'
  | 'a_small_order'
  | 'r_non_canonical'
  | 'r_not_on_curve'
  | 'r_small_order'
  | 'equation';

export type StrictResult = { ok: true } | { ok: false; reason: StrictFailure };

/** Checks 1–3 of SPIN-Ed25519-strict; null when they pass. */
export function strictPrecheck(signature: Uint8Array, publicKey: Uint8Array): StrictFailure | null {
  if (!(signature instanceof Uint8Array) || signature.length !== 64) return 'bad_length';
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32) return 'bad_length';
  if (!lessThanL(signature.subarray(32))) return 's_not_canonical';
  const a = classifyPoint(publicKey);
  if (a === 'non_canonical') return 'a_non_canonical';
  if (a === 'small_order') return 'a_small_order';
  const r = classifyPoint(signature.subarray(0, 32));
  if (r === 'non_canonical') return 'r_non_canonical';
  if (r === 'small_order') return 'r_small_order';
  return null;
}

/** The full SPIN-Ed25519-strict predicate. */
export function verifyEd25519Strict(c: Ed25519Verifier, signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): StrictResult {
  const pre = strictPrecheck(signature, publicKey);
  if (pre !== null) return { ok: false, reason: pre };
  let ok = false;
  try {
    ok = c.ed25519VerifyCofactorless(signature, message, publicKey) === true;
  } catch {
    ok = false;
  }
  return ok ? { ok: true } : { ok: false, reason: 'equation' };
}
