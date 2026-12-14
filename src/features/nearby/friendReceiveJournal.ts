import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@/crypto/bytes';
import { canonicalBindingAd, type Fdm3Envelope, type PartyIdentity, type RandomBytes } from '@/crypto/friendRatchet';
import { dmOpen, dmSeal, type DmSealed } from '@/mesh/DirectCrypto';
import { DM_MAX_AGE_MS } from './nearbyFriendsPolicy';

export const MAX_PENDING_RECEIVES = 64;
export const MAX_PENDING_RECEIVES_PER_PEER = 16;
const MAX_COMPLETED_RECEIVES = 2000;

export interface ReceiveContext {
  id: string;
  sentAt: number;
  keep: (plaintext: string) => boolean;
}

export interface ReceiveJournalEntry {
  id: string;
  digest: string;
  scope: string;
  sentAt: number;
  receivedAt: number;
  /** Present until the chat, deduplication marker and receipt intent are durable. */
  sealed?: DmSealed;
}

export type ReceiveJournal = Record<string, ReceiveJournalEntry>;
export interface ReceiveDelivery {
  key: string;
  scope: string;
  receivedAt: number;
  durable: Promise<boolean>;
}

const hash = (value: string): string => bytesToHex(sha256(utf8ToBytes(value)));

export function friendReceiveScope(me: PartyIdentity, peer: PartyIdentity): string {
  // The two directional scopes differ even though the ratchet's AAD is symmetric.
  return hash(JSON.stringify([me.userId,canonicalBindingAd(me,peer)]));
}

export function receiveJournalAddress(me: PartyIdentity, peer: PartyIdentity, env: Fdm3Envelope) {
  const scope = friendReceiveScope(me,peer);
  const x = env.x;
  const generation = x && 'g' in x ? x.g : undefined;
  const key = hash(JSON.stringify([scope,env.v,env.dh,env.n,env.pn,env.nonce,env.ct,x?.ek,x?.sid,generation]));
  return {scope,key};
}

function localKey(myPriv: Uint8Array, key: string, entry: ReceiveJournalEntry): Uint8Array {
  // A local-only purpose key. No peer knows this input, and it is independent of the E2EE message keys.
  const info = JSON.stringify(['smartpath-fdm3-receive-journal-v1',key,entry.scope,entry.id,entry.sentAt,entry.receivedAt,entry.digest]);
  return hkdf(sha256,myPriv,undefined,utf8ToBytes(info),32);
}

export function readJournalText(myPriv: Uint8Array, key: string, entry: ReceiveJournalEntry): string | null {
  if (entry.sealed?.v !== 2) return null;
  const secret = localKey(myPriv,key,entry);
  try { return dmOpen(entry.sealed,secret); } finally { secret.fill(0); }
}

export function reserveJournalText(journal: ReceiveJournal, myPriv: Uint8Array, key: string, scope: string, digest: string,
    incoming: ReceiveContext, plaintext: string, now: number, random: RandomBytes): boolean {
  let pending = 0;
  let peerPending = 0;
  for (const [entryKey,entry] of Object.entries(journal)) {
    if (now - entry.sentAt > DM_MAX_AGE_MS) {
      delete journal[entryKey];
    } else if (entry.sealed) {
      pending++;
      if (entry.scope === scope) peerPending++;
    }
  }
  // No eviction of an eligible pending message, and no ratchet advancement for a new message that cannot be retained.
  if (pending >= MAX_PENDING_RECEIVES || peerPending >= MAX_PENDING_RECEIVES_PER_PEER) return false;
  const entry: ReceiveJournalEntry = {id:incoming.id,scope,digest,sentAt:incoming.sentAt,receivedAt:now};
  const secret = localKey(myPriv,key,entry);
  try {
    entry.sealed = dmSeal(plaintext,secret,random(12));
    journal[key] = entry;
    return true;
  } finally { secret.fill(0); }
}

export function completeJournalText(journal: ReceiveJournal, key: string): boolean {
  const entry = journal[key];
  if (!entry?.sealed) return false;
  // Keep the original frame/identity binding, without the content or key, for receipt replays.
  delete entry.sealed;
  const completed = Object.entries(journal).filter(([,value]) => !value.sealed);
  if (completed.length > MAX_COMPLETED_RECEIVES) {
    completed.sort(([,a],[,b]) => a.receivedAt - b.receivedAt);
    for (const [old] of completed.slice(0,completed.length - MAX_COMPLETED_RECEIVES)) delete journal[old];
  }
  return true;
}

export function hasJournaledDigest(journal: ReceiveJournal, scope: string, digest: string): boolean {
  return Object.values(journal).some(entry => entry.scope === scope && entry.digest === digest);
}
