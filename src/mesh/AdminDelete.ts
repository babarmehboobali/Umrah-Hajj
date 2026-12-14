/**
 * 1.4.0 / 11.9.0 (t605u): "Delete for everyone" by a group ADMIN on ANY message of the group (WhatsApp style).
 *
 * PURE logic (only @noble hashes/curves): no React Native imports.
 *
 * Why a signature on top of the group frame: group frames are authenticated with the shared group key, which every
 * member holds, so the sender id inside a frame alone can be spoofed by any member. An admin delete therefore also
 * carries an Ed25519 signature made with the admin's own roster key (the same `rpk` every member already publishes in
 * its hello). Receivers accept it only when ALL of these hold:
 *   1. the signer id is in the group's explicit admin list on THIS phone (legacy groups with no list never qualify),
 *   2. the public key in the frame is the key this phone has on file for that admin,
 *   3. the signature over (group, message, time, admin) verifies,
 *   4. the delete targets a group message (never a private chat) of that same group.
 * A forged delete from a non-admin therefore fails on (1) and (3); a forged one carrying an admin id fails on (2)/(3).
 * Older versions ignore the extra fields: their own rule (sender == deleter) rejects an admin delete, so nothing breaks.
 */
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { DELETE_WINDOW_MS } from './ChatControl';

const HEX64 = /^[0-9a-f]{64}$/i;
const HEX128 = /^[0-9a-f]{128}$/i;
const SKEW_MS = 60_000;

export interface AdminDeleteClaim {
  gid: string;
  tid: string;
  at: number;
  adminId: number;
}

export interface AdminDeleteProof {
  /** Admin's Ed25519 public key (hex, 64) - must equal the key on file for that admin. */
  apk: string;
  /** Ed25519 signature (hex, 128). */
  asig: string;
}

/** Canonical, domain-separated digest that is signed. */
export function adminDeleteDigest(c: AdminDeleteClaim): Uint8Array {
  return sha256(utf8ToBytes(`smartpath-admin-del-v1|${c.gid}|${c.tid}|${Math.trunc(c.at)}|${Math.trunc(c.adminId)}`));
}

export function signAdminDelete(c: AdminDeleteClaim, privateKeyHex: string, publicKeyHex: string): AdminDeleteProof {
  const sig = ed25519.sign(adminDeleteDigest(c), hexToBytes(privateKeyHex));
  return { apk: publicKeyHex.toLowerCase(), asig: bytesToHex(sig) };
}

/** Is `memberId` an EXPLICIT admin of the group? (isUserGroupAdmin treats legacy lists as "everybody": not good enough here.) */
export function isExplicitAdmin(admins: readonly number[] | undefined | null, memberId: number): boolean {
  return Array.isArray(admins) && admins.length > 0 && Number.isInteger(memberId) && memberId > 0 && admins.includes(memberId);
}

/** Signature + key-on-file check. `knownKeyHex` is the admin's key as this phone learned it. */
export function verifyAdminDelete(c: AdminDeleteClaim, proof: Partial<AdminDeleteProof> | undefined, knownKeyHex: string | undefined | null): boolean {
  try {
    if (!proof || typeof proof.apk !== 'string' || typeof proof.asig !== 'string') return false;
    if (!HEX64.test(proof.apk) || !HEX128.test(proof.asig)) return false;
    if (typeof knownKeyHex !== 'string' || !HEX64.test(knownKeyHex)) return false;
    if (proof.apk.toLowerCase() !== knownKeyHex.toLowerCase()) return false;
    return ed25519.verify(hexToBytes(proof.asig), adminDeleteDigest(c), hexToBytes(proof.apk));
  } catch {
    return false;
  }
}

export interface DeleteTarget {
  senderId: number;
  ts: number;
  /** Group the message belongs to (undefined on legacy rows). */
  groupId?: string;
  /** Private message recipient: admins have no say in private chats. */
  toId?: number;
  type?: string;
}

export type DeleteMode = 'self' | 'admin';

/**
 * Who may delete a message for everyone, locally (the sender's UI) or after the proof was verified (receivers):
 *  - 'self'  : the sender, within the 24 h window (unchanged rule);
 *  - 'admin' : an explicit admin of the message's group, on any group message, no time window, never on system rows.
 * `adminProofOk` must be true only when verifyAdminDelete() passed (receivers) or when this phone signs it (own UI).
 */
export function deleteModeFor(
  target: DeleteTarget,
  deleterId: number,
  atMs: number,
  group: { groupId: string; admins?: number[] } | null | undefined,
  adminProofOk: boolean
): DeleteMode | null {
  if (!Number.isInteger(deleterId) || deleterId <= 0 || !Number.isInteger(target.senderId) || target.senderId <= 0) return null;
  if (!Number.isFinite(atMs) || !Number.isFinite(target.ts)) return null;
  const delta = atMs - target.ts;
  if (deleterId === target.senderId && delta >= -SKEW_MS && delta <= DELETE_WINDOW_MS) return 'self';
  if (!adminProofOk) return null;
  if (!group || !isExplicitAdmin(group.admins, deleterId)) return null;
  if (target.toId !== undefined || target.type === 'system') return null;
  if (target.groupId !== undefined && target.groupId !== group.groupId) return null;
  if (delta < -SKEW_MS) return null;
  return 'admin';
}

/** UI helper: show "Delete for everyone" on this message for this user? */
export function canOfferDeleteForEveryone(
  target: DeleteTarget & { deletedForAll?: boolean },
  selfId: number,
  nowMs: number,
  group: { groupId: string; admins?: number[] } | null | undefined
): boolean {
  if (target.deletedForAll) return false;
  return deleteModeFor(target, selfId, nowMs, group, true) !== null;
}

/**
 * Receiver side: is this incoming `del` control a genuine admin delete? (`from` = sender id of the group frame.)
 * `group` is the group the message belongs to on this phone; `knownKeyHex` = the admin key on file for `from`.
 */
export function isVerifiedIncomingAdminDelete(
  ctrl: { tid: string; at: number; gid?: string; apk?: string; asig?: string },
  from: number,
  group: { groupId: string; admins?: number[] } | null | undefined,
  knownKeyHex: string | undefined | null
): boolean {
  if (!ctrl.asig || !ctrl.apk || !ctrl.gid || !group || ctrl.gid !== group.groupId) return false;
  if (!isExplicitAdmin(group.admins, from)) return false;
  return verifyAdminDelete({ gid: group.groupId, tid: ctrl.tid, at: ctrl.at, adminId: from }, { apk: ctrl.apk, asig: ctrl.asig }, knownKeyHex);
}

/** An admin's signing key is pinned on first sight: a later hello (group-key authenticated only) may not replace it. */
export function isBlockedAdminKeyChange(
  keyOnFile: string | undefined | null,
  incomingKey: string | undefined | null,
  memberId: number,
  groups: ReadonlyArray<{ admins?: number[] }>
): boolean {
  if (!keyOnFile || !incomingKey || keyOnFile.toLowerCase() === incomingKey.toLowerCase()) return false;
  return groups.some((g) => isExplicitAdmin(g.admins, memberId));
}
