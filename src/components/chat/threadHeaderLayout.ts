/**
 * QA 2026-12-01 (group thread header): back + avatar + five 48 dp icons (add members, walkie, mute, search, menu) left
 * the group name about 40 px, so it showed as "..." in every language and size. The header now keeps only the
 * essential action for the chat type (walkie-talkie for groups, call for private chats) plus the overflow menu; add
 * members, search and mute live in the overflow menu (search and mute were already there). Nothing is removed.
 */
export type ThreadHeaderIcon = 'call' | 'walkie' | 'menu';
export type ThreadMenuExtra = 'addMembers' | 'search' | 'mute';

export interface ThreadHeaderInput {
  isGroup: boolean;
  /** The user may add members to this group. */
  canAddMembers: boolean;
  /** A private chat with a known peer (shows the call button). */
  hasPeer: boolean;
}

export interface ThreadHeaderLayout {
  /** Icons after the title, in reading order (the overflow menu is always last). */
  icons: ThreadHeaderIcon[];
  /** Actions reached from the overflow menu, in menu order. */
  menu: ThreadMenuExtra[];
}

/** At most two trailing icons, so the title keeps most of the row. */
export const MAX_THREAD_HEADER_ICONS = 2;

export function threadHeaderLayout({ isGroup, canAddMembers, hasPeer }: ThreadHeaderInput): ThreadHeaderLayout {
  const icons: ThreadHeaderIcon[] = [];
  if (isGroup) icons.push('walkie');
  else if (hasPeer) icons.push('call');
  icons.push('menu');
  const menu: ThreadMenuExtra[] = [];
  if (isGroup && canAddMembers) menu.push('addMembers');
  menu.push('search', 'mute');
  return { icons, menu };
}
