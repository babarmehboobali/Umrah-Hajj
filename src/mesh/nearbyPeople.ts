/**
 * 1.4.0 / 11.9.0 (t601u/t602u): "People near you" without a group. PURE (no React Native imports).
 * One list of every phone around that announced a name (presence ping) — the same radio source that drives the
 * "N phones" counter — each with the right action: Add friend (new) / Request sent (waiting) / Message (already a friend).
 * No shared group and no QR are needed; the friend handshake runs over the direct nearby link (and the bridge for acks).
 */
import { guestNick, type NearbyPerson, type SmartPathApp, PRESENCE_EXPIRE_MS } from '@/features/nearby/nearbyPolicy';
import { nearbyPersonName } from '@/features/nearby/nearbyFriendsPolicy';

export type NearbyPersonState = 'new' | 'requested' | 'friend';

export interface NearbyPersonRow {
  key: string;
  nearbyId: number;
  name: string;
  state: NearbyPersonState;
  friendUserId?: string;
  hops: number;
  app?: SmartPathApp;
  lastSeen: number;
}

export interface NearbyPeopleInput {
  people: Readonly<Record<string, NearbyPerson>>;
  blocked: readonly string[];
  /** anonymous nearby id -> friend userId (learned from verified friend traffic) */
  nearbyToUser: Readonly<Record<number, string>>;
  /** anonymous nearby ids we already sent a request to */
  requested: Readonly<Record<number, number>>;
  friends: readonly { userId: string; displayName: string }[];
  now: number;
}

export function nearbyIdOf(senderKey: string): number {
  return Number(senderKey.replace(/\D/g, '')) || 0;
}

/** Friends heard now first-class (Message), then new people, then requested; newest first inside each group. */
export function buildNearbyPeople(inp: NearbyPeopleInput): NearbyPersonRow[] {
  const blocked = new Set(inp.blocked);
  const byFriend = new Map<string, NearbyPersonRow>();
  const rows: NearbyPersonRow[] = [];
  for (const p of Object.values(inp.people)) {
    if (blocked.has(p.senderKey) || inp.now - p.lastSeen > PRESENCE_EXPIRE_MS || p.lastSeen > inp.now + 5_000) continue;
    const nid = nearbyIdOf(p.senderKey);
    if (!nid) continue;
    const uid = inp.nearbyToUser[nid];
    const friend = uid ? inp.friends.find((f) => f.userId === uid) : undefined;
    const row: NearbyPersonRow = {
      key: p.senderKey,
      nearbyId: nid,
      name: nearbyPersonName(p.nick, friend?.displayName, guestNick(nid)),
      state: friend ? 'friend' : inp.requested[nid] ? 'requested' : 'new',
      ...(friend ? { friendUserId: friend.userId } : {}),
      hops: p.hops,
      app: p.app,
      lastSeen: p.lastSeen,
    };
    if (friend) {
      // The same friend can be heard under an old and a new anonymous id (id rotation): keep the freshest.
      const prev = byFriend.get(friend.userId);
      if (prev && prev.lastSeen >= row.lastSeen) continue;
      if (prev) rows.splice(rows.indexOf(prev), 1);
      byFriend.set(friend.userId, row);
    }
    rows.push(row);
  }
  const rank = (r: NearbyPersonRow) => (r.state === 'new' ? 0 : r.state === 'friend' ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || b.lastSeen - a.lastSeen);
}

/** Phones the radio counts but that did not announce a name (hidden, other app, or not using names). */
export function unnamedCount(totalLive: number, named: number): number {
  return Math.max(0, totalLive - named);
}
