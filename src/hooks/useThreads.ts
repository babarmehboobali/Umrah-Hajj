import { useMemo } from 'react';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useChatStore } from '@/store/useChatStore';
import { useChatPrefsStore } from '@/store/useChatPrefsStore';
import { activeGroupDmMemberIds } from '@/features/chat/chatListOrder';
import { useAppStore } from '@/store/useAppStore';
import { qaPolish } from '@/i18n/qaPolish1201';
import { localizeSystemNotice } from '@/i18n/systemNotices';
import {
  GROUP_THREAD,
  groupDmThreadId,
  groupThreadId,
  previewText,
  resolveMessageGroupAndThread,
} from '@/mesh/ChatModel';
import { useNearbyMembers, useReachableMembers } from './useReachableMembers';
import { useFriendLiveFn } from './useLivePhones';
import type { MeshMessage } from '@/types';
import { t } from '@/i18n/translations';
import { chatT } from '@/i18n/chat';
import { useFriendsStore } from '@/store/useFriendsStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { friendThreadRows } from '@/features/nearby/friendThreads';

export interface ThreadSummary {
  id: string;
  /** 11.7.1: 'friend' = private friend chat (works without any group; opens friend-chat). */
  kind: 'group' | 'dm' | 'friend';
  /** 11.7.1: friend rows only. */
  userId?: string;
  /** 11.7.1: time of the last line for rows without a MeshMessage (friend rows). */
  lastMs?: number;
  groupId: string;
  scopeName?: string;
  title: string;
  photoUri?: string;
  memberId?: number;
  last?: MeshMessage;
  preview: string;
  unread: number;
  online: boolean;
  /** 1.4.0 / 11.9.0 (friend rows): how the friend is reachable right now; null/undefined = not reachable. */
  reach?: 'direct' | 'relay' | null;
  lastSeenMs?: number;
  /** Step 3 (R5): last radio hearing of a friend (friendPresenceLine says "nearby" only after one). */
  radioLastMs?: number;
  /** Step 3 (R5): reachable by radio right now (online may also mean reachable only through the internet bridge). */
  nearby?: boolean;
  isLiveGroup?: boolean;
  muted: boolean;
  lastHeardMs?: number;
  sortMs: number;
}

const COUNTED = new Set(['text', 'voice', 'photo']);

export function messagePreview(m: MeshMessage | undefined, selfId: number): string {
  if (!m) return '';
  const strings = t(useAppStore.getState().language);
  const who = m.senderId === selfId ? 'You: ' : '';
  if (m.deletedForAll) return who + strings.chatDeletedTombstone;
  const fwd = m.forwarded ? `${strings.chatForwardedLabel}: ` : '';
  const cc = chatT(useAppStore.getState().language);
  if (m.poll) return who + fwd + `📊 ${m.poll.q}`;
  if (m.sticker) return who + fwd + `${m.text?.trim() || '🙂'} ${cc.sticker}`;
  if (m.viewOnce) return who + `① ${cc.viewOncePhoto}`;
  if (m.live) return who + `📍 ${cc.liveLocation}`;
  if (m.bulk) return who + fwd + (m.bulk.k === 'video' ? `🎬 ${cc.video}` : `📎 ${m.bulk.name}`);
  if (m.location) return who + fwd + `📍 ${m.location.label ?? strings.chatAttachLocation}`;
  if (m.contact) return who + fwd + `👤 ${m.contact.name}`;
  if (m.file) return who + fwd + `📎 ${m.file.name}`;
  if (m.type === 'voice') return who + fwd + previewText('voice', undefined, m.voiceDurationSec);
  if (m.type === 'photo') return who + fwd + previewText('photo', m.text);
  if (m.type === 'anchor') return `📍 ${m.anchorLabel ?? 'Saved place'}`;
  if (m.type === 'system') return localizeSystemNotice(m, useAppStore.getState().language);
  return who + fwd + previewText('text', m.text);
}

export function unreadIn(msgs: MeshMessage[], lastRead: number, selfId: number): number {
  return msgs.filter(
    (m) => m.senderId !== selfId && COUNTED.has(m.type) && (m.receivedMs ?? m.timestampMs) > lastRead
  ).length;
}

/**
 * WhatsApp-style chats list:
 * 1. One row per group the user belongs to (active radio group pinned at top, then by recent activity).
 * 2. Existing private conversations in the active group, plus separate friend conversations.
 */
