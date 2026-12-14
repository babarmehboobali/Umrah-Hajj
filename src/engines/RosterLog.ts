import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { secureRandomBytes } from '@/polyfills';
import type { GroupRole } from './RoleMapper';

export type RosterEventType =
  | 'create'
  | 'add'
  | 'remove'
  | 'leave'
  | 'promote'
  | 'demote'
  | 'rename'
  | 'photo'
  | 'rotate';

export interface RosterEvent {
  gid: string;
  ver: number;
  type: RosterEventType;
  /** Hex-encoded Ed25519 public key of event signer */
  actor: string;
  /** Hex-encoded Ed25519 public key of target member (where applicable) */
  subject?: string;
  /** Optional group name, member display name, or role */
  name?: string;
  role?: GroupRole;
  /** SHA-256 hex digest of group/member photo */
  photoHash?: string;
  /** Key version incremented on 'rotate' events */
  keyVer?: number;
  /** Sealed group key placeholder per recipient pubkey */
  sealedKeys?: Record<string, string>;
  ts: number;
  /** Hex-encoded Ed25519 signature over canonical event payload */
  sig: string;
}

export interface RosterMemberState {
  pubKey: string;
  role: GroupRole;
  name?: string;
  photoHash?: string;
  joinedVer: number;
}

export interface KeyOverlapWindow {
  previousKeyVer: number;
  activeKeyVer: number;
  expiresAtMs: number;
}

export interface RosterState {
  gid: string;
  ver: number;
  name: string;
  photoHash?: string;
  keyVer: number;
  overlapWindow: KeyOverlapWindow | null;
  members: Record<string, RosterMemberState>;
  acceptedEvents: RosterEvent[];
  rejectedEvents: Array<{ event: RosterEvent; reason: string }>;
}

/** 10-minute overlap window during which previous group key remains accepted */
export const KEY_OVERLAP_WINDOW_MS = 10 * 60 * 1000;

export function generateRosterKeyPair(): { privateKeyHex: string; publicKeyHex: string } {
  // v11.2.0 hotfix: explicit native CSPRNG seed — never rely on Hermes' (absent) globalThis.crypto.
  const priv = secureRandomBytes(32);
  const pub = ed25519.getPublicKey(priv);
  return {
    privateKeyHex: bytesToHex(priv),
    publicKeyHex: bytesToHex(pub),
  };
}

export function canonicalRosterPayload(
  event: Omit<RosterEvent, 'sig'>
): Uint8Array {
  const sortedSealed = event.sealedKeys
    ? Object.keys(event.sealedKeys)
        .sort()
        .reduce<Record<string, string>>((acc, k) => {
          const val = event.sealedKeys?.[k];
          if (val !== undefined) acc[k] = val;
          return acc;
        }, {})
    : undefined;

  const canonicalObj = {
    gid: event.gid,
    ver: event.ver,
    type: event.type,
    actor: event.actor,
    subject: event.subject ?? null,
    name: event.name ?? null,
    role: event.role ?? null,
    photoHash: event.photoHash ?? null,
    keyVer: event.keyVer ?? null,
    sealedKeys: sortedSealed ?? null,
    ts: event.ts,
  };
  const digest = sha256(utf8ToBytes(JSON.stringify(canonicalObj)));
  return digest;
}

export function signRosterEvent(
  unsignedEvent: Omit<RosterEvent, 'sig'>,
  privateKeyHex: string
): RosterEvent {
  const msg = canonicalRosterPayload(unsignedEvent);
  const sigBytes = ed25519.sign(msg, hexToBytes(privateKeyHex));
  return {
    ...unsignedEvent,
    sig: bytesToHex(sigBytes),
  };
}

export function verifyRosterEventSignature(event: RosterEvent): boolean {
  try {
    if (!event.sig || !event.actor) return false;
    const { sig, ...rest } = event;
    const msg = canonicalRosterPayload(rest);
    return ed25519.verify(hexToBytes(sig), msg, hexToBytes(event.actor));
  } catch {
    return false;
  }
}

