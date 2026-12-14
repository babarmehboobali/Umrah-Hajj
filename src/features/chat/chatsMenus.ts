/**
 * QA 2026-12-01 (Chats overflow menu): the header "⋮" and the long-press row menu were native Alerts with 5-7 buttons.
 * Android shows at most three, so Mute/Unmute (and Pin, Archive, Mark read ... on rows) and Cancel were silently
 * dropped, and Back / tapping outside could not close the dialog. Both menus now open the app's own action sheet
 * (MessageActions), which lists every option plus Cancel and closes on Back or an outside tap. These builders keep
 * the option lists pure so they can be tested.
 */
import type { ActionItem } from '@/components/chat/MessageActions';

export interface ChatsHeaderMenuInput {
  labels: { searchAll: string; status: string; broadcast: string; mute: string; unmute: string };
  muted: boolean;
  onSearchAll: () => void;
  onStatus: () => void;
  onBroadcast: () => void;
  onToggleMute: () => void;
}

export function chatsHeaderMenuItems(o: ChatsHeaderMenuInput): ActionItem[] {
  return [
    { key: 'searchAll', label: o.labels.searchAll, icon: 'search', onPress: o.onSearchAll },
    { key: 'status', label: o.labels.status, icon: 'ellipse-outline', onPress: o.onStatus },
    { key: 'broadcast', label: o.labels.broadcast, icon: 'megaphone-outline', onPress: o.onBroadcast },
    {
      key: 'mute',
      label: o.muted ? o.labels.unmute : o.labels.mute,
      icon: o.muted ? 'notifications-outline' : 'notifications-off-outline',
      onPress: o.onToggleMute,
    },
  ];
}

export interface ChatRowMenuInput {
  kind: 'group' | 'dm' | 'friend' | string;
  hasMember: boolean;
  muted: boolean;
  pinned: boolean;
  archived: boolean;
  unreadOrMarked: boolean;
  labels: {
    mute: string;
    unmute: string;
    call: string;
    editGroup: string;
    pin: string;
    unpin: string;
    archive: string;
    unarchive: string;
    markRead: string;
    markUnread: string;
  };
  onToggleMute: () => void;
  onCall: () => void;
  onEditGroup: () => void;
  onTogglePin: () => void;
  onToggleArchive: () => void;
  onToggleUnread: () => void;
}

export function chatRowMenuItems(o: ChatRowMenuInput): ActionItem[] {
  const items: ActionItem[] = [
    {
      key: 'mute',
      label: o.muted ? o.labels.unmute : o.labels.mute,
      icon: o.muted ? 'notifications-outline' : 'notifications-off-outline',
      onPress: o.onToggleMute,
    },
  ];
  if ((o.kind === 'dm' || o.kind === 'friend') && o.hasMember) items.push({ key: 'call', label: o.labels.call, icon: 'call-outline', onPress: o.onCall });
  if (o.kind === 'group') items.push({ key: 'editGroup', label: o.labels.editGroup, icon: 'create-outline', onPress: o.onEditGroup });
  items.push(
    { key: 'pin', label: o.pinned ? o.labels.unpin : o.labels.pin, icon: 'pin-outline', onPress: o.onTogglePin },
    { key: 'archive', label: o.archived ? o.labels.unarchive : o.labels.archive, icon: 'archive-outline', onPress: o.onToggleArchive },
    {
      key: 'unread',
      label: o.unreadOrMarked ? o.labels.markRead : o.labels.markUnread,
      icon: o.unreadOrMarked ? 'mail-open-outline' : 'mail-unread-outline',
      onPress: o.onToggleUnread,
    },
  );
  return items;
}
