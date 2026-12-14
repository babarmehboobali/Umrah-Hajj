/** t615u: Chats list filter chips (All / Unread / Friends / Groups) from the UX spec. Pure, tested. */
export type ThreadFilter = 'all' | 'unread' | 'friends' | 'groups';
export const THREAD_FILTERS: ThreadFilter[] = ['all', 'unread', 'friends', 'groups'];

interface FilterableThread {
  id: string;
  kind: 'group' | 'dm' | 'friend';
  unread: number;
}

export function filterThreads<T extends FilterableThread>(items: T[], filter: ThreadFilter, markedUnread: Record<string, boolean | undefined> = {}): T[] {
  switch (filter) {
    case 'unread':
      return items.filter((i) => i.unread > 0 || Boolean(markedUnread[i.id]));
    case 'friends':
      return items.filter((i) => i.kind === 'friend');
    case 'groups':
      return items.filter((i) => i.kind === 'group');
    default:
      return items;
  }
}
