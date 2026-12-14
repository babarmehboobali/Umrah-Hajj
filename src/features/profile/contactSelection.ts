import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { keyFingerprint } from '@/features/profile/personProfile';
import { friendThreadId } from '@/features/nearby/friendThreads';

const HEX_KEY = /^[a-f0-9]{64}$/;
const HEX_SIG = /^[a-f0-9]{128}$/;
const PREFIX = 'SmartPath-contact-v1:';
const LIFETIME = 30 * 60_000;

export interface GroupContact {
  group: string;
  member: number;
  rosterKey: string;
}
interface AccountContact {
  userId: string;
  ed25519PublicKeyHex: string;
  displayName: string;
}
export interface ConfirmedContact extends GroupContact {
  accountKey: string;
}

export function contactLabel(label: string, key?: string | null): string {
  const fingerprint = keyFingerprint(key);
  return [label, fingerprint?.slice(0,14)].filter(Boolean).join(' · ');
}

function contactPayload(row: GroupContact, accountKey: string, issued: number): string {
  return PREFIX + JSON.stringify([row.group,row.member,row.rosterKey,accountKey,issued]);
}

/** Shared only by the user from group info. Both existing keys sign the same scoped assertion. */
export function makeContactProof(row: GroupContact, accountKey: string, at: number,
  signAccount: (payload: string) => string | null, rosterSeed: Uint8Array): string | null {
  if (!HEX_KEY.test(row.rosterKey) || !HEX_KEY.test(accountKey) ||
      bytesToHex(ed25519.getPublicKey(rosterSeed)) !== row.rosterKey) return null;
  const payload = contactPayload(row,accountKey,at);
  const accountSignature = signAccount(payload);
  if (!accountSignature) return null;
  const rosterSignature = bytesToHex(ed25519.sign(utf8ToBytes(payload),rosterSeed));
  return payload + '.' + accountSignature + '.' + rosterSignature;
}

export function verifyContactProof(raw: string, expected: GroupContact, at: number): ConfirmedContact | null {
  const text = raw.trim();
  if (text.length > 600 || !text.startsWith(PREFIX)) return null;
  const rosterSignature = text.slice(-128);
  const accountSignature = text.slice(-257,-129);
  const payload = text.slice(0,-258);
  if (text.at(-129) !== '.' || text.at(-258) !== '.' || !HEX_SIG.test(accountSignature) || !HEX_SIG.test(rosterSignature)) return null;
  try {
    const fields: unknown = JSON.parse(payload.slice(PREFIX.length));
    if (!Array.isArray(fields) || fields.length !== 5) return null;
    const [group,member,rosterKey,accountKey,issued] = fields;
    if (group !== expected.group || member !== expected.member || rosterKey !== expected.rosterKey ||
        !HEX_KEY.test(rosterKey) || typeof accountKey !== 'string' || !HEX_KEY.test(accountKey) ||
        !Number.isSafeInteger(issued) || at < issued - 60_000 || at - issued > LIFETIME ||
        payload !== contactPayload(expected,accountKey,issued)) return null;
    const message = utf8ToBytes(payload);
    if (!ed25519.verify(hexToBytes(rosterSignature),message,hexToBytes(rosterKey)) ||
        !ed25519.verify(hexToBytes(accountSignature),message,hexToBytes(accountKey))) return null;
    return {...expected,accountKey};
  } catch {
    return null;
  }
}

export function contactSlot(row: GroupContact): string {
  return JSON.stringify([row.group,row.member,row.rosterKey]);
}

/** Only the exact current account key can reopen the existing thread. Ambiguous aliases fail closed. */
export function matchedContact<T extends AccountContact>(row: GroupContact | null, saved: ConfirmedContact | undefined,
  friends: readonly T[]): { friend: T; threadId: string } | null {
  if (!row || !saved || contactSlot(row) !== contactSlot(saved) || !HEX_KEY.test(saved.accountKey)) return null;
  const matches = friends.filter(f => f.ed25519PublicKeyHex.toLowerCase() === saved.accountKey);
  if (matches.length !== 1) return null;
  const friend = matches[0]!;
  if (friends.some(f => f !== friend && f.userId === friend.userId)) return null;
  return { friend, threadId:friendThreadId(friend.userId) };
}
