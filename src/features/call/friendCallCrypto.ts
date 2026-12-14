/**
 * 01B (B3) friend-to-friend call channel — frame protection. PURE; unit-tested (__tests__/friendCall01b.test.ts).
 *
 * Why: live calls were sealed with the active GROUP key, so two friends without a shared group could not call at all.
 * Now the caller sends a fresh random 32-byte call key inside the call invite, which travels on the existing friend
 * channel (Double-Ratchet sealed, mutually authenticated, forward-secret, replay-checked). Every later frame of that call
 * (accept, ring, keep-alive, audio) uses that key on the fast "live" link. No new primitive is invented:
 *  - per-direction keys: HKDF-SHA256(callKey, salt = cid, info = "rmfc1 <from>><to>") — key separation per direction;
 *  - frames: XChaCha20-Poly1305 (vetted @noble/ciphers), random 24-byte nonce (safe to pick at random);
 *  - associated data binds version, call id, sender and recipient friend ids and the sequence number, so a frame cannot
 *    be moved to another call, reflected back to its sender, or replayed (sliding replay window per direction);
 *  - nothing identifying travels in clear: only the random call id, the sequence number, the nonce and the ciphertext.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';

export const FC_VERSION = 1;
/** A call invite older than this is ignored (the caller's ring timeout is 35 s). */
export const FC_INVITE_MAX_AGE_MS = 40_000;
export const FC_KEY_BYTES = 32;
export const FC_NONCE_BYTES = 24;
/** Largest ciphertext accepted on the wire (an audio segment is ~1.5 KB of base64 Opus). */
export const FC_MAX_CIPHERTEXT = 16_000;

const utf8 = (s: string) => new TextEncoder().encode(s);

export interface CallKeys {
  tx: Uint8Array;
  rx: Uint8Array;
}

/** Same derivation on both phones; `tx` of one side is `rx` of the other. */
export function deriveCallKeys(callKey: Uint8Array, cid: string, me: string, peer: string, iAmCaller: boolean): CallKeys {
  if (callKey.length !== FC_KEY_BYTES) throw new Error('bad call key');
  const caller = iAmCaller ? me : peer;
  const callee = iAmCaller ? peer : me;
  const k = (from: string, to: string) => hkdf(sha256, callKey, utf8(`rmfc${FC_VERSION}:${cid}`), utf8(`rmfc${FC_VERSION} ${from}>${to}`), 32);
  const toCallee = k(caller, callee);
  const toCaller = k(callee, caller);
  return iAmCaller ? { tx: toCallee, rx: toCaller } : { tx: toCaller, rx: toCallee };
}

export function frameAad(cid: string, from: string, to: string, seq: number): Uint8Array {
  return utf8(`rmfc${FC_VERSION}|${cid}|${from}|${to}|${seq}`);
}

export function sealCallFrame(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plaintext: Uint8Array): Uint8Array {
  if (nonce.length !== FC_NONCE_BYTES) throw new Error('bad nonce');
  return xchacha20poly1305(key, nonce, aad).encrypt(plaintext);
}

/** null when the tag does not verify (wrong key, wrong call, tampered, or reflected). */
export function openCallFrame(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, ciphertext: Uint8Array): Uint8Array | null {
  if (nonce.length !== FC_NONCE_BYTES || ciphertext.length < 16 || ciphertext.length > FC_MAX_CIPHERTEXT) return null;
  try {
    return xchacha20poly1305(key, nonce, aad).decrypt(ciphertext);
  } catch {
    return null;
  }
}

/**
 * Sliding replay window (IPsec/DTLS style): accepts each sequence number once, tolerates reordering within `size`,
 * rejects anything older than the window. Call it only AFTER the frame authenticated, so forged frames cannot move it.
 */
export class ReplayWindow {
  private highest = -1;
  private seen = new Set<number>();
  constructor(private readonly size = 256) {}
  check(seq: number): boolean {
    if (!Number.isInteger(seq) || seq < 0) return false;
    if (seq <= this.highest - this.size) return false;
    return !this.seen.has(seq);
  }
  commit(seq: number): void {
    this.seen.add(seq);
    if (seq > this.highest) {
      this.highest = seq;
      for (const s of this.seen) if (s <= this.highest - this.size) this.seen.delete(s);
    }
  }
}

/** Wire shape on the native "live" channel (JSON). `fc` marks it as a friend-call frame (group frames never carry it). */
export interface FriendCallWire {
  fc: 1;
  c: string;
  s: number;
  n: string;
  x: string;
}

export function isFriendCallWire(v: unknown): v is FriendCallWire {
  if (!v || typeof v !== 'object') return false;
  const w = v as Record<string, unknown>;
  return (
    w.fc === 1 &&
    typeof w.c === 'string' && w.c.length >= 4 && w.c.length <= 40 && /^[a-z0-9]+$/i.test(w.c) &&
    typeof w.s === 'number' && Number.isInteger(w.s) && w.s >= 0 && w.s <= 10_000_000 &&
    typeof w.n === 'string' && w.n.length <= 40 &&
    typeof w.x === 'string' && w.x.length <= Math.ceil((FC_MAX_CIPHERTEXT * 4) / 3) + 4
  );
}
