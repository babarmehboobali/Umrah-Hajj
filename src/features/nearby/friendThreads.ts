/**
 * 1.2.1 (t509u/t510u): friends get their own rows in Chats — PURE (unit-tested).
 *
 * Root cause of "added as friend but no chat until he is in a group": the Chats list only had group rows and DM rows
 * for members of the ACTIVE GROUP. A friend added from People nearby (or by QR) who is not in that group had no row,
 * their incoming private messages never surfaced, and the only way in was a button deep inside Friends. Now every
 * friend has a row (opening the private friend chat, which works with or without any group).
 */
import type { FriendChatMessage } from './nearbyFriendsPolicy';
import { unreadFriendCount } from './nearbyFriendsPolicy';

export const FRIEND_THREAD_PREFIX = 'f:';

export function friendThreadId(userId: string): string {
  return `${FRIEND_THREAD_PREFIX}${userId}`;
}

export function friendUserIdFromThread(id: string): string | null {
  return id.startsWith(FRIEND_THREAD_PREFIX) && id.length > FRIEND_THREAD_PREFIX.length ? id.slice(FRIEND_THREAD_PREFIX.length) : null;
}

export interface FriendRowInput {
  userId: string;
  memberId: number;
  displayName: string;
  addedAtMs: number;
}

export interface FriendRow {
  id: string;
  userId: string;
  memberId: number;
  title: string;
  preview: string;
  unread: number;
  lastMs: number;
  sortMs: number;
}

export interface FriendRowLabels {
  /** Shown when the chat is empty, e.g. "Private · end-to-end encrypted · over nearby radio". */
  empty: string;
  /** The local "Friend added" line. */
  added: string;
  /** Prefix for my own last message, e.g. "You: ". */
  you: string;
}

function lastMessageTime(m: FriendChatMessage): number {
  return m.mine ? m.ts : (m.rxAt ?? m.ts);
}

/** A friend row is keyed by authenticated user identity. Group member numbers are scoped to their group. */
export function friendThreadRows(
  friends: readonly FriendRowInput[],
  chats: Readonly<Record<string, readonly FriendChatMessage[] | undefined>>,
  lastRead: Readonly<Record<string, number | undefined>>,
  labels: FriendRowLabels,
): FriendRow[] {
  const out: FriendRow[] = [];
  for (const f of friends) {
    const list = chats[f.userId] ?? [];
    const last = list.length ? list[list.length - 1] : undefined;
    const lastMs = last ? lastMessageTime(last) : f.addedAtMs;
    const preview = !last ? labels.empty : last.sys === 'added' ? labels.added : `${last.mine ? labels.you : ''}${last.text}`;
    out.push({
      id: friendThreadId(f.userId),
      userId: f.userId,
      memberId: f.memberId,
      title: f.displayName || f.userId,
      preview,
      unread: unreadFriendCount(list, lastRead[f.userId] ?? 0),
      lastMs,
      sortMs: lastMs,
    });
  }
  return out;
}
