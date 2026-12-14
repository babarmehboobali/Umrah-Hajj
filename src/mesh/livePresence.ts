/**
 * 1.4.0 / 11.9.0 (t576u/t577u): "0 phones nearby" and no online dot while a friend sat next to the user and delivery
 * ticks came back. Cause: the count and the dot looked only at hellos of the ACTIVE GROUP. Now they are derived from every
 * live signal, from any transport: group hellos, any frame received recently (the original sender and the radio neighbour
 * that handed it over), verified friend traffic, live radio links and the internet bridge. PURE (no React Native imports).
 */
export const LIVE_WINDOW_MS = 60_000;

export interface Heard {
  at: number;
  /** 1 = heard directly from that phone. */
  hops: number;
  /** 'ble' | 'nearby' | 'lan_udp' | 'multipeer' | 'internet' | undefined */
  transport?: string;
  /** Stage 1 round 4: last hearing over a radio (any transport but the internet bridge), and last direct hearing. */
  radioAt?: number;
  directAt?: number;
}

/** Stage 1 round 4: "nearby" means heard over a radio (directly or through other phones), never the internet bridge. */
export function isRadioTransport(transport: string | undefined): boolean {
  return transport !== 'internet';
}

export type Reach = 'direct' | 'relay';

export function isFresh(h: Heard | undefined, now: number, windowMs: number = LIVE_WINDOW_MS): h is Heard {
  return !!h && h.at <= now + 5_000 && now - h.at <= windowMs;
}

/** Direct = radio link with no hop; relay = via other phones or the internet bridge. */
export function reachOf(h: Pick<Heard, 'hops' | 'transport'>): Reach {
  return h.hops > 1 || h.transport === 'internet' ? 'relay' : 'direct';
}

/** Immutable insert with pruning (older than `keepMs`) and a size cap (oldest dropped). */
export function putHeard<K extends string>(map: Record<K, Heard>, key: K, v: Heard, cap = 300, keepMs = 15 * 60_000): Record<K, Heard> {
  const next = {} as Record<K, Heard>;
  for (const k of Object.keys(map) as K[]) if (v.at - map[k].at <= keepMs) next[k] = map[k];
  const prev = next[key];
  const prevRadioAt = prev ? prev.radioAt ?? (isRadioTransport(prev.transport) ? prev.at : undefined) : undefined;
  const prevDirectAt = prev ? prev.directAt ?? (reachOf(prev) === 'direct' ? prev.at : undefined) : undefined;
  const radioAt = isRadioTransport(v.transport) ? v.at : prevRadioAt;
  const directAt = reachOf(v) === 'direct' ? v.at : prevDirectAt;
  const stamps = { ...(radioAt !== undefined ? { radioAt } : {}), ...(directAt !== undefined ? { directAt } : {}) };
  // A direct hearing is not downgraded to a relayed one within a minute of that DIRECT hearing (round 4: it used to be
  // measured from the last relayed one, so relayed hearings every < 60 s kept one old direct hearing alive for ever).
  next[key] =
    prev && reachOf(v) === 'relay' && prevDirectAt !== undefined && v.at - prevDirectAt < LIVE_WINDOW_MS
      ? { ...v, hops: prev.hops, transport: prev.transport, at: v.at, ...stamps }
      : { ...v, ...stamps };
  const keys = Object.keys(next) as K[];
  if (keys.length > cap) {
    keys.sort((a, b) => next[a].at - next[b].at);
    for (const k of keys.slice(0, keys.length - cap)) delete next[k];
  }
  return next;
}

export interface MemberLike {
  memberId: number;
  lastHeardMs: number;
  hops: number;
  transport?: string;
  /** Stage 1 round 4: last hearing over a radio (MeshProtocol.upsertMember). */
  radioMs?: number;
}

/** Group members count as nearby for this long after a radio hearing (MeshProtocol.IN_RANGE_MS). */
export const NEARBY_MEMBER_MS = 45_000;

/** Stage 1 round 4: heard over a radio within the window. A member heard only through the internet bridge is not nearby. */
export function heardByRadio(m: Pick<MemberLike, 'lastHeardMs' | 'transport' | 'radioMs'>, now: number, windowMs: number = NEARBY_MEMBER_MS): boolean {
  const at = m.radioMs ?? (isRadioTransport(m.transport) ? m.lastHeardMs : undefined);
  return at !== undefined && at > 0 && now - at <= windowMs;
}

