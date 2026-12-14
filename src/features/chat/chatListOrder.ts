/** 1.1.3 chats-list ordering: pinned first (in pin order), then the rest by recency; archived chats go to their own list. PURE. */
import { groupDmThreadId, parseThreadId } from '@/mesh/ChatModel';

/** Actual conversation or user-kept chat keys. Group discovery alone does not create a chat. */
export function activeGroupDmMemberIds(threads: Iterable<string>, groupId: string, selfId: number): Set<number> {
  const members = new Set<number>();
  for (const thread of threads) {
    const parsed = parseThreadId(thread);
    if (parsed.groupId !== groupId || !parsed.memberId || parsed.memberId === selfId) continue;
    if (thread === groupDmThreadId(groupId, parsed.memberId)) members.add(parsed.memberId);
  }
  return members;
}

export interface OrderableThread {
  id: string;
  sortMs: number;
  unread: number;
}

export interface OrderedThreads<T> {
  main: T[];
  archived: T[];
  archivedUnread: number;
}

export function orderThreads<T extends OrderableThread>(
  threads: readonly T[],
  pinned: readonly string[],
  archived: Readonly<Record<string, true>>,
): OrderedThreads<T> {
  const main: T[] = [];
  const arch: T[] = [];
  for (const t of threads) (archived[t.id] ? arch : main).push(t);
  const pinIndex = (id: string) => pinned.indexOf(id);
  main.sort((a, b) => {
    const pa = pinIndex(a.id);
    const pb = pinIndex(b.id);
    if (pa >= 0 || pb >= 0) {
      if (pa < 0) return 1;
      if (pb < 0) return -1;
      return pa - pb;
    }
    return b.sortMs - a.sortMs;
  });
  arch.sort((a, b) => b.sortMs - a.sortMs);
  return { main, archived: arch, archivedUnread: arch.reduce((n, t) => n + (t.unread > 0 ? 1 : 0), 0) };
}

/** Unread badge value: real count, or a dot (-1) when the user marked the chat unread and nothing new arrived. */
export function unreadBadge(unread: number, markedUnread: boolean): number {
  if (unread > 0) return unread;
  return markedUnread ? -1 : 0;
}