export function useThreads(): ThreadSummary[] {
  const groups = useMeshStore((s) => s.groups);
  const activeGroupId = useMeshStore((s) => s.activeGroupId);
  const meshActive = useMeshStore((s) => s.meshActive);
  const messages = useMeshStore((s) => s.messages);
  const peers = useMeshStore((s) => s.peers);
  const members = useMeshLinkStore((s) => s.members);
  const lastReadMs = useChatStore((s) => s.lastReadMs);
  const mutedThreads = useChatStore((s) => s.mutedThreads);
  const drafts = useChatPrefsStore((s) => s.drafts);
  const pinnedChats = useChatPrefsStore((s) => s.pinnedChats);
  const archived = useChatPrefsStore((s) => s.archived);
  const markedUnread = useChatPrefsStore((s) => s.markedUnread);
  const selfId = useAppStore((s) => s.profile.memberId);
  const reachable = useReachableMembers();
  const nearbyMembers = useNearbyMembers();
  const friends = useFriendsStore((s) => s.friends);
  const friendLiveFn = useFriendLiveFn();
  const friendChats = useFriendChatStore((s) => s.chats);
  const friendLastRead = useFriendChatStore((s) => s.lastRead);
  const language = useAppStore((s) => s.language);

  return useMemo(() => {
    const online = new Set(reachable.map((m) => m.memberId));
    const nearbyIds = new Set(nearbyMembers.map((m) => m.memberId));
    const fallbackGid = activeGroupId ?? groups[0]?.groupId;

    const byThread = new Map<string, MeshMessage[]>();
    for (const m of messages) {
      if (m.id === 'welcome-sys' && !m.groupId && groups.length === 0) continue;
      const resolved = resolveMessageGroupAndThread(m, fallbackGid, selfId);
      const arr = byThread.get(resolved.thread) ?? [];
      arr.push(m);
      byThread.set(resolved.thread, arr);
    }

    const out: ThreadSummary[] = [];

    // 1. Group rows (all groups stored on this phone)
    for (const g of groups) {
      const gid = g.groupId;
      const tid = groupThreadId(gid);
      const isLive = gid === activeGroupId;
      const gMsgs = byThread.get(tid) ?? [];
      const gLast = gMsgs[0];
      const lastRead = Math.max(
        lastReadMs[tid] ?? 0,
        isLive ? (lastReadMs[GROUP_THREAD] ?? 0) : 0
      );
      const muted = Boolean(mutedThreads[tid] || (isLive && mutedThreads[GROUP_THREAD]));

      out.push({
        id: tid,
        kind: 'group',
        groupId: gid,
        title: g.groupName,
        photoUri: g.photoUri,
        last: gLast,
        preview: gLast
          ? `${gLast.senderId === selfId ? '' : `${gLast.senderName}: `}${messagePreview(gLast, -1)}`
          : g.description || 'Messages to everyone in this group',
        unread: unreadIn(gMsgs, lastRead, selfId),
        online: isLive && meshActive && online.size > 0,
        nearby: isLive && meshActive && nearbyIds.size > 0,
        isLiveGroup: isLive,
        lastHeardMs: isLive
          ? Object.values(members).reduce((max, m) => Math.max(max, m.lastHeardMs ?? 0), 0) || undefined
          : undefined,
        muted,
        sortMs: isLive
          ? Number.MAX_SAFE_INTEGER
          : gLast
            ? (gLast.receivedMs ?? gLast.timestampMs)
            : g.createdAtMs,
      });
    }

    // Private group conversations come from stored activity or an explicit chat preference.
    if (fallbackGid) {
      const scopeName = groups.find((g) => g.groupId === fallbackGid)?.groupName;
      const ids = activeGroupDmMemberIds(
        [...byThread.keys(), ...Object.keys(drafts), ...pinnedChats, ...Object.keys(archived), ...Object.keys(markedUnread)],
        fallbackGid,
        selfId,
      );

      for (const id of ids) {
        const tid = groupDmThreadId(fallbackGid, id);
        const msgs = byThread.get(tid) ?? [];
        const last = msgs[0];
        const otherSender = msgs.find((m) => m.senderId === id);
        const name = members[id]?.name ?? peers[id]?.displayName ?? otherSender?.senderName ?? `Member #${id}`;
        const lastRead = Math.max(lastReadMs[tid] ?? 0, lastReadMs[`dm:${id}`] ?? 0);
        const muted = Boolean(mutedThreads[tid] || mutedThreads[`dm:${id}`]);

        out.push({
          id: tid,
          kind: 'dm',
          groupId: fallbackGid,
          scopeName,
          title: name,
          memberId: id,
          last,
          preview: last
            ? messagePreview(last, selfId)
            : nearbyIds.has(id)
              ? qaPolish(language).inRangeTapToMessage
              : qaPolish(language).tapToMessage,
          unread: unreadIn(msgs, lastRead, selfId),
          online: online.has(id),
          nearby: nearbyIds.has(id),
          muted,
          lastHeardMs: members[id]?.lastHeardMs,
          sortMs: last ? (last.receivedMs ?? last.timestampMs) : (members[id]?.lastHeardMs ?? 0),
        });
      }
    }

    // 3. 11.7.1 (t509u/t510u): one row per friend — private chat with or without a shared group.
    const strings = t(language);
    const friendRows = friendThreadRows(friends, friendChats, friendLastRead, {
      empty: strings.threadInfoEndToEndEncrypted,
      added: strings.friendsAddedTitle,
      you: 'You: ',
    });
    for (const f of friendRows) {
      const live = friendLiveFn({ userId: f.userId, memberId: f.memberId, lastSeenMs: friends.find((x) => x.userId === f.userId)?.lastSeenMs });
      out.push({
        id: f.id,
        kind: 'friend',
        groupId: '',
        userId: f.userId,
        title: f.title,
        memberId: f.memberId,
        preview: f.preview,
        unread: f.unread,
        online: live.online,
        reach: live.reach,
        lastSeenMs: live.lastMs || undefined,
        radioLastMs: live.radioLastMs || undefined,
        muted: Boolean(mutedThreads[f.id]),
        lastMs: f.lastMs,
        sortMs: f.sortMs,
      });
    }

    return out.sort((a, b) => b.sortMs - a.sortMs);
  }, [groups, activeGroupId, meshActive, messages, peers, members, lastReadMs, mutedThreads, drafts, pinnedChats, archived, markedUnread, selfId, reachable, nearbyMembers, friends, friendChats, friendLastRead, language, friendLiveFn]);
}
