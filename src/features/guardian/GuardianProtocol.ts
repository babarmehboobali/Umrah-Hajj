import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import type { RosterState } from '@/engines/RosterLog';
import type { RosterSigner } from '@/engines/RosterSyncBridge';

export const GUARDIAN_TTL_MS = 5 * 60_000;
export const GUARDIAN_RECORD_LIMIT = 64;
export const GUARDIAN_STATUSES = ['confirmed_safe', 'assistance_requested', 'session_ended'] as const;
export const GUARDIAN_ACTIONS = ['help', 'safe', 'separated', 'medical', 'directions', 'lost_contact'] as const;
export type GuardianKind = typeof GUARDIAN_STATUSES[number] | typeof GUARDIAN_ACTIONS[number];
type PacketType = 'probe' | 'binding' | 'event' | 'receipt';
type Unsigned = {
  v: 1; type: PacketType; group: string; epoch: string; from: string; to: string; member: string;
  id: string; issued: number; expires: number; seq: number; kind: GuardianKind | null; reply: string | null;
};
export type GuardianPacket = Unsigned & { accountSig: string; memberSig: string };
export type GuardianRecord = { packet: GuardianPacket; peer: number; peerMember: string; mine: boolean; confirmed?: boolean };

const key = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const sig = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{128}$/.test(value);
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
export const guardianStatus = (kind: unknown): kind is typeof GUARDIAN_STATUSES[number] =>
  GUARDIAN_STATUSES.some(value => value === kind);
export const guardianAction = (kind: unknown): kind is typeof GUARDIAN_ACTIONS[number] =>
  GUARDIAN_ACTIONS.some(value => value === kind);
const hash = (value: string) => bytesToHex(sha256(utf8ToBytes(value)));

export function guardianEpoch(group: string, roster: RosterState | undefined): string | null {
  if (!roster || roster.gid !== group || roster.acceptedEvents.length === 0 ||
      roster.acceptedEvents.length > 512 || roster.acceptedEvents.length !== roster.ver ||
      roster.acceptedEvents[0]?.type !== 'create' ||
      roster.acceptedEvents.some((event, index) => event.ver !== index + 1)) return null;
  return hash(JSON.stringify(['smartpath-guardian-roster-v1', group, roster.acceptedEvents.map(event => event.sig)]));
}

function canonical(event: Unsigned): string {
  return JSON.stringify(['smartpath-guardian-v1', event.v, event.type, event.group, event.epoch, event.from, event.to,
    event.member, event.id, event.issued, event.expires, event.seq, event.kind, event.reply]);
}

export const guardianDigest = (packet: GuardianPacket): string =>
  hash(JSON.stringify([canonical(packet), packet.accountSig, packet.memberSig]));

function parsePacket(value: unknown, now: number): GuardianPacket | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 15) return null;
  const p = value as GuardianPacket;
  if (p.v !== 1 || !identifier(p.group) || !identifier(p.id) || !key(p.epoch) || !key(p.from) || !key(p.to) || p.from === p.to ||
      !key(p.member) || !sig(p.accountSig) || !sig(p.memberSig) || !Number.isSafeInteger(p.issued) ||
      !Number.isSafeInteger(p.expires) || p.issued > now + 30_000 || p.expires <= now ||
      p.expires <= p.issued || p.expires - p.issued > GUARDIAN_TTL_MS || !Number.isSafeInteger(p.seq)) return null;
  switch (p.type) {
    case 'event': return p.seq > 0 && p.reply === null && (guardianStatus(p.kind) || guardianAction(p.kind)) ? p : null;
    case 'probe': return p.seq === 0 && p.reply === null && p.kind === null ? p : null;
    case 'binding':
    case 'receipt': return p.seq === 0 && key(p.reply) && p.kind === null ? p : null;
    default: return null;
  }
}

export function signGuardian(input: Omit<Unsigned, 'v' | 'member'>, roster: RosterSigner,
  sign: (value: string) => string | null): GuardianPacket | null {
  const unsigned: Unsigned = { ...input, v: 1, member: roster.publicKeyHex };
  const value = canonical(unsigned);
  const accountSig = sign(value);
  if (!accountSig || !key(roster.publicKeyHex)) return null;
  const memberSig = bytesToHex(ed25519.sign(utf8ToBytes(value), hexToBytes(roster.privateKeyHex)));
  return parsePacket({ ...unsigned, accountSig, memberSig }, input.issued);
}

export function verifyGuardian(value: unknown, group: string, roster: RosterState | undefined, from: string, to: string,
  now: number, verifyAccount: (data: string, signature: string, key: string) => boolean): GuardianPacket | null {
  const packet = parsePacket(value, now);
  if (!packet || packet.group !== group || packet.from !== from || packet.to !== to ||
      packet.epoch !== guardianEpoch(group, roster) || !roster?.members[packet.member]) return null;
  try {
    const payload = canonical(packet);
    return verifyAccount(payload, packet.accountSig, from) &&
      ed25519.verify(hexToBytes(packet.memberSig), utf8ToBytes(payload), hexToBytes(packet.member)) ? packet : null;
  } catch {
    return null;
  }
}

/** Retain exact duplicates for receipts and refuse conflicting IDs or sequences in the authenticated stream. */
export function admitGuardian(records: readonly GuardianRecord[], row: GuardianRecord, now: number): GuardianRecord[] | null {
  const p = row.packet;
  const active = records.filter(record => record.packet.expires > now);
  const existing = active.find(({ packet: old }) => old.from === p.from && old.group === p.group &&
    (old.id === p.id || (old.epoch === p.epoch && old.to === p.to && old.seq === p.seq)));
  if (existing) return guardianDigest(existing.packet) === guardianDigest(p) ? active : null;
  const emergency = guardianAction(p.kind);
  const traffic = active.filter(record => guardianAction(record.packet.kind) === emergency);
  const streamLoad = traffic.filter(record => record.packet.group === p.group && record.packet.from === p.from &&
    record.packet.to === p.to).length;
  const trafficLimit = emergency ? 16 : GUARDIAN_RECORD_LIMIT - 16;
  return traffic.length < trafficLimit && streamLoad < (emergency ? 2 : 8) ? [...active, row] : null;
}
