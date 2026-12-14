/**
 * SPIN canonical encodings and common schema helpers (documentation/identity/API_CONTRACT.md §1, §1.1; R-27).
 *
 * Every decoder here decodes, re-encodes and compares with its input, so two different strings never denote the same
 * value: unused trailing bits must be zero, case is fixed and padding is exactly as specified.
 *
 * Plain TypeScript with erasable syntax only; no dependencies.
 */

export class EncodingError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'EncodingError';
    this.code = code;
  }
}

const te = new TextEncoder();

export function utf8(s: string): Uint8Array {
  return te.encode(s);
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

// ---------------------------------------------------------------------------------------------------------------- hex

export function toHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i]!.toString(16).padStart(2, '0');
  return s;
}

/** Lowercase hex only; `expectedBytes` (optional) fixes the decoded length. */
export function fromHex(s: string, expectedBytes?: number): Uint8Array {
  if (typeof s !== 'string' || s.length % 2 !== 0 || !/^[0-9a-f]*$/.test(s)) {
    throw new EncodingError('INVALID_HEX', 'expected lowercase hex of even length');
  }
  if (expectedBytes !== undefined && s.length !== expectedBytes * 2) {
    throw new EncodingError('INVALID_HEX', `expected ${expectedBytes} bytes of hex`);
  }
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

// ------------------------------------------------------------------------------------- base32 (RFC 4648, lowercase)

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** RFC 4648 base32, lowercase, without padding (ARCHITECTURE §2: account_id). */
export function toBase32(bytes: Uint8Array): string {
  let out = '';
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < bytes.length; i++) {
    acc = (acc << 8) | bytes[i]!;
    bits += 8;
    while (bits >= 5) {
      out += B32[(acc >>> (bits - 5)) & 31]!;
      bits -= 5;
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(acc << (5 - bits)) & 31]!;
  return out;
}

export function fromBase32(s: string, expectedBytes?: number): Uint8Array {
  if (typeof s !== 'string' || !/^[a-z2-7]*$/.test(s)) throw new EncodingError('INVALID_BASE32', 'expected lowercase base32');
  const nBytes = Math.floor((s.length * 5) / 8);
  if (Math.ceil((nBytes * 8) / 5) !== s.length) throw new EncodingError('INVALID_BASE32', 'impossible base32 length');
  if (expectedBytes !== undefined && nBytes !== expectedBytes) throw new EncodingError('INVALID_BASE32', `expected ${expectedBytes} bytes`);
  const out = new Uint8Array(nBytes);
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < s.length; i++) {
    acc = ((acc << 5) | B32.indexOf(s[i]!)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out[o++] = (acc >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  if ((acc & ((1 << bits) - 1)) !== 0 || toBase32(out) !== s) {
    throw new EncodingError('NON_CANONICAL', 'base32 has non-zero trailing bits');
  }
  return out;
}

// ------------------------------------------------------------------------------------------------- base64, base64url

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encode64(bytes: Uint8Array, alphabet: string, pad: boolean): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += alphabet[(n >> 18) & 63]! + alphabet[(n >> 12) & 63]! + alphabet[(n >> 6) & 63]! + alphabet[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += alphabet[(n >> 18) & 63]! + alphabet[(n >> 12) & 63]! + (pad ? '==' : '');
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += alphabet[(n >> 18) & 63]! + alphabet[(n >> 12) & 63]! + alphabet[(n >> 6) & 63]! + (pad ? '=' : '');
  }
  return out;
}

function decode64(s: string, alphabet: string, pad: boolean, expectedBytes: number | undefined): Uint8Array {
  if (typeof s !== 'string') throw new EncodingError('INVALID_BASE64', 'expected a string');
  let body = s;
  if (pad) {
    if (s.length % 4 !== 0) throw new EncodingError('INVALID_BASE64', 'padded base64 length must be a multiple of 4');
    body = s.replace(/={1,2}$/, '');
  }
  if (body.length % 4 === 1) throw new EncodingError('INVALID_BASE64', 'impossible base64 length');
  const nBytes = Math.floor((body.length * 6) / 8);
  if (expectedBytes !== undefined && nBytes !== expectedBytes) throw new EncodingError('INVALID_BASE64', `expected ${expectedBytes} bytes`);
  const out = new Uint8Array(nBytes);
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < body.length; i++) {
    const v = alphabet.indexOf(body[i]!);
    if (v < 0) throw new EncodingError('INVALID_BASE64', 'character outside the alphabet');
    acc = ((acc << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      out[o++] = (acc >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  if (encode64(out, alphabet, pad) !== s) throw new EncodingError('NON_CANONICAL', 'base64 is not canonical');
  return out;
}

/** Standard base64 with padding (the X25519 messaging key in the card, §1). */
export function toBase64(bytes: Uint8Array): string {
  return encode64(bytes, B64, true);
}
export function fromBase64(s: string, expectedBytes?: number): Uint8Array {
  return decode64(s, B64, true, expectedBytes);
}
/** base64url without padding (opaque blobs, §1). */
export function toBase64Url(bytes: Uint8Array): string {
  return encode64(bytes, B64URL, false);
}
export function fromBase64Url(s: string, expectedBytes?: number): Uint8Array {
  return decode64(s, B64URL, false, expectedBytes);
}

// ------------------------------------------------------------------------------------------------- §1.1 $defs

/** The string patterns of API §1.1, verbatim. */
export const PATTERNS = {
  AccountId: '^[a-z2-7]{51}[aq]$',
  DeviceId: '^[0-9a-f]{32}$',
  OperationId: '^[0-9a-f]{32}$',
  Id128: '^[0-9a-f]{32}$',
  Ed25519Pk: '^[0-9a-f]{64}$',
  X25519Hex: '^[0-9a-f]{64}$',
  X25519B64: '^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$',
  Sig: '^[0-9a-f]{128}$',
  Nonce: '^[0-9a-f]{64}$',
  Username: '^[a-z](?:[a-z0-9]|[._](?![._]))*[a-z0-9]$',
  Country: '^[A-Z]{2}$',
  AvatarRef: '^av1:[0-9a-f]{64}$',
  AppPackage: '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*){1,5}$',
  AppVersion: '^[0-9A-Za-z.+-]{1,32}$',
  Cursor: '^[A-Za-z0-9_-]{1,256}$',
  B64Url: '^[A-Za-z0-9_-]+$',
  SrvKid: '^[0-9a-f]{16}$',
  ErrorCode: '^[A-Z_]{3,40}$',
  PolicyVersion: '^[0-9]{4}-[0-9]{2}-[0-9]{2}(\\.[0-9]{1,3})?$',
} as const;

export type PatternName = keyof typeof PATTERNS;

const COMPILED: Record<string, RegExp> = {};
for (const k of Object.keys(PATTERNS)) COMPILED[k] = new RegExp(PATTERNS[k as PatternName]);

/** String length limits that go with some patterns (§1.1 minLength/maxLength). */
const LENGTHS: Partial<Record<PatternName, [number, number]>> = {
  Username: [5, 32],
  AppPackage: [1, 100],
};

export function matches(name: PatternName, value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const len = LENGTHS[name];
  if (len !== undefined) {
    const cp = codePointLength(value);
    if (cp < len[0] || cp > len[1]) return false;
  }
  return COMPILED[name]!.test(value);
}

export const TS_MIN = 1600000000000;
export const TS_MAX = 4102444800000;
export const VERSION_MAX = 2147483647;

export function isTs(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= TS_MIN && v <= TS_MAX;
}
export function isVersion(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= VERSION_MAX;
}

export const PERMS = ['directory', 'profile', 'devices.manage', 'account.delete'] as const;
export const PLATFORMS = ['android', 'ios'] as const;
export const CONSENT_TYPES = [
  'account_sync', 'username_discoverable', 'name_discoverable', 'country_visible', 'avatar_visible', 'bio_visible',
  'public_profile', 'gateway_identity_carry', 'privacy_policy',
] as const;

export function codePointLength(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

/** True when every code unit pair forms a Unicode scalar value (no lone surrogates). */
export function isScalarString(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (!(d >= 0xdc00 && d <= 0xdfff)) return false;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return false;
  }
  return true;
}

export type TextProblem = 'length' | 'utf8_length' | 'control' | 'bidi_control' | 'not_nfc' | 'not_scalar' | 'not_string';

function checkText(s: unknown, minCp: number, maxCp: number, maxBytes: number, allowLf: boolean): TextProblem | null {
  if (typeof s !== 'string') return 'not_string';
  if (!isScalarString(s)) return 'not_scalar';
  const cp = codePointLength(s);
  if (cp < minCp || cp > maxCp) return 'length';
  if (te.encode(s).length > maxBytes) return 'utf8_length';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if ((c <= 0x1f || (c >= 0x7f && c <= 0x9f)) && !(allowLf && c === 0x0a)) return 'control';
    if ((c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) return 'bidi_control';
  }
  // NFC is checked where the runtime provides String.prototype.normalize (Node, Hermes with Intl). The server always
  // checks it, so a runtime without normalize can only accept more locally, never sign something the server refuses
  // for any other reason.
  if (typeof s.normalize === 'function' && s.normalize('NFC') !== s) return 'not_nfc';
  return null;
}

/** DisplayName (§1.1): 1–80 code points, ≤ 256 UTF-8 bytes, NFC, no Cc, no bidi embedding/override/isolate. */
export function checkDisplayName(s: unknown): TextProblem | null {
  return checkText(s, 1, 80, 256, false);
}
/** Bio (§1.1): ≤ 280 code points, ≤ 1,120 UTF-8 bytes, DisplayName rules plus LF. */
export function checkBio(s: unknown): TextProblem | null {
  return checkText(s, 0, 280, 1120, true);
}
