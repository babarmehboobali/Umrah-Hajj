/**
 * 1.3.0 / 11.8.0: Hermes-safe byte helpers (Uint8Array only, no Node Buffer). Based on the Gemini batch-2 draft,
 * hardened: strict base64 decoding (rejects bad characters/length instead of silently producing garbage).
 */
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';

export { bytesToHex, concatBytes, hexToBytes, utf8ToBytes };

const dec = new TextDecoder();
export function bytesToUtf8(b: Uint8Array): string {
  return dec.decode(b);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Uint8Array(128).fill(255);
for (let i = 0; i < B64.length; i++) B64_LOOKUP[B64.charCodeAt(i)] = i;

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '=';
    out += i + 2 < bytes.length ? B64[n & 63]! : '=';
  }
  return out;
}

/** Strict standard base64 (with padding). Throws on malformed input. */
export function fromBase64(str: string): Uint8Array {
  if (typeof str !== 'string' || str.length % 4 !== 0) throw new Error('bad base64');
  const pad = str.endsWith('==') ? 2 : str.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((str.length / 4) * 3 - pad);
  let p = 0;
  for (let i = 0; i < str.length; i += 4) {
    const last = i + 4 === str.length;
    const v = [0, 1, 2, 3].map((k) => {
      const ch = str.charCodeAt(i + k);
      if (last && str[i + k] === '=' && k >= 2) return 0;
      const x = ch < 128 ? B64_LOOKUP[ch]! : 255;
      if (x === 255) throw new Error('bad base64');
      return x;
    });
    const n = (v[0]! << 18) | (v[1]! << 12) | (v[2]! << 6) | v[3]!;
    out[p++] = (n >> 16) & 255;
    if (p < out.length) out[p++] = (n >> 8) & 255;
    if (p < out.length) out[p++] = n & 255;
  }
  return out;
}

/** Constant-time equality for equal-length secrets. */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export function zeroBytes(...arrays: Array<Uint8Array | undefined>): void {
  for (const a of arrays) a?.fill(0);
}
