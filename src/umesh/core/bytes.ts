/**
 * Byte helpers with no platform imports (Hermes, Node and Workers all run this file unchanged).
 * Every reader is bounds-checked: malformed input raises UmeshFormatError, it never reads past the buffer.
 */

export class UmeshFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UmeshFormatError';
  }
}

const HEX = '0123456789abcdef';

export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    out += HEX[b >> 4]! + HEX[b & 15]!;
  }
  return out;
}

export function fromHex(hex: string): Uint8Array {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) throw new UmeshFormatError('bad hex');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const B64U = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64U_REV: number[] = (() => {
  const t = new Array<number>(128).fill(-1);
  for (let i = 0; i < B64U.length; i++) t[B64U.charCodeAt(i)] = i;
  return t;
})();

/** base64url without padding (RFC 4648 §5). */
export function toB64u(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64U[(n >> 18) & 63]! + B64U[(n >> 12) & 63]! + B64U[(n >> 6) & 63]! + B64U[n & 63]!;
  }
  if (i + 1 === bytes.length) {
    const n = bytes[i]! << 16;
    out += B64U[(n >> 18) & 63]! + B64U[(n >> 12) & 63]!;
  } else if (i + 2 === bytes.length) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64U[(n >> 18) & 63]! + B64U[(n >> 12) & 63]! + B64U[(n >> 6) & 63]!;
  }
  return out;
}

/** Strict decoder: rejects padding, foreign characters and non-canonical trailing bits. */
export function fromB64u(str: string): Uint8Array {
  if (typeof str !== 'string') throw new UmeshFormatError('bad base64url');
  const len = str.length;
  if (len % 4 === 1) throw new UmeshFormatError('bad base64url length');
  const out = new Uint8Array(Math.floor((len * 3) / 4));
  let o = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < len; i++) {
    const c = str.charCodeAt(i);
    const v = c < 128 ? B64U_REV[c]! : -1;
    if (v < 0) throw new UmeshFormatError('bad base64url character');
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
      acc &= (1 << bits) - 1;
    }
  }
  if (acc !== 0) throw new UmeshFormatError('non-canonical base64url');
  return out;
}

export function utf8(str: string): Uint8Array {
  // TextEncoder exists in Hermes (RN 0.74+), Node and Workers.
  return new TextEncoder().encode(str);
}

export function fromUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function concat(...parts: Uint8Array[]): Uint8Array {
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

/** Constant-time comparison (length is not secret). */
export function ctEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

export function isZero(a: Uint8Array): boolean {
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]!;
  return d === 0;
}

export class Writer {
  private parts: Uint8Array[] = [];
  private size = 0;

  u8(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 0xff) throw new UmeshFormatError('u8 out of range');
    return this.raw(Uint8Array.of(v));
  }
  u16(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 0xffff) throw new UmeshFormatError('u16 out of range');
    return this.raw(Uint8Array.of(v >> 8, v & 0xff));
  }
  u32(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) throw new UmeshFormatError('u32 out of range');
    return this.raw(Uint8Array.of((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff));
  }
  /** 48-bit unsigned (millisecond timestamps: good until the year 10889). */
  u48(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 0xffffffffffff) throw new UmeshFormatError('u48 out of range');
    const hi = Math.floor(v / 0x100000000);
    const lo = v >>> 0;
    return this.raw(Uint8Array.of((hi >> 8) & 0xff, hi & 0xff, (lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff));
  }
  fixed(bytes: Uint8Array, len: number): this {
    if (bytes.length !== len) throw new UmeshFormatError(`expected ${len} bytes, got ${bytes.length}`);
    return this.raw(bytes);
  }
  /** Length-prefixed (u16) byte string. */
  var16(bytes: Uint8Array): this {
    this.u16(bytes.length);
    return this.raw(bytes);
  }
  raw(bytes: Uint8Array): this {
    this.parts.push(bytes);
    this.size += bytes.length;
    return this;
  }
  get length(): number {
    return this.size;
  }
  done(): Uint8Array {
    return concat(...this.parts);
  }
}

export class Reader {
  private off = 0;
  private readonly buf: Uint8Array;

  constructor(buf: Uint8Array) {
    this.buf = buf;
  }
  private need(n: number): void {
    if (n < 0 || this.off + n > this.buf.length) throw new UmeshFormatError('truncated');
  }
  u8(): number {
    this.need(1);
    return this.buf[this.off++]!;
  }
  u16(): number {
    this.need(2);
    const v = (this.buf[this.off]! << 8) | this.buf[this.off + 1]!;
    this.off += 2;
    return v;
  }
  u32(): number {
    this.need(4);
    const b = this.buf;
    const o = this.off;
    this.off += 4;
    return ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
  }
  u48(): number {
    const hi = this.u16();
    const lo = this.u32();
    return hi * 0x100000000 + lo;
  }
  bytes(n: number): Uint8Array {
    this.need(n);
    const out = this.buf.slice(this.off, this.off + n);
    this.off += n;
    return out;
  }
  var16(): Uint8Array {
    return this.bytes(this.u16());
  }
  rest(): Uint8Array {
    return this.bytes(this.buf.length - this.off);
  }
  get offset(): number {
    return this.off;
  }
  get remaining(): number {
    return this.buf.length - this.off;
  }
  end(): void {
    if (this.off !== this.buf.length) throw new UmeshFormatError('trailing bytes');
  }
}
