/**
 * 1.4.0 / 11.9.0 (t612u): WhatsApp-style person profile - PURE helpers (unit-tested, no React Native).
 * One screen for every place a person can be tapped: chat header, group message sender, group member list, Nearby list,
 * Friends list, Requests. This file decides what the screen shows and which buttons it offers.
 */
import { sha256 } from '@noble/hashes/sha256';
import { safetyNumber as fieldSafetyNumber } from '@/features/field/fieldSuite';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';

export type PersonRef =
  | { kind: 'member'; memberId: number; groupId?: string }
  | { kind: 'friend'; userId: string }
  | { kind: 'nearby'; nearbyId: number };

/** Group membership and private friend contact identities have no shared authenticated identifier. */
export function friendUserIdForPerson(ref: PersonRef | null, nearbyFriendUserId?: string): string | undefined {
  if (ref?.kind === 'friend') return ref.userId;
  if (ref?.kind === 'nearby') return nearbyFriendUserId;
  return undefined;
}

export const PERSON_PROFILE_PATH = '/(modals)/person-profile';

/** Route params for the profile screen (all strings: expo-router params). */
export function personRoute(ref: PersonRef): { pathname: string; params: Record<string, string> } {
  if (ref.kind === 'member') return { pathname: PERSON_PROFILE_PATH, params: { kind: 'member', id: String(ref.memberId), ...(ref.groupId ? { groupId: ref.groupId } : {}) } };
  if (ref.kind === 'friend') return { pathname: PERSON_PROFILE_PATH, params: { kind: 'friend', id: ref.userId } };
  return { pathname: PERSON_PROFILE_PATH, params: { kind: 'nearby', id: String(ref.nearbyId) } };
}

/** Inverse of personRoute; null when the params are not a valid reference. */
export function parsePersonRef(params: { kind?: string; id?: string; groupId?: string }): PersonRef | null {
  const id = (params.id ?? '').trim();
  if (!id) return null;
  if (params.kind === 'member') {
    const n = Number(id);
    return Number.isInteger(n) && n > 0 ? { kind: 'member', memberId: n, ...(params.groupId ? { groupId: params.groupId } : {}) } : null;
  }
  if (params.kind === 'friend') return id.length <= 64 ? { kind: 'friend', userId: id } : null;
  if (params.kind === 'nearby') {
    const n = Number(id);
    return Number.isInteger(n) && n > 0 ? { kind: 'nearby', nearbyId: n } : null;
  }
  return null;
}

/**
 * Safety number shown on the profile: the SAME 30 digits the private friend chat shows (features/field/fieldSuite), so the
 * two screens never disagree. Same on both phones (the two identities are sorted). `id` = user id for friends, a stable
 * `member-<id>` label for group members who are not friends (their roster signing key is used).
 */
export function safetyNumberFor(a: { id: string; keyHex: string | undefined | null }, b: { id: string; keyHex: string | undefined | null }): string | null {
  const ok = (k: string | undefined | null): k is string => typeof k === 'string' && /^[0-9a-f]{64}$/i.test(k);
  if (!ok(a.keyHex) || !ok(b.keyHex)) return null;
  return fieldSafetyNumber({ userId: a.id, ed25519Hex: a.keyHex }, { userId: b.id, ed25519Hex: b.keyHex });
}

/** Short, speakable fingerprint of a single key (shown when only the other person's key is known). */
export function keyFingerprint(keyHex: string | undefined | null): string | null {
  if (typeof keyHex !== 'string' || !/^[0-9a-f]{64}$/i.test(keyHex)) return null;
  const h = bytesToHex(sha256(hexToBytes(keyHex.toLowerCase()))).slice(0, 32).toUpperCase();
  return h.match(/.{4}/g)!.join(' ');
}

export type PresenceKind = 'nearby' | 'recent' | 'offline' | 'unknown';

/** Online / nearby / last seen from the freshest evidence we have. */
export function presenceOf(lastHeardMs: number | null | undefined, nowMs: number, linkedNow: boolean): { kind: PresenceKind; ageMs: number } {
  if (linkedNow) return { kind: 'nearby', ageMs: 0 };
  if (!lastHeardMs || lastHeardMs <= 0) return { kind: 'unknown', ageMs: Infinity };
  const age = Math.max(0, nowMs - lastHeardMs);
  if (age < 95_000) return { kind: 'nearby', ageMs: age };
  if (age < 15 * 60_000) return { kind: 'recent', ageMs: age };
  return { kind: 'offline', ageMs: age };
}

export interface GroupLite {
  groupId: string;
  groupName: string;
  admins?: number[];
}
export interface MessageLite {
  groupId?: string;
  senderId: number;
  toId?: number;
  type?: string;
}