function isAdminInState(state: RosterState, pubKey: string): boolean {
  const m = state.members[pubKey];
  if (!m) return false;
  return m.role === 'group_leader' || m.role === 'mutawwif';
}

/**
 * Deterministic conflict resolution for concurrent events at equal `ver`:
 * 1. `remove` beats `add` when targeting the same version slot.
 * 2. Otherwise, lower lexicographical `actor` hex public key wins.
 * The losing event is re-based to `ver = currentMaxVer + 2` (and must be re-signed by its actor
 * in real network usage; in deterministic log normalization we record the rebased slot).
 */
export function resolveVersionConflicts(events: RosterEvent[]): RosterEvent[] {
  if (events.length <= 1) return [...events];

  const byVer = new Map<number, RosterEvent[]>();
  for (const ev of events) {
    const bucket = byVer.get(ev.ver) ?? [];
    bucket.push(ev);
    byVer.set(ev.ver, bucket);
  }

  let maxVer = Math.max(...events.map((e) => e.ver));
  const resolved: RosterEvent[] = [];
  const sortedVers = Array.from(byVer.keys()).sort((a, b) => a - b);

  for (const v of sortedVers) {
    const bucket = byVer.get(v)!;
    if (bucket.length === 1) {
      if (bucket[0]) resolved.push(bucket[0]);
      continue;
    }

    bucket.sort((a, b) => {
      if (a.type === 'remove' && b.type === 'add') return -1;
      if (a.type === 'add' && b.type === 'remove') return 1;
      return a.actor.localeCompare(b.actor);
    });

    const winner = bucket[0];
    if (!winner) continue;
    resolved.push(winner);

    for (let i = 1; i < bucket.length; i++) {
      const loser = bucket[i];
      if (!loser) continue;
      const rebasedVer = maxVer + 2;
      maxVer = rebasedVer;
      resolved.push({
        ...loser,
        ver: rebasedVer,
      });
    }
  }

  return resolved.sort((a, b) => a.ver - b.ver);
}

/**
 * Replays signed roster events in `ver` order and returns the authoritative group state.
 */
