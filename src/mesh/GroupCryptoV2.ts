/**
 * Group-message AEAD v2 (ChaCha20-Poly1305 + HKDF) — PURE, NOT WIRED INTO THE MESH YET (11.6.0).
 *
 * Why it is not switched on: group frames are shared with Hajj & Umrah 11.5.0 and the sister RoamMesh app, which only
 * understand the v1 envelope (SHA-256 keystream + SHA-256(key|…) tag). Sending v2 now would make group chat AND group SOS
 * unreadable on those phones. Rollout plan: (1) ship receivers that accept both (this module), (2) advertise a
 * capability bit in the signed hello, (3) send v2 only when every active member of the group advertises it.
 *
 * Construction: groupKey (32 bytes) --HKDF-SHA256(salt=groupId, info="roammesh-group-aead-v2")--> 32-byte AEAD key.
 * Nonce: 12 random bytes per message. AAD binds groupId | senderId | timestampMs | version, so a frame cannot be moved
 * to another group, sender or time. (A shared group key still cannot prove WHICH member sent a frame; per-sender
 * Ed25519 signatures are a separate, recommended addition.)
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';

const enc = new TextEncoder();
const INFO = enc.encode('roammesh-group-aead-v2');

export interface GroupSealedV2 {
  v: 2;
  /** 12-byte nonce */
  n: Uint8Array;
  /** ciphertext || 16-byte Poly1305 tag */
  c: Uint8Array;
  senderId: number;
  timestampMs: number;
}

export function deriveGroupAeadKey(groupKey: Uint8Array, groupId: string): Uint8Array {
  if (groupKey.length !== 32) throw new Error('group key must be 32 bytes');
  return hkdf(sha256, groupKey, enc.encode(groupId), INFO, 32);
}

function aad(groupId: string, senderId: number, timestampMs: number): Uint8Array {
  return enc.encode(`${groupId}|${senderId}|${timestampMs}|2`);
}

export function groupSealV2(
  plaintext: Uint8Array,
  groupKey: Uint8Array,
  groupId: string,
  senderId: number,
  nonce: Uint8Array,
  timestampMs = Date.now(),
): GroupSealedV2 {
  if (nonce.length !== 12) throw new Error('nonce must be 12 bytes');
  const key = deriveGroupAeadKey(groupKey, groupId);
  const c = chacha20poly1305(key, nonce, aad(groupId, senderId, timestampMs)).encrypt(plaintext);
  return { v: 2, n: nonce, c, senderId, timestampMs };
}

/** Returns the plaintext, or null when the tag does not verify (wrong key/group/sender/time or any tampering). */
export function groupOpenV2(sealed: GroupSealedV2, groupKey: Uint8Array, groupId: string): Uint8Array | null {
  if (sealed.v !== 2 || sealed.n.length !== 12 || sealed.c.length < 16) return null;
  try {
    const key = deriveGroupAeadKey(groupKey, groupId);
    return chacha20poly1305(key, sealed.n, aad(groupId, sealed.senderId, sealed.timestampMs)).decrypt(sealed.c);
  } catch {
    return null;
  }
}
