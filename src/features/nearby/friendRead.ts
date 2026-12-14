import type { FriendChatMessage } from './nearbyFriendsPolicy';

export function canAcknowledgeRead(m: FriendChatMessage): boolean {
  return !m.mine && m.fs === true && m.requestsRead === true && !m.sys && !m.del && !m.ed &&
    /^[a-zA-Z0-9_-]{1,64}$/.test(m.id);
}

export function showRead(m: FriendChatMessage): boolean {
  return m.mine && m.fs === true && m.st === 'delivered' && m.readByPeer === true && !m.del && !m.sys && !m.ed;
}

/** Delivery and read controls may arrive out of order. Never advance the outbox or delivery state here. */
export function applyPrivateReads(rows: FriendChatMessage[], ids: readonly string[]): FriendChatMessage[] {
  const requested = new Set(ids);
  let changed = false;
  const out = rows.map(m => {
    if (!m.mine || !m.fs || !m.requestsRead || m.sys || m.del || m.ed || m.readByPeer || !requested.has(m.id)) return m;
    changed = true;
    return { ...m, readByPeer: true };
  });
  return changed ? out : rows;
}
