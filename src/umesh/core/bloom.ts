/**
 * Small Bloom filter used for availability summaries ("I can deliver to these inbox addresses"). It is salted with
 * a value unique to one link, so the same device shows a different bit pattern to every neighbour and cannot be
 * recognised by its filter; it is sent only inside the encrypted link.
 */
import { UmeshFormatError, utf8 } from './bytes';
import { sha256 } from './crypto';

export const BLOOM_BYTES = 128;
const BLOOM_BITS = BLOOM_BYTES * 8;
const BLOOM_HASHES = 5;

export class Bloom {
  readonly bits: Uint8Array;
  private readonly salt: Uint8Array;

  constructor(salt: Uint8Array, bits?: Uint8Array) {
    if (bits && bits.length !== BLOOM_BYTES) throw new UmeshFormatError('bad bloom length');
    this.salt = salt;
    this.bits = bits ? bits.slice() : new Uint8Array(BLOOM_BYTES);
  }

  private positions(item: string): number[] {
    const d = sha256(this.salt, utf8(item));
    const h1 = ((d[0]! << 24) | (d[1]! << 16) | (d[2]! << 8) | d[3]!) >>> 0;
    const h2 = (((d[4]! << 24) | (d[5]! << 16) | (d[6]! << 8) | d[7]!) >>> 0) | 1;
    const out: number[] = [];
    for (let i = 0; i < BLOOM_HASHES; i++) out.push(((h1 + Math.imul(i, h2)) >>> 0) % BLOOM_BITS);
    return out;
  }

  add(item: string): void {
    for (const p of this.positions(item)) this.bits[p >> 3] = this.bits[p >> 3]! | (1 << (p & 7));
  }

  has(item: string): boolean {
    for (const p of this.positions(item)) if ((this.bits[p >> 3]! & (1 << (p & 7))) === 0) return false;
    return true;
  }

  static from(salt: Uint8Array, items: Iterable<string>): Bloom {
    const b = new Bloom(salt);
    for (const it of items) b.add(it);
    return b;
  }
}
