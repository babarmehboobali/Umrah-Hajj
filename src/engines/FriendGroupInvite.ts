/**
 * 1.4.0 / 11.9.0 "Add members" from friends (WhatsApp style).
 *
 * The group creator / an admin ticks verified friends; each gets the group's join link as an end-to-end encrypted
 * friend message through the normal friend outbox (sealed, retried until the friend's receipt arrives, any transport).
 * The message ends with an invisible marker. A 1.4.0 / 11.9.0 phone sees the marker plus a valid join link coming from a
 * verified friend session and adds the group by itself, with a "You were added to <group> by <name>" line and a Leave
 * button. A 1.3.0 / 11.8.0 phone shows the same message as a normal readable invite (link + store link): it can still
 * join by tapping the link, so nothing breaks. Strangers (nearby, bitchat, Nostr) can never send this: it only travels
 * inside a friend chat session. The wire format of friend messages is unchanged.
 */
import { isReservedGroupKey } from '@/features/nearby/nearbyPolicy';
import { isUserGroupAdmin, useMeshStore } from '@/store/useMeshStore';
import type { MeshGroup } from '@/types';

export const GROUP_INVITE_MARK = '\u2063\u2062\u2063\u2062\u2063';
const LINK_RE = /[a-z][a-z0-9+.-]*:\/\/join\?[^\s\u2062\u2063]+/i;

export function withGroupInviteMark(message: string): string {
  return message.includes(GROUP_INVITE_MARK) ? message : `${message}\n${GROUP_INVITE_MARK}`;
}

export interface GroupInviteInfo {
  room: string;
  key: string;
  name: string;
  link: string;
}

/** Pure + synchronous: the invite carried by a friend message, or null (no marker, no link, reserved/odd key). */
export function parseGroupInviteText(text: string): GroupInviteInfo | null {
  if (typeof text !== 'string' || !text.includes(GROUP_INVITE_MARK)) return null;
  const m = LINK_RE.exec(text);
  if (!m) return null;
  try {
    const link = m[0];
    const q = new URLSearchParams(link.slice(link.indexOf('?') + 1));
    const room = q.get('room') ?? '';
    const key = q.get('k') ?? '';
    if (!room || room.length > 80 || !key || key.length < 16 || key.length > 128 || isReservedGroupKey(key)) return null;
    return { room, key, name: (q.get('name') || '').trim().slice(0, 60) || 'Group', link };
  } catch {
    return null;
  }
}

/** Only the group creator or an admin may add members. */
export function canAddMembers(group: MeshGroup | null | undefined, selfMemberId: number): boolean {
  return Boolean(group) && isUserGroupAdmin(group, selfMemberId);
}

/** A friend is invitable when it is a stored, verified friend (has a user id and key); bitchat / Nostr peers never are. */
export function isInvitableFriend(f: { userId?: string; ed25519PublicKeyHex?: string } | null | undefined): boolean {
  return Boolean(f && typeof f.userId === 'string' && f.userId.length > 0 && typeof f.ed25519PublicKeyHex === 'string' && f.ed25519PublicKeyHex.length >= 32);
}

export type JoinFromFriendResult = 'joined' | 'known' | 'failed';

/** Adds the group on this phone (idempotent). No other group is switched away from unless this phone had none. */
export async function joinGroupFromFriend(info: GroupInviteInfo, nowMs: number = Date.now()): Promise<JoinFromFriendResult> {
  try {
    const mesh = useMeshStore.getState();
    if (mesh.groups.some((g) => g.groupId === info.room)) return 'known';
    const { zeroTrustSecurity } = await import('@/engines/ZeroTrustSecurity');
    const group = await zeroTrustSecurity.decodeDeepLinkInvite(info.link);
    if (!group) return 'failed';
    const session = await import('@/engines/MeshSession');
    const joined = session.withJoinMethod(group, 'invite', nowMs);
    if (useMeshStore.getState().groups.length === 0) {
      await session.startMeshSession(joined);
    } else {
      const { secureKeyVault } = await import('@/engines/SecureKeyVault');
      await secureKeyVault.saveGroupKey(joined.groupKeyBase64, joined.groupId);
      useMeshStore.getState().upsertGroup(joined, false);
    }
    return 'joined';
  } catch {
    return 'failed';
  }
}
