// SmartPath Apps — confidential. Root key, per-session key, nonce and AEAD associated data (sections 5.1, 5.5).
import { concatBytes, toHex, u16be, u64be, utf8Encode } from './bytes';
import { IE_LABELS, IE_MAX_SEQUENCE } from './constants';
import type { GroupCrypto } from './crypto';
import type { GroupSid } from './sid';

export interface GroupRootKey {
  readonly root: Uint8Array;
  readonly groupTag: string;
}

/**
 * root = HKDF-SHA256(utf8(groupKeyString), "smartpath-ie-group-v1", "rm-ie-root", 32); groupTag = hex(SHA-256(root)[0..8]).
 * Throws for a reserved key (public Nearby, friend-carry) or a key string shorter than 16 characters.
 */
export function deriveGroupRootKey(crypto: GroupCrypto, groupKeyString: string, isReserved: (k: string) => boolean): GroupRootKey {
  if (typeof groupKeyString !== 'string' || groupKeyString.length < 16) throw new Error('group key: too short');
  if (isReserved(groupKeyString)) throw new Error('group key: reserved');
  const root = crypto.hkdfSha256(utf8Encode(groupKeyString), utf8Encode(IE_LABELS.rootSalt), utf8Encode(IE_LABELS.rootInfo), 32);
  if (!(root instanceof Uint8Array) || root.length !== 32) throw new Error('group key: HKDF returned a wrong length');
  const digest = crypto.sha256(root);
  if (!(digest instanceof Uint8Array) || digest.length !== 32) throw new Error('group key: SHA-256 returned a wrong length');
  return Object.freeze({ root: root.slice(), groupTag: toHex(digest.subarray(0, 8)) });
}

/** kS = HKDF-SHA256(root, empty salt, "rm-ie-sess" ‖ sid, 32), cached by sid in an LRU (default 128). */
export class SessionKeyCache {
  private readonly cache = new Map<string, Uint8Array>();
  private readonly max: number;
  constructor(private readonly crypto: GroupCrypto, private readonly root: GroupRootKey, max?: number /*128*/) {
    this.max = max !== undefined && Number.isInteger(max) && max >= 1 ? max : 128;
  }
  get(sid: GroupSid): Uint8Array {
    const hit = this.cache.get(sid.hex);
    if (hit) {
      this.cache.delete(sid.hex);
      this.cache.set(sid.hex, hit);
      return hit;
    }
    const k = this.crypto.hkdfSha256(this.root.root, new Uint8Array(0), concatBytes(utf8Encode(IE_LABELS.sessInfo), sid.bytes), 32);
    if (!(k instanceof Uint8Array) || k.length !== 32) throw new Error('session key: HKDF returned a wrong length');
    this.cache.set(sid.hex, k);
    while (this.cache.size > this.max) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    return k;
  }
}

/** 0x00 0x00 0x00 ‖ direction ‖ u64be(sequence): 12 bytes, never sent. */
export function nonceFor(direction: 0 | 1, sequence: bigint): Uint8Array {
  if (direction !== 0 && direction !== 1) throw new RangeError('nonce: direction must be 0 or 1');
  if (typeof sequence !== 'bigint' || sequence < 0n || sequence > BigInt(IE_MAX_SEQUENCE)) throw new RangeError('nonce: sequence out of range');
  return concatBytes(Uint8Array.of(0, 0, 0, direction), u64be(sequence));
}

/** utf8("rm-ie-v1") ‖ u16be(len(ctx)) ‖ ctx ‖ mx1Ad. Throws RangeError if ctx.length ∉ 1..255. */
export function aeadAad(ctx: Uint8Array, mx1Ad: Uint8Array): Uint8Array {
  if (!(ctx instanceof Uint8Array) || ctx.length < 1 || ctx.length > 255) throw new RangeError('aad: context must be 1..255 bytes');
  return concatBytes(utf8Encode(IE_LABELS.aad), u16be(ctx.length), ctx, mx1Ad);
}
