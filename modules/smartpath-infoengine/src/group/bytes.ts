// SmartPath Apps — confidential. Byte helpers for the group kit. Internal module (not part of the section 10 API).
// UTF-8 is implemented here because the kit compiles against lib ES2022 (no TextEncoder/TextDecoder types) and
// TextDecoder is not present on every Hermes version. The decoder is strict (fatal): it rejects overlong forms,
// surrogates, values above U+10FFFF and truncated sequences.

export function utf8Encode(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd; // lone surrogate: same replacement as TextEncoder
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

/** Strict UTF-8 decode; null on any invalid input. */
export function utf8DecodeStrict(b: Uint8Array): string | null {
  let out = '';
  let i = 0;
  const cont = (k: number): number => {
    const v = b[k];
    return v !== undefined && (v & 0xc0) === 0x80 ? v & 63 : -1;
  };
  while (i < b.length) {
    const a = b[i]!;
    let cp: number;
    if (a < 0x80) {
      cp = a;
      i += 1;
    } else if (a >= 0xc2 && a <= 0xdf) {
      const c1 = cont(i + 1);
      if (c1 < 0) return null;
      cp = ((a & 31) << 6) | c1;
      i += 2;
    } else if (a >= 0xe0 && a <= 0xef) {
      const c1 = cont(i + 1), c2 = cont(i + 2);
      if (c1 < 0 || c2 < 0) return null;
      cp = ((a & 15) << 12) | (c1 << 6) | c2;
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) return null;
      i += 3;
    } else if (a >= 0xf0 && a <= 0xf4) {
      const c1 = cont(i + 1), c2 = cont(i + 2), c3 = cont(i + 3);
      if (c1 < 0 || c2 < 0 || c3 < 0) return null;
      cp = ((a & 7) << 18) | (c1 << 12) | (c2 << 6) | c3;
      if (cp < 0x10000 || cp > 0x10ffff) return null;
      i += 4;
    } else {
      return null;
    }
    if (cp < 0x10000) out += String.fromCharCode(cp);
    else out += String.fromCharCode(0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 1023));
  }
  return out;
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

export function toHex(b: Uint8Array): string {
  let s = '';
  for (const v of b) s += (v < 16 ? '0' : '') + v.toString(16);
  return s;
}

export function u16be(v: number): Uint8Array {
  return Uint8Array.of((v >>> 8) & 255, v & 255);
}

/** v must be an integer in 0..2^48-1. */
export function u48be(v: number): Uint8Array {
  const out = new Uint8Array(6);
  let x = v;
  for (let i = 5; i >= 0; i--) {
    out[i] = x % 256;
    x = Math.floor(x / 256);
  }
  return out;
}

export function readU48be(b: Uint8Array, off: number): number {
  let v = 0;
  for (let i = 0; i < 6; i++) v = v * 256 + b[off + i]!;
  return v;
}

/** v must be in 0..2^64-1. */
export function u64be(v: bigint): Uint8Array {
  const out = new Uint8Array(8);
  let x = v;
  for (let i = 7; i >= 0; i--) {
    out[i] = Number(x & 255n);
    x >>= 8n;
  }
  return out;
}

export function readU64be(b: Uint8Array, off: number): bigint {
  let v = 0n;
  for (let i = 0; i < 8; i++) v = (v << 8n) | BigInt(b[off + i]!);
  return v;
}

export function isMemberId(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 0xffff;
}
