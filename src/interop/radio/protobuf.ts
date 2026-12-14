/**
 * Minimal Protocol Buffers wire-format codec (varint, fixed32, length-delimited), written from Google's public
 * encoding spec (developers.google.com/protocol-buffers/docs/encoding). Used for the Meshtastic client API WITHOUT
 * generating code from Meshtastic's GPL-3.0 .proto files: we hand-declare only the field numbers we need.
 */
export type PbValue = { wt: 0; v: number } | { wt: 5; v: number } | { wt: 2; v: Uint8Array } | { wt: 1; v: Uint8Array };

export class PbWriter {
  private parts: number[] = [];
  private varint(n: number) {
    let v = n >>> 0;
    if (n > 0xffffffff) throw new Error('pb: varint > 32 bit not needed here');
    while (v > 0x7f) {
      this.parts.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    this.parts.push(v);
  }
  private tag(field: number, wt: number) {
    this.varint((field << 3) | wt);
  }
  uint32(field: number, v: number): this {
    this.tag(field, 0);
    this.varint(v);
    return this;
  }
  bool(field: number, v: boolean): this {
    return this.uint32(field, v ? 1 : 0);
  }
  fixed32(field: number, v: number): this {
    this.tag(field, 5);
    const x = v >>> 0;
    this.parts.push(x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255);
    return this;
  }
  bytes(field: number, b: Uint8Array): this {
    this.tag(field, 2);
    this.varint(b.length);
    for (const x of b) this.parts.push(x);
    return this;
  }
  finish(): Uint8Array {
    return Uint8Array.from(this.parts);
  }
}

/** Decodes one message level into field → values (repeated fields keep order). Returns null on malformed input. */
export function pbDecode(buf: Uint8Array): Map<number, PbValue[]> | null {
  const out = new Map<number, PbValue[]>();
  let o = 0;
  const varint = (): number | null => {
    let result = 0;
    let shift = 0;
    for (let i = 0; i < 10; i++) {
      if (o >= buf.length) return null;
      const b = buf[o++]!;
      if (shift < 32) result += (b & 0x7f) * 2 ** shift;
      if ((b & 0x80) === 0) return result;
      shift += 7;
    }
    return null;
  };
  while (o < buf.length) {
    const key = varint();
    if (key === null) return null;
    const field = Math.floor(key / 8);
    const wt = key & 7;
    if (field === 0) return null;
    let val: PbValue;
    if (wt === 0) {
      const v = varint();
      if (v === null) return null;
      val = { wt: 0, v };
    } else if (wt === 5) {
      if (o + 4 > buf.length) return null;
      val = { wt: 5, v: (buf[o]! | (buf[o + 1]! << 8) | (buf[o + 2]! << 16) | (buf[o + 3]! << 24)) >>> 0 };
      o += 4;
    } else if (wt === 1) {
      if (o + 8 > buf.length) return null;
      val = { wt: 1, v: buf.slice(o, o + 8) };
      o += 8;
    } else if (wt === 2) {
      const len = varint();
      if (len === null || o + len > buf.length) return null;
      val = { wt: 2, v: buf.slice(o, o + len) };
      o += len;
    } else return null;
    const arr = out.get(field) ?? [];
    arr.push(val);
    out.set(field, arr);
  }
  return out;
}

export const pbNum = (m: Map<number, PbValue[]>, f: number): number | undefined => {
  const v = m.get(f)?.at(-1);
  return v && (v.wt === 0 || v.wt === 5) ? v.v : undefined;
};
export const pbBytes = (m: Map<number, PbValue[]>, f: number): Uint8Array | undefined => {
  const v = m.get(f)?.at(-1);
  return v && v.wt === 2 ? v.v : undefined;
};
