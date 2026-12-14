/**
 * v11.2.0 hotfix — Hermes runtime polyfills. MUST be the first import of the app entry (`index.js`).
 *
 * Root cause of "crypto.getRandomValues must be defined" (all phones, Create group / radar start):
 * Hermes has no Web Crypto. `@noble/hashes/crypto` captures `globalThis.crypto` ONCE at module load,
 * so `ed25519.utils.randomPrivateKey()` (roster signer) threw. We install a CSPRNG-backed
 * `globalThis.crypto.getRandomValues` (expo-crypto → SecureRandom / SecRandomCopyBytes) before any
 * module can reach @noble, plus safe fallbacks for TextEncoder/TextDecoder/atob/btoa/structuredClone.
 */
import * as ExpoCrypto from 'expo-crypto';

type AnyTypedArray =
  | Int8Array | Uint8Array | Uint8ClampedArray | Int16Array | Uint16Array | Int32Array | Uint32Array
  | BigInt64Array | BigUint64Array;

const g = globalThis as any;

const MAX_BYTES = 65536; // Web Crypto quota per call

/** Fills `arr` with CSPRNG bytes from the native module; never falls back to Math.random. */
export function secureGetRandomValues<T extends AnyTypedArray>(arr: T): T {
  if (!arr || typeof (arr as any).byteLength !== 'number' || !(arr as any).buffer) {
    throw new TypeError('getRandomValues: argument must be an integer TypedArray');
  }
  if (arr.byteLength > MAX_BYTES) {
    throw new Error(`getRandomValues: ${arr.byteLength} bytes exceeds ${MAX_BYTES}`);
  }
  const view = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  if (view.length === 0) return arr;
  const src = ExpoCrypto.getRandomBytes(view.length);
  if (!src || src.length !== view.length) throw new Error('getRandomValues: native RNG unavailable');
  view.set(src);
  return arr;
}

/** Explicit CSPRNG bytes (used by crypto call sites so they never depend on the global). */
export function secureRandomBytes(n: number): Uint8Array {
  return secureGetRandomValues(new Uint8Array(n));
}

function utf8Encode(str: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const d = str.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
      else c = 0xfffd;
    } else if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}

function utf8Decode(input?: ArrayBuffer | ArrayBufferView): string {
  if (!input) return '';
  const b = input instanceof Uint8Array ? input
    : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : new Uint8Array(input as ArrayBuffer);
  let s = '';
  let i = 0;
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) i = 3;
  const chunk: number[] = [];
  const flush = () => { s += String.fromCharCode.apply(null, chunk as any); chunk.length = 0; };
  while (i < b.length) {
    const x = b[i++]!;
    let cp = 0xfffd;
    if (x < 0x80) cp = x;
    else if (x >= 0xc2 && x < 0xe0 && i < b.length && (b[i]! & 0xc0) === 0x80) cp = ((x & 31) << 6) | (b[i++]! & 63);
    else if (x >= 0xe0 && x < 0xf0 && i + 1 < b.length && (b[i]! & 0xc0) === 0x80 && (b[i + 1]! & 0xc0) === 0x80) {
      cp = ((x & 15) << 12) | ((b[i]! & 63) << 6) | (b[i + 1]! & 63); i += 2;
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) cp = 0xfffd;
    } else if (x >= 0xf0 && x < 0xf5 && i + 2 < b.length && (b[i]! & 0xc0) === 0x80 && (b[i + 1]! & 0xc0) === 0x80 && (b[i + 2]! & 0xc0) === 0x80) {
      cp = ((x & 7) << 18) | ((b[i]! & 63) << 12) | ((b[i + 1]! & 63) << 6) | (b[i + 2]! & 63); i += 3;
      if (cp < 0x10000 || cp > 0x10ffff) cp = 0xfffd;
    }
    if (cp > 0xffff) { cp -= 0x10000; chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023)); }
    else chunk.push(cp);
    if (chunk.length > 4096) flush();
  }
  flush();
  return s;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function btoaPoly(input: string): string {
  const str = String(input);
  let out = '';
  for (let i = 0; i < str.length; i += 3) {
    const a = str.charCodeAt(i), b = str.charCodeAt(i + 1), c = str.charCodeAt(i + 2);
    if (a > 255 || (b as number) > 255 || (c as number) > 255) throw new Error('btoa: invalid character');
    const n = (a << 16) | ((isNaN(b) ? 0 : b) << 8) | (isNaN(c) ? 0 : c);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (isNaN(b) ? '=' : B64[(n >> 6) & 63]!) + (isNaN(c) ? '=' : B64[n & 63]!);
  }
  return out;
}
function atobPoly(input: string): string {
  const str = String(input).replace(/[\s=]+/g, '');
  if (/[^A-Za-z0-9+/]/.test(str) || str.length % 4 === 1) throw new Error('atob: invalid base64');
  let out = '';
  let buf = 0, bits = 0;
  for (let i = 0; i < str.length; i++) {
    buf = (buf << 6) | B64.indexOf(str[i]!);
    bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCharCode((buf >> bits) & 255); }
  }
  return out;
}

export interface PolyfillReport { crypto: boolean; textEncoder: boolean; textDecoder: boolean; atob: boolean; btoa: boolean; structuredClone: boolean }

/** Idempotent. Returns which globals were installed (false = native one kept). */
export function installPolyfills(): PolyfillReport {
  const report: PolyfillReport = { crypto: false, textEncoder: false, textDecoder: false, atob: false, btoa: false, structuredClone: false };
  if (typeof g.crypto !== 'object' || g.crypto === null) {
    try { g.crypto = {}; } catch { /* read-only global */ }
  }
  if (g.crypto && typeof g.crypto.getRandomValues !== 'function') {
    try {
      Object.defineProperty(g.crypto, 'getRandomValues', { value: secureGetRandomValues, configurable: true, writable: true });
    } catch {
      g.crypto.getRandomValues = secureGetRandomValues;
    }
    report.crypto = true;
  }
  if (g.crypto && typeof g.crypto.randomUUID !== 'function' && typeof (ExpoCrypto as any).randomUUID === 'function') {
    try { g.crypto.randomUUID = () => (ExpoCrypto as any).randomUUID(); } catch { /* ignore */ }
  }
  if (typeof g.TextEncoder !== 'function') {
    g.TextEncoder = class TextEncoderPoly { readonly encoding = 'utf-8'; encode(s = ''): Uint8Array { return utf8Encode(String(s)); } };
    report.textEncoder = true;
  }
  if (typeof g.TextDecoder !== 'function') {
    g.TextDecoder = class TextDecoderPoly { readonly encoding = 'utf-8'; decode(b?: ArrayBuffer | ArrayBufferView): string { return utf8Decode(b); } };
    report.textDecoder = true;
  }
  if (typeof g.btoa !== 'function') { g.btoa = btoaPoly; report.btoa = true; }
  if (typeof g.atob !== 'function') { g.atob = atobPoly; report.atob = true; }
  if (typeof g.structuredClone !== 'function') {
    g.structuredClone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
    report.structuredClone = true;
  }
  return report;
}

export const polyfillReport = installPolyfills();
export const __test = { utf8Encode, utf8Decode, atobPoly, btoaPoly };

// v11.5.0 / v1.1.0 release log strip: no console output in production builds (errors stay for crash triage).
if (typeof __DEV__ !== 'undefined' && !__DEV__) {
  const noop = (): void => {};
  console.log = noop;
  console.info = noop;
  console.debug = noop;
  console.warn = noop;
}