/**
 * Groups this person shares with me, from what this phone knows: the group's admin list and the senders seen in the
 * group's chat (the phone keeps no full member list for groups that are not active).
 */
export function groupsInCommon(memberId: number, groups: readonly GroupLite[], messages: readonly MessageLite[], activePeerIds: readonly number[] = [], activeGroupId?: string | null): GroupLite[] {
  const seen = new Set<string>();
  for (const m of messages) if (m.groupId && m.senderId === memberId && m.type !== 'system') seen.add(m.groupId);
  const active = new Set(activePeerIds);
  return groups.filter((g) => !g.groupId.startsWith('solo:') && (seen.has(g.groupId) || (g.admins ?? []).includes(memberId) || (g.groupId === activeGroupId && active.has(memberId))));
}

export type ProfileAction =
  | 'message'
  | 'addFriend'
  | 'friends'
  | 'unblock'
  | 'block'
  | 'mute'
  | 'unmute'
  | 'report'
  | 'makeAdmin'
  | 'removeAdmin'
  | 'removeFromGroup';

export interface ActionInput {
  kind: PersonRef['kind'];
  isSelf: boolean;
  isFriend: boolean;
  blocked: boolean;
  muted: boolean;
  /** I am an admin of the group this profile was opened from (member profiles only). */
  viewerIsGroupAdmin: boolean;
  targetIsAdmin: boolean;
  fromGroup: boolean;
}

/** Ordered buttons for the profile screen. Admin tools only for admins looking at a member of that group. */
export function profileActions(i: ActionInput): ProfileAction[] {
  if (i.isSelf) return [];
  const out: ProfileAction[] = ['message', i.isFriend ? 'friends' : 'addFriend'];
  out.push(i.muted ? 'unmute' : 'mute');
  out.push(i.blocked ? 'unblock' : 'block');
  out.push('report');
  if (i.kind === 'member' && i.fromGroup && i.viewerIsGroupAdmin) {
    out.push(i.targetIsAdmin ? 'removeAdmin' : 'makeAdmin');
    out.push('removeFromGroup');
  }
  return out;
}

/** The thread id used for mute: friend DMs use the friend thread id, group DMs the group DM id. */
export function muteThreadId(ref: PersonRef, friendThreadId: string | null, groupDmId: string | null): string | null {
  if (ref.kind === 'friend') return friendThreadId;
  if (ref.kind === 'member') return groupDmId;
  return null;
}

/**
 * §99 step 3 round 2 (device, honesty): presence for the person profile. "Nearby" needs a radio hearing (radioLastMs:
 * MemberInfo.radioMs, a live People-nearby row) or a live radio link; a peer heard only through the internet bridge is
 * 'internet' while live, and its later "last seen" says nearby only when that last hearing was a radio one (same rule
 * as the Connection status friend line, R5).
 */
export type ProfilePresenceKind = 'nearby' | 'internet' | 'recent' | 'offline' | 'unknown';
/**
 * `internetLastMs` (round 2 review, person-profile.tsx:146): when given, 'internet' needs a recent hearing that really
 * came over the internet bridge. A hearing of unknown transport (a friend's last-seen stamp, a QR add in person) is
 * neither 'nearby' nor 'internet': it is reported as 'recent'.
 */
export function profilePresence(e: { lastHeardMs: number | null | undefined; radioLastMs: number | null | undefined; nowMs: number; linkedNow: boolean; internetLastMs?: number | null }): { kind: ProfilePresenceKind; ageMs: number; byRadio: boolean } {
  if (e.linkedNow) return { kind: 'nearby', ageMs: 0, byRadio: true };
  const last = e.lastHeardMs && e.lastHeardMs > 0 ? e.lastHeardMs : 0;
  const radio = e.radioLastMs && e.radioLastMs > 0 ? e.radioLastMs : 0;
  if (!last && !radio) return { kind: 'unknown', ageMs: Infinity, byRadio: false };
  const heard = Math.max(last, radio);
  const age = Math.max(0, e.nowMs - heard);
  const byRadio = radio > 0 && radio >= heard - 30_000;
  if (age < 95_000) {
    if (byRadio) return { kind: 'nearby', ageMs: age, byRadio };
    if (e.internetLastMs === undefined) return { kind: 'internet', ageMs: age, byRadio };
    const net = e.internetLastMs && e.internetLastMs > 0 ? e.internetLastMs : 0;
    return { kind: net > 0 && net >= heard - 30_000 ? 'internet' : 'recent', ageMs: age, byRadio };
  }
  return { kind: age < 15 * 60_000 ? 'recent' : 'offline', ageMs: age, byRadio };
}
