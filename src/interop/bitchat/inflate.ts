/**
 * Minimal raw-DEFLATE (RFC 1951) decoder, written from the RFC for this project.
 * BitChat compresses payloads > 100 bytes with Apple's COMPRESSION_ZLIB, which emits RAW deflate (no zlib header).
 * Pure TypeScript, bounded output (`maxOut`) so a hostile stream cannot balloon memory. Decode-only: our gateway
 * never compresses outbound packets (uncompressed is always valid on the BitChat wire).
 */

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

export class InflateError extends Error {}

interface Huffman {
  counts: Uint16Array; // codes per length
  symbols: Uint16Array; // symbols ordered by code
}

function buildHuffman(lengths: ArrayLike<number>, n: number): Huffman {
  const counts = new Uint16Array(16);
  for (let i = 0; i < n; i++) counts[lengths[i] ?? 0]!++;
  counts[0] = 0;
  let left = 1;
  for (let len = 1; len < 16; len++) {
    left <<= 1;
    left -= counts[len]!;
    if (left < 0) throw new InflateError('over-subscribed code');
  }
  const offs = new Uint16Array(16);
  for (let len = 1; len < 15; len++) offs[len + 1] = offs[len]! + counts[len]!;
  const symbols = new Uint16Array(n);
  for (let s = 0; s < n; s++) {
    const l = lengths[s] ?? 0;
    if (l !== 0) symbols[offs[l]!++] = s;
  }
  return { counts, symbols };
}

let FIXED_LIT: Huffman | null = null;
let FIXED_DIST: Huffman | null = null;
function fixedTables(): [Huffman, Huffman] {
  if (!FIXED_LIT || !FIXED_DIST) {
    const l = new Uint8Array(288);
    for (let i = 0; i < 144; i++) l[i] = 8;
    for (let i = 144; i < 256; i++) l[i] = 9;
    for (let i = 256; i < 280; i++) l[i] = 7;
    for (let i = 280; i < 288; i++) l[i] = 8;
    FIXED_LIT = buildHuffman(l, 288);
    FIXED_DIST = buildHuffman(new Uint8Array(30).fill(5), 30);
  }
  return [FIXED_LIT, FIXED_DIST];
}

export function inflateRaw(input: Uint8Array, maxOut: number): Uint8Array {
  let pos = 0;
  let bitBuf = 0;
  let bitCnt = 0;
  const out = new Uint8Array(maxOut);
  let outLen = 0;

  const bits = (need: number): number => {
    let val = bitBuf;
    while (bitCnt < need) {
      if (pos >= input.length) throw new InflateError('unexpected end of input');
      val |= input[pos++]! << bitCnt;
      bitCnt += 8;
    }
    bitBuf = val >>> need;
    bitCnt -= need;
    return val & ((1 << need) - 1);
  };

  const decodeSym = (h: Huffman): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = h.counts[len]!;
      if (code - count < first) return h.symbols[index + (code - first)]!;
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new InflateError('bad huffman code');
  };

  const put = (b: number) => {
    if (outLen >= maxOut) throw new InflateError('output exceeds limit');
    out[outLen++] = b;
  };

  const codes = (lit: Huffman, dist: Huffman) => {
    for (;;) {
      let sym = decodeSym(lit);
      if (sym < 256) put(sym);
      else if (sym === 256) return;
      else {
        sym -= 257;
        if (sym >= 29) throw new InflateError('bad length symbol');
        const len = LEN_BASE[sym]! + bits(LEN_EXTRA[sym]!);
        const ds = decodeSym(dist);
        if (ds >= 30) throw new InflateError('bad distance symbol');
        const d = DIST_BASE[ds]! + bits(DIST_EXTRA[ds]!);
        if (d > outLen) throw new InflateError('distance too far back');
        for (let i = 0; i < len; i++) put(out[outLen - d]!);
      }
    }
  };

  let last = 0;
  do {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0;
      bitCnt = 0;
      if (pos + 4 > input.length) throw new InflateError('truncated stored block');
      const len = input[pos]! | (input[pos + 1]! << 8);
      const nlen = input[pos + 2]! | (input[pos + 3]! << 8);
      pos += 4;
      if (len !== (~nlen & 0xffff)) throw new InflateError('stored length mismatch');
      if (pos + len > input.length) throw new InflateError('truncated stored data');
      for (let i = 0; i < len; i++) put(input[pos++]!);
    } else if (type === 1) {
      const [l, d] = fixedTables();
      codes(l, d);
    } else if (type === 2) {
      const nlen = bits(5) + 257;
      const ndist = bits(5) + 1;
      const ncode = bits(4) + 4;
      if (nlen > 286 || ndist > 30) throw new InflateError('bad counts');
      const cl = new Uint8Array(19);
      for (let i = 0; i < ncode; i++) cl[CL_ORDER[i]!] = bits(3);
      const clh = buildHuffman(cl, 19);
      const lengths = new Uint8Array(nlen + ndist);
      let i = 0;
      while (i < nlen + ndist) {
        const sym = decodeSym(clh);
        if (sym < 16) lengths[i++] = sym;
        else {
          let rep = 0;
          let val = 0;
          if (sym === 16) {
            if (i === 0) throw new InflateError('repeat with no previous length');
            val = lengths[i - 1]!;
            rep = 3 + bits(2);
          } else if (sym === 17) rep = 3 + bits(3);
          else rep = 11 + bits(7);
          if (i + rep > nlen + ndist) throw new InflateError('too many lengths');
          while (rep--) lengths[i++] = val;
        }
      }
      if (lengths[256] === 0) throw new InflateError('no end-of-block code');
      codes(buildHuffman(lengths.subarray(0, nlen), nlen), buildHuffman(lengths.subarray(nlen), ndist));
    } else throw new InflateError('invalid block type');
  } while (!last);

  return out.slice(0, outLen);
}