/** Step 3 (R5): the members nearby right now by radio (not self), for every screen that says "in range" or "nearby". */
export function nearbyMembersByRadio<M extends MemberLike & { memberId: number }>(members: Readonly<Record<number, M>>, now: number, selfId: number): M[] {
  return Object.values(members).filter((m) => m.memberId !== selfId && heardByRadio(m, now));
}

function radioAtOf(h: Heard): number | undefined {
  return h.radioAt ?? (isRadioTransport(h.transport) ? h.at : undefined);
}

function radioFresh(h: Heard, now: number, windowMs: number): boolean {
  const at = h.radioAt ?? (isRadioTransport(h.transport) ? h.at : undefined);
  return at !== undefined && isFresh({ ...h, at }, now, windowMs);
}

export interface LiveSignals {
  now: number;
  selfId: number;
  members: Readonly<Record<number, MemberLike>>;
  /** Frames received recently, by the ORIGINAL sender id (any channel, any transport). */
  senders: Readonly<Record<string, Heard>>;
  /** Frames received recently, by the radio NEIGHBOUR that handed them over (peer id). */
  neighbours: Readonly<Record<string, Heard>>;
  /** Verified friend traffic by friend userId. */
  friendHeard: Readonly<Record<string, Heard>>;
  /** Anonymous Nearby sender id -> friend userId (learned from verified traffic). */
  nearbyToUser: Readonly<Record<number, string>>;
  /** Phones linked by radio right now (native link count). */
  radioLinks: number;
}

export interface FriendLike {
  userId: string;
  memberId: number;
  lastSeenMs?: number;
}

export interface FriendLive {
  online: boolean;
  /** null when offline. */
  reach: Reach | null;
  /** Last time any signal for this friend was seen (0 = never). */
  lastMs: number;
  /** Step 3 (R5): last RADIO hearing (0 = none known); "last seen nearby" only when it covers lastMs. */
  radioLastMs?: number;
  transport?: string;
}

/** A friend is online when ANY live signal exists. A direct signal always wins over a relayed one. */
export function friendLive(f: FriendLike, s: LiveSignals, windowMs: number = LIVE_WINDOW_MS): FriendLive {
  const cands: Heard[] = [];
  const m = s.members[f.memberId];
  if (m) {
    const radioAt = m.radioMs ?? (isRadioTransport(m.transport) ? m.lastHeardMs : undefined);
    cands.push({ at: m.lastHeardMs, hops: m.hops, transport: m.transport, ...(radioAt !== undefined ? { radioAt } : {}) });
  }
  const byFriend = s.friendHeard[f.userId];
  if (byFriend) cands.push(byFriend);
  // Original sender numbers also occur on anonymous frames. A recycled number cannot renew private reach.
  const fresh = cands.filter((h) => isFresh(h, s.now, windowMs));
  const newest = Math.max(f.lastSeenMs ?? 0, ...cands.map((h) => h.at), 0);
  const radioLastMs = Math.max(0, ...cands.map((h) => radioAtOf(h) ?? 0));
  if (fresh.length === 0) return { online: false, reach: null, lastMs: newest, radioLastMs };
  const direct = fresh.find((h) => reachOf(h) === 'direct');
  const best = direct ?? fresh[0]!;
  return { online: true, reach: reachOf(best), lastMs: newest, radioLastMs, transport: best.transport };
}

/**
 * Count stable group members and verified friend traffic.
 * Sender IDs can rotate and a single phone can use several transport endpoints.
 * Use the largest independently observed count because these sets can overlap.
 */
export function livePhoneCount(s: LiveSignals, windowMs: number = LIVE_WINDOW_MS): number {
  const groupMembers = nearbyMembersByRadio(s.members, s.now, s.selfId).length;
  const verifiedFriends = Object.values(s.friendHeard).filter((heard) => radioFresh(heard, s.now, windowMs)).length;
  return Math.max(groupMembers, verifiedFriends);
}

/** Which way the next message to this friend will go, for the chat subtitle ("over nearby" / "via internet"). */
export type PathLabel = 'nearby' | 'internet';
export function pathLabel(live: FriendLive, bridgeUsable: boolean): PathLabel {
  if (live.online && live.reach === 'direct') return 'nearby';
  if (bridgeUsable) return 'internet';
  return 'nearby';
}