export function replayRosterLog(
  gid: string,
  rawEvents: RosterEvent[],
  signersForRebase?: Record<string, string>
): RosterState {
  const state: RosterState = {
    gid,
    ver: 0,
    name: '',
    keyVer: 1,
    overlapWindow: null,
    members: {},
    acceptedEvents: [],
    rejectedEvents: [],
  };

  const validGidEvents = rawEvents.filter((e) => e.gid === gid);
  const ordered = resolveVersionConflicts(validGidEvents);

  for (const candidate of ordered) {
    let ev = candidate;
    // If conflict resolution rebased an event and a test/local signer key was supplied, re-sign
    const signer = signersForRebase?.[ev.actor];
    if (signer && !verifyRosterEventSignature(ev)) {
      const { sig: _ignored, ...rest } = ev;
      ev = signRosterEvent(rest, signer);
    }

    if (!verifyRosterEventSignature(ev)) {
      state.rejectedEvents.push({ event: ev, reason: 'invalid_signature' });
      continue;
    }

    if (ev.type === 'create') {
      if (state.ver !== 0 || ev.ver !== 1) {
        state.rejectedEvents.push({ event: ev, reason: 'invalid_create_version' });
        continue;
      }
      state.ver = 1;
      state.name = ev.name ?? 'Umrah Group';
      state.photoHash = ev.photoHash;
      state.keyVer = ev.keyVer ?? 1;
      state.members[ev.actor] = {
        pubKey: ev.actor,
        role: ev.role ?? 'group_leader',
        name: ev.name,
        joinedVer: 1,
      };
      state.acceptedEvents.push(ev);
      continue;
    }

    if (state.ver === 0) {
      state.rejectedEvents.push({ event: ev, reason: 'missing_create_event' });
      continue;
    }

    if (ev.ver <= state.ver) {
      state.rejectedEvents.push({ event: ev, reason: 'stale_version' });
      continue;
    }

    // Authorization check against state at ver - 1
    if (ev.type === 'leave') {
      const subjectKey = ev.subject ?? ev.actor;
      if (ev.actor !== subjectKey || !state.members[ev.actor]) {
        state.rejectedEvents.push({ event: ev, reason: 'unauthorized_leave' });
        continue;
      }
      delete state.members[ev.actor];
      state.ver = ev.ver;
      state.acceptedEvents.push(ev);
      continue;
    }

    // All other mutations require admin signature under state at ver - 1
    if (!isAdminInState(state, ev.actor)) {
      state.rejectedEvents.push({ event: ev, reason: 'actor_not_admin' });
      continue;
    }

    switch (ev.type) {
      case 'add': {
        if (!ev.subject) {
          state.rejectedEvents.push({ event: ev, reason: 'missing_subject' });
          continue;
        }
        state.members[ev.subject] = {
          pubKey: ev.subject,
          role: ev.role ?? 'pilgrim',
          name: ev.name,
          photoHash: ev.photoHash,
          joinedVer: ev.ver,
        };
        break;
      }
      case 'remove': {
        if (!ev.subject || !state.members[ev.subject]) {
          state.rejectedEvents.push({ event: ev, reason: 'subject_not_in_roster' });
          continue;
        }
        delete state.members[ev.subject];
        break;
      }
      case 'promote': {
        if (!ev.subject || !state.members[ev.subject]) {
          state.rejectedEvents.push({ event: ev, reason: 'subject_not_in_roster' });
          continue;
        }
        {
          const cur = state.members[ev.subject]!;
          state.members[ev.subject] = { ...cur, role: ev.role ?? 'group_leader' };
        }
        break;
      }
      case 'demote': {
        if (!ev.subject || !state.members[ev.subject]) {
          state.rejectedEvents.push({ event: ev, reason: 'subject_not_in_roster' });
          continue;
        }
        {
          const cur = state.members[ev.subject]!;
          state.members[ev.subject] = { ...cur, role: ev.role ?? 'pilgrim' };
        }
        break;
      }
      case 'rename': {
        if (ev.subject && state.members[ev.subject]) {
          const cur = state.members[ev.subject]!;
          state.members[ev.subject] = { ...cur, name: ev.name ?? cur.name };
        } else if (ev.name) {
          state.name = ev.name;
        }
        break;
      }
      case 'photo': {
        if (ev.subject && state.members[ev.subject]) {
          const cur = state.members[ev.subject]!;
          state.members[ev.subject] = { ...cur, photoHash: ev.photoHash };
        } else {
          state.photoHash = ev.photoHash;
        }
        break;
      }
      case 'rotate': {
        const nextKeyVer = ev.keyVer ?? state.keyVer + 1;
        state.overlapWindow = {
          previousKeyVer: state.keyVer,
          activeKeyVer: nextKeyVer,
          expiresAtMs: ev.ts + KEY_OVERLAP_WINDOW_MS,
        };
        state.keyVer = nextKeyVer;
        break;
      }
    }

    state.ver = ev.ver;
    state.acceptedEvents.push(ev);
  }

  return state;
}

/**
 * Checks whether a packet encrypted/tagged with `packetKeyVer` is accepted under
 * current roster state, honoring the 10-minute rotation overlap window.
 */
export function isKeyVersionAccepted(
  state: RosterState,
  packetKeyVer: number,
  nowMs: number
): boolean {
  if (packetKeyVer === state.keyVer) return true;
  if (
    state.overlapWindow &&
    packetKeyVer === state.overlapWindow.previousKeyVer &&
    nowMs <= state.overlapWindow.expiresAtMs
  ) {
    return true;
  }
  return false;
}
