import {ChatPhotoViewer} from '@/components/chat/ChatPhotoViewer';
import { captureOperationOrigin,operationOriginCurrent } from '@/engines/FriendCallOrigin';
import * as ChatFS from 'expo-file-system/legacy';
import {groupShareAllowed,localMedia} from '@/features/chat/chatActions';
import {boundGroupPhoto,groupPhotoCopyAllowed,groupPhotoViewerActions,type GroupBinding} from '@/features/chat/photoViewerActions';
import {photoViewerStrings} from '@/i18n/photoViewerStrings';
import { GuardianThreadPanel } from '@/features/guardian/GuardianThreadPanel';
import { isCurrentConversationRoute, verifiedAudienceKey } from '@/mesh/GroupAudience';
import { useFriendsStore } from '@/store/useFriendsStore';
import { ld } from '@/theme/lightAware';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Keyboard,
  Alert,
  Share,
  Image,
  Modal,
  Pressable,
  PanResponder,
  ScrollView,
  Linking,
  useWindowDimensions,
  BackHandler,
} from 'react-native';
import * as Location from 'expo-location';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { openThread } from '@/navigation/openThread';
import * as Haptics from '@/utils/haptics';
import * as Clipboard from 'expo-clipboard';
import { useNameResolver } from '@/features/profile/useNameResolver';
import { CallButton } from '@/components/CallButton';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { connectionBadge, formatLastSeenTime, threadNearbyMembersLine } from '@/features/status/nearbyChatStatus';
import { heardByRadio } from '@/mesh/livePresence';
import { step3Strings } from '@/i18n/step3Strings';
import { canOfferListen, listenToMessage } from '@/features/chat/listenAction';
import { elderlyAnnouncer } from '@/engines/ElderlyAnnouncer';
import { captionStrings } from '@/features/chat/captionStrings';
import { DeliveryStatus } from '@/components/mesh/DeliveryStatus';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { pickReadable } from '@/theme/contrast';
import { bubbleStyle } from '@/components/chat/ChatBubble';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useChatStore } from '@/store/useChatStore';
import { useAppStore } from '@/store/useAppStore';
import { p2pMeshController, MAX_PHOTO_B64 } from '@/engines/P2PMeshBridge';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { notificationEngine } from '@/engines/NotificationEngine';
import { mediaStore } from '@/engines/MediaStore';
import { CLOUD_CAPTION_ENGINE_AVAILABLE, captionAvailable, captionVoiceFile } from '@/engines/SpeechCaption';
import { voiceCaptionPlan } from '@/features/chat/voiceCaptionPolicy';
import { voiceCaptionStrings } from '@/i18n/voiceCaptionStrings';
import { makeChatPhoto, pickDocument, pickPhoto, pickVideo } from '@/engines/ImageTools';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { richChatEngine } from '@/engines/RichChatEngine';
import { BulkMediaCard, LiveDurationModal, LiveLocationCard, PollCard, PollComposerModal, StickerView, ViewOnceBubble, ViewOnceViewer, WallpaperModal } from '@/components/chat/RichBubbles';
import { chatT, fill } from '@/i18n/chat';
import { isBlocked, useChatPrefsStore } from '@/store/useChatPrefsStore';
import { wallpaperFor } from '@/features/chat/wallpapers';
import { buildChatExport, exportFileName } from '@/features/chat/chatExport';
import { isJumboEmoji } from '@/features/chat/stickers';
import { VIEW_ONCE_MAX_B64 } from '@/mesh/ChatRich';
import { INLINE_DOC_MAX_BYTES } from '@/mesh/bulkMedia';
import {
  HD_PHOTO_BLE_LADDER,
  HD_PHOTO_BLE_MAX_B64,
  HD_PHOTO_FAST_LADDER,
  HD_PHOTO_FAST_MAX_B64,
  HD_VOICE_FAST_BITRATE,
  HD_VOICE_FAST_SEC,
  HD_VOICE_NORMAL_BITRATE,
  HD_VOICE_NORMAL_SEC,
  isWorthHdUpgrade,
  planHdPhoto,
  planHdVoice,
} from '@/mesh/hdMedia';
import { clampChipHeight, clampChipRowHeight } from '@/engines/chatLayout';
import { KeyboardSafeView } from '@/components/ui';
import { Avatar } from '@/components/chat/Avatar';
import { ProfileAvatar } from '@/features/profile/ProfileAvatar';
import { openMemberProfile } from '@/features/profile/useMemberSheetStore';
import { Ticks } from '@/components/chat/Ticks';
import { VoiceBubble } from '@/components/chat/VoiceBubble';
import { EmojiPanel } from '@/components/chat/EmojiPanel';
import { MessageActions, type ActionItem } from '@/components/chat/MessageActions';
import { buildMessageLink } from '@/features/share/messageLink';
import { LinkPreviewCard } from '@/components/chat/LinkPreviewCard';
import { MessageInfoModal } from '@/components/chat/MessageInfoModal';
import { SwipeableMessageRow } from '@/components/chat/SwipeableMessageRow';
import {
  AttachmentPickerModal,
  ContactShareModal,
  ForwardPickerModal,
  SmallFileShareModal,
  ThreadHeaderMenuModal,
  type ChatPerson,
  type ForwardTarget,
  type OfflineVaultDoc,
} from '@/components/chat/ThreadModals';
import { useReachableMembers } from '@/hooks/useReachableMembers';
import { useVaultStore } from '@/store/useVaultStore';
import { bytesToBase64 } from '@/engines/BeaconProtocol';
import { canApplyEdit, parseMentionTokens } from '@/mesh/ChatControl';
import { canOfferDeleteForEveryone } from '@/mesh/AdminDelete';
import {
  GROUP_THREAD,
  clockLabel,
  threadMemberId,
  unreadReceiptIds,
  sortMessagesNewestFirst,
  withDaySeparators,
  formatDuration,
  parseThreadId,
  messageBelongsToThread,
  groupDmThreadId,
  canonicalThreadId,
  CHAT_TEXT_MAX_CHARS,
} from '@/mesh/ChatModel';
import { senderLabel } from '@/mesh/bubbleLabels';
import { canAddMembers } from '@/engines/FriendGroupInvite';
import { ui140 } from '@/i18n/ui140';
import { getThreadCopy } from '@/i18n/threadCopy';
import { qaPolish } from '@/i18n/qaPolish1201';
import { hexA } from '@/theme/color';
import { threadHeaderLayout } from '@/components/chat/threadHeaderLayout';
import { isolateLtrRun } from '@/features/status/ltrIsolate';
import { localizeSystemNotice } from '@/i18n/systemNotices';
import { t } from '@/i18n/translations';
import type { MeshMessage } from '@/types';

// Sender name colours inside group bubbles: light tones on the dark Platinum bubble, deeper tones (>= 4.5:1) on Daylight.
const NAME_COLORS_LIGHT = ['#9A5A04', '#0F766E', '#6D28D9', '#047857', '#BE185D', '#1D4ED8', '#8A5A00'];
const NAME_COLORS_DARK = ['#F0B863', '#7DD3C0', '#B9A5FB', '#6FD0A0', '#F59BC8', '#7DB8F8', '#F6CD5B'];
const NAME_COLORS = X.isLight ? NAME_COLORS_LIGHT : NAME_COLORS_DARK;
/** Round 2: a chat must stay on screen (and the app active) this long before its 'Read' receipts go out. */
const READ_RECEIPT_SETTLE_MS = 700;

/** v10.2 conversation screen (WhatsApp-style, keyboard-safe) for the group or one member. */
export default function ThreadScreen() {
  const nameOf = useNameResolver();
  const { id, replyId, focus } = useLocalSearchParams<{ id: string; replyId?: string; focus?: string }>();
  const thread = typeof id === 'string' && id ? id : GROUP_THREAD;
  const peerId = threadMemberId(thread) ?? undefined;
  const isGroup = parseThreadId(thread).isGroup;

  const { fontScale, width } = useWindowDimensions();
  const stackHeader = width < 340 || fontScale > 1.35;
  const chipRowHeight = clampChipRowHeight(fontScale);
  const chipHeight = clampChipHeight(fontScale);
  const inputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

  const all = useMeshStore((s) => s.messages);
  const group = useMeshStore((s) => s.group);
  const peers = useMeshStore((s) => s.peers);
  const deleteMessage = useMeshStore((s) => s.deleteMessage);
  const members = useMeshLinkStore((s) => s.members);
  const profile = useAppStore((s) => s.profile);
  const language = useAppStore((s) => s.language);
  const typing = useChatStore((s) => s.typing);
  const readSent = useChatStore((s) => s.readSent);
  const muted = useChatStore((s) => !!s.mutedThreads[thread]);
  const toggleMute = useChatStore((s) => s.toggleMuteThread);
  const pinId = useChatStore((s) => s.pinnedByThread[thread]);
  const pinMessage = useChatStore((s) => s.pinMessage);
  const unpinMessage = useChatStore((s) => s.unpinMessage);
  const disappearingSec = useChatStore((s) => s.disappearingSecByThread[thread] ?? 0);
  const setDisappearingSec = useChatStore((s) => s.setDisappearingSec);
  const toggleStar = useMeshStore((s) => s.toggleStar);
  const groups = useMeshStore((s) => s.groups);
  const permits = useVaultStore((s) => s.permits);
  const reachable = useReachableMembers();
  const selfId = profile.memberId;

  const copy = useMemo(() => getThreadCopy(language), [language]);
  const vc = voiceCaptionStrings(language);
  const chatTooLongText = (n: number) =>
    step3Strings(language).chatTooLong.replace('{n}', String(n)).replace('{max}', String(CHAT_TEXT_MAX_CHARS));
  const strings = t(language);
  const cc = chatT(language);
  const wallpaperId = useChatPrefsStore((s) => s.wallpaper[thread]);
  const setWallpaper = useChatPrefsStore((s) => s.setWallpaper);
  const blockedMap = useChatPrefsStore((s) => s.blocked);
  const peerBlocked = peerId !== undefined && isBlocked(blockedMap, group?.groupId, peerId);
  const wall = wallpaperFor(wallpaperId, X.isLight);
  const rtl = copy.isRtl;
  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const rowDirStyle = rtl ? styles.rowReverse : undefined;

  const quickReplies = copy.quickReplies;

  const activeGroupId = group?.groupId;
  // Round 2 (device S2 R6): the read mark, the notification clear and the receipt path use the chat-list id, so a DM
  // opened from a notification (legacy 'dm:<id>') reads exactly like the same DM opened from the chat list.
  const readThread = canonicalThreadId(thread, activeGroupId);
  const msgs = useMemo(
    () => all.filter((m) => messageBelongsToThread(m, thread, activeGroupId, selfId)),
    [all, thread, activeGroupId, selfId],
  );
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(timer);
  }, []);
  const rows = useMemo(() => withDaySeparators(sortMessagesNewestFirst(msgs), now), [msgs, Math.floor(now / 60000)]);
  type ThreadRow = (typeof rows)[number];
  const listRef = useRef<FlatList<ThreadRow> | null>(null);
  const scrollToLatest = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);
  const handleKeyboardChange = useCallback(
    (visible: boolean, inset: number) => {
      if (visible && inset > 0) scrollToLatest();
    },
    [scrollToLatest],
  );

  const peerName = peerId
    ? nameOf(peerId, members[peerId]?.name ?? peers[peerId]?.displayName ?? copy.memberNumberLabel(peerId))
    : '';
  const savedFriends = useFriendsStore(state => state.friends);
  const blockedFriends = useFriendsStore(state => state.blocked);
  const pinnedName = peerId !== undefined && verifiedAudienceKey(peerId, savedFriends, friend =>
    blockedFriends.some(block => block.userId === friend.userId || block.memberId === peerId))
    ? savedFriends.find(friend => friend.memberId === peerId)?.displayName : undefined;
  const title = isGroup ? group?.groupName ?? copy.myGroupTitle : pinnedName ?? peerName;
  const typingNames = Object.entries(typing)
    .filter(([, v]) => v.thread === thread && v.untilMs > now)
    .map(([mid]) => members[Number(mid)]?.name ?? copy.someoneLabel);
  const peerOnline = peerId ? reachable.some((m) => m.memberId === peerId) : false;
  // Step 3 (R5): "Connected" means nearby by radio; a peer reached only through the internet bridge is said as such.
  const peerNearby = peerOnline && peerId ? heardByRadio(members[peerId] ?? { lastHeardMs: 0 }, now) : false;
  const subtitle = typingNames.length
    ? typingNames.length > 1
      ? copy.typingMultiple(typingNames.join(', '))
      : copy.typingSingle(typingNames[0] ?? copy.someoneLabel)
    : isGroup
      ? threadNearbyMembersLine(strings.threadHeaderNearbyMembers, reachable.filter((m) => heardByRadio(m, now)).length, Object.keys(members).length, language)
      : (() => {
          const last = members[peerId ?? 0]?.lastHeardMs;
          const badge = connectionBadge({ radioOn: true, connected: peerNearby, lastSeenMs: last });
          if (badge === 'connected') return strings.connBadgeConnected;
          if (peerOnline) return step3Strings(language).connectedOverInternet;
          if (badge === 'last_seen' && last) {
            return strings.connBadgeLastSeen.replace('{time}', isolateLtrRun(formatLastSeenTime(last, now, language), rtl));
          }
          return strings.connBadgeNoConnection;
        })();

  // Open = read: clear unread + notification, send read receipts.
  useFocusEffect(
    useCallback(() => {
      useChatStore.getState().setActiveThread(readThread);
      return () => {
        useChatStore.getState().setActiveThread(null);
        useChatStore.getState().markThreadRead(readThread, Date.now());
        if (thread !== readThread) useChatStore.getState().markThreadRead(thread, Date.now());
      };
    }, [thread, readThread]),
  );
  // Stage 1 round 4: only while this thread is on screen. A thread covered by another chat or a modal used to mark new
  // messages read and send "Read" receipts the user never saw.
  const isFocused = useIsFocused();
  const appActive = useChatStore((s) => s.appActive);
  useEffect(() => {
    if (!isFocused) return undefined;
    useChatStore.getState().markThreadRead(readThread, Date.now());
    if (thread !== readThread) useChatStore.getState().markThreadRead(thread, Date.now());
    void notificationEngine.clearThread(readThread);
    const ids = unreadReceiptIds(msgs, selfId, readSent);
    // Round 2 (device S2 R6): opened from a notification, the app is often still resuming here (appActive false) and
    // nothing re-ran this once it was active, so the sender never saw 'Read'. appActive is now a dependency. The send
    // waits a short settle and is cancelled if this chat loses focus first (a chat that only flashed on resume before
    // another notification's chat covered it sends nothing).
    if (!appActive || ids.length === 0) return undefined;
    const timer = setTimeout(() => {
      if (useChatStore.getState().appActive) void p2pMeshController.sendReadReceipts(ids);
    }, READ_RECEIPT_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [msgs.length, readThread, isFocused, appActive]);

  const [draft, setDraft] = useState(() => useChatPrefsStore.getState().drafts[thread] ?? '');
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(() => () => useChatPrefsStore.getState().setDraft(thread, draftRef.current), [thread]);
  const [viewOnceOn, setViewOnceOn] = useState(false);
  const [voViewer, setVoViewer] = useState<MeshMessage | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<MeshMessage | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [sheetFor, setSheetFor] = useState<MeshMessage | null>(null);
  // QA18: the viewer is bound to one exact message (id, sender, media URI), not just a URI.
  const [viewerFor, setViewerFor] = useState<GroupBinding | null>(null);
  const viewer = viewerFor?.uri ?? null;
  const [captionFor, setCaptionFor] = useState<MeshMessage | null>(null);
  const [captionDraft, setCaptionDraft] = useState('');
  /** B3.4 DF-3: the caption sheet is reviewing an on-device transcript (Skip instead of Cancel). */
  const [captionReview, setCaptionReview] = useState(false);
  const [rec, setRec] = useState<{ startMs: number; cancel: boolean } | null>(null);
  const recRef = useRef<{ startMs: number; cancel: boolean } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [infoFor, setInfoFor] = useState<MeshMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searchIdx, setSearchIdx] = useState(0);
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQ('');
    setSearchIdx(0);
  }, []);
  // QA 2026-12-01 follow-up: Android Back closes the in-chat search bar first (it used to leave the whole thread).
  useEffect(() => {
    if (!searchOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSearch();
      return true;
    });
    return () => sub.remove();
  }, [searchOpen, closeSearch]);
  const [starredOnly, setStarredOnly] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [hdOn, setHdOn] = useState(false);
  const hdOnRef = useRef(false);
  hdOnRef.current = hdOn;
  const [photoPreview, setPhotoPreview] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwardIds, setForwardIds] = useState<string[]>([]);
  const [contactOpen, setContactOpen] = useState(false);
  const [fileOpen, setFileOpen] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [emojiReactFor, setEmojiReactFor] = useState<MeshMessage | null>(null);

  // 1.1.3: "Reply privately" opens this 1:1 chat with the group message quoted; resume my live-location timers.
  useEffect(() => {
    if (typeof replyId === 'string' && replyId) {
      const m = useMeshStore.getState().messages.find((x) => x.id === replyId);
      if (m) setReplyTo(m);
    }
    richChatEngine.resumeLiveShares();
  }, [replyId]);

  const replyPayload = () =>
    replyTo
      ? {
          id: replyTo.id,
          senderName: replyTo.senderId === selfId ? copy.youLabel : replyTo.senderName,
          preview: copy.bubblePreview(replyTo),
        }
      : undefined;

  const mentionCandidates: ChatPerson[] = useMemo(() => {
    const out: ChatPerson[] = [];
    const seen = new Set<number>();
    for (const m of Object.values(members)) {
      if (m.memberId === selfId || seen.has(m.memberId)) continue;
      seen.add(m.memberId);
      out.push({ memberId: m.memberId, displayName: m.name, pk: m.pk });
    }
    return out;
  }, [members, selfId]);

  const resolveMentions = (text: string): number[] | undefined => {
    const tokens = parseMentionTokens(text);
    if (tokens.length === 0) return undefined;
    const ids: number[] = [];
    for (const token of tokens) {
      const hit = mentionCandidates.find((m) => m.displayName.toLowerCase() === token.toLowerCase());
      if (hit) ids.push(hit.memberId);
    }
    return ids.length ? ids : undefined;
  };

  const sendText = async (text?: string, isLostChip = false) => {
    const body = (text ?? draft).trim();
    if (!body) return;
    // B3.4 task A: a longer text cannot cross the internet bridge (32 KB frames). Not sent, and the draft is kept.
    if (body.length > CHAT_TEXT_MAX_CHARS) {
      Alert.alert(copy.notSentTitle, chatTooLongText(body.length));
      return;
    }
    if (editingId) {
      const ok = await p2pMeshController.sendEditMessage(editingId, body, peerId);
      setEditingId(null);
      if (!text) setDraft('');
      if (!ok) Alert.alert(copy.notSentTitle, strings.chatEditHint);
      return;
    }
    if (peerId !== undefined && !p2pMeshController.canSendConfidential(peerId)) {
      Alert.alert(copy.notSentTitle, 'Verify this member’s safety number in Friends before sending confidential content.');
      return;
    }
    const sent = await p2pMeshController.sendTextMessage(body, {
      to: peerId,
      replyTo: replyPayload(),
      mentions: resolveMentions(body),
    });
    if (sent) {
      if (!text) setDraft('');
      setReplyTo(null);
      scrollToLatest();
    }
    if (!sent) Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
    if (isLostChip || text === copy.lostChipExactMatch || text === "I'm lost") {
      Alert.alert(copy.lostSosTitle, copy.lostSosBody, [
        { text: copy.lostSosNo, style: 'cancel' },
        {
          text: copy.lostSosYes,
          style: 'destructive',
          onPress: () => router.push('/(modals)/sos-lost-card'),
        },
      ]);
    }
  };

  // ---------------------------------------------------------------- 1.1.3 rich sends
  const kidBlockedTo = () => !richChatEngine.liveLocationAllowed(peerId);

  const sendPollMsg = async (poll: Parameters<typeof richChatEngine.sendPoll>[0]) => {
    setPollOpen(false);
    const sent = await richChatEngine.sendPoll(poll, { to: peerId, replyTo: replyPayload() });
    if (sent) {
      setReplyTo(null);
      scrollToLatest();
    } else Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
  };

  const startLive = async (ms: number) => {
    setLiveOpen(false);
    if (kidBlockedTo()) {
      Alert.alert(cc.liveLocation, cc.liveKidBlocked);
      return;
    }
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && !(await Location.requestForegroundPermissionsAsync()).granted) {
      Alert.alert(cc.liveLocation, strings.chatLocationPermissionBody);
      return;
    }
    const r = await richChatEngine.startLiveLocation(ms, { to: peerId, label: cc.liveLocation });
    if (r === 'no_location') Alert.alert(cc.liveLocation, cc.liveNoLocation);
    else if (!r) Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
    else scrollToLatest();
  };

  const sendSticker = async (stk: { id: string; art: string }) => {
    setShowEmoji(false);
    const sent = await richChatEngine.sendSticker(stk.id, stk.art, { to: peerId, replyTo: replyPayload() });
    if (sent) {
      setReplyTo(null);
      scrollToLatest();
    } else Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
  };

  const sendPickedFile = async (file: Awaited<ReturnType<typeof pickDocument>>, k: 'video' | 'doc') => {
    if (!file) return;
    // Kid mode: big media only in a private chat with a parent-approved person.
    if (kidBlockedTo()) {
      Alert.alert(k === 'video' ? cc.video : cc.document, cc.videoKidBlocked);
      return;
    }
    if (k === 'doc' && file.size > 0 && file.size <= INLINE_DOC_MAX_BYTES) {
      // Small files go inline (works over BLE and on older app versions).
      const b64 = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 }).catch(() => '');
      if (!b64) {
        Alert.alert(cc.document, cc.readFailed);
        return;
      }
      const sent = await p2pMeshController.sendFileShare({ name: file.name, mime: file.mime, size: file.size, dataB64: b64 }, { to: peerId, replyTo: replyPayload() });
      if (sent) scrollToLatest();
      else Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
      return;
    }
    const r = await richChatEngine.sendBulkFile({ ...file, k }, { to: peerId, replyTo: replyPayload(), hint: cc.bulkHint });
    if (r === 'too_big') Alert.alert(k === 'video' ? cc.video : cc.document, cc.bulkTooBig);
    else if (r === 'read_failed') Alert.alert(k === 'video' ? cc.video : cc.document, cc.readFailed);
    else if (!r) Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
    else {
      setReplyTo(null);
      scrollToLatest();
      if (!r.streamed) Alert.alert(k === 'video' ? cc.video : cc.document, cc.bulkNoFast);
    }
  };

  const chooseVideo = () => {
    Alert.alert(cc.video, undefined, [
      { text: strings.threadAttachPhotoCamera, onPress: () => void pickVideo('camera').then((f) => sendPickedFile(f, 'video')) },
      { text: strings.threadAttachPhotoGallery, onPress: () => void pickVideo('library').then((f) => sendPickedFile(f, 'video')) },
      { text: strings.cancel, style: 'cancel' },
    ]);
  };

  const requestDownload = async (m: MeshMessage) => {
    const fast = await richChatEngine.requestBulk(m);
    // §99 step 3, A19 (U027): no room for the file, nothing was requested.
    if (fast === 'low_storage') Alert.alert(m.bulk?.k === 'video' ? cc.video : cc.document, step3Strings(language).bulkNoStorage);
    else if (!fast) Alert.alert(m.bulk?.k === 'video' ? cc.video : cc.document, cc.bulkRequested);
  };

  const exportChat = async () => {
    const text = buildChatExport(msgs, title, (m) => (m.senderId === selfId ? copy.youLabel : nameOf(m.senderId, m.senderName)), {
      header: cc.exportHeader, photo: cc.exPhoto, voice: cc.exVoice, video: cc.exVideo, document: cc.exDoc, location: cc.exLocation,
      liveLocation: cc.exLive, contact: cc.exContact, poll: cc.exPoll, sticker: cc.exSticker, viewOnce: cc.exViewOnce,
      deleted: cc.exDeleted, edited: cc.exEdited, forwarded: cc.exForwarded,
    });
    try {
      const uri = `${FileSystem.cacheDirectory ?? ''}${exportFileName(title, Date.now())}`;
      await FileSystem.writeAsStringAsync(uri, text);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'text/plain', dialogTitle: cc.exportChat });
    } catch {
      Alert.alert(cc.exportChat, cc.readFailed);
    }
  };

  const toggleBlockPeer = () => {
    if (peerId === undefined || !group) return;
    if (peerBlocked) {
      useChatPrefsStore.getState().setBlocked(group.groupId, peerId, false);
      return;
    }
    Alert.alert(fill(cc.block, { name: peerName }), cc.blockConfirm, [
      { text: strings.cancel, style: 'cancel' },
      { text: fill(cc.block, { name: peerName }), style: 'destructive', onPress: () => useChatPrefsStore.getState().setBlocked(group.groupId, peerId, true) },
    ]);
  };

  const reportPeer = () => {
    if (peerId === undefined || !group) return;
    Alert.alert(fill(cc.report, { name: peerName }), cc.reportConfirm, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: fill(cc.report, { name: peerName }),
        style: 'destructive',
        onPress: () => {
          const sample = msgs
            .filter((m) => m.senderId === peerId && m.text)
            .slice(0, 5)
            .map((m) => `[${new Date(m.timestampMs).toISOString()}] ${m.text}`)
            .join('\n');
          const prefs = useChatPrefsStore.getState();
          prefs.addReport({ id: `rep_${Date.now().toString(36)}`, thread, memberId: peerId, name: peerName, sample, atMs: Date.now() });
          prefs.setBlocked(group.groupId, peerId, true);
          Alert.alert(fill(cc.report, { name: peerName }), cc.reportSaved, [
            { text: cc.close, style: 'cancel' },
            {
              text: cc.reportSend,
              onPress: () =>
                void Linking.openURL(
                  `mailto:admin@smartpathapps.com?subject=${encodeURIComponent(`Hajj & Umrah Offline Chat report: ${peerName}`)}&body=${encodeURIComponent(sample)}`,
                ).catch(() => {}),
            },
          ]);
        },
      },
    ]);
  };

  const onDraftChange = (value: string) => {
    setDraft(value);
    if (value.length > 0) void p2pMeshController.sendTyping(peerId);
    const at = value.lastIndexOf('@');
    const before = at > 0 ? value[at - 1] : ' ';
    setMentionOpen(at >= 0 && (at === 0 || /\s/.test(before ?? ' ')) && !value.slice(at + 1).includes(' '));
  };

  // ---------------------------------------------------------------- voice: hold to record, slide to cancel, release to send
  const startRec = async () => {
    const issue = await audioVoiceEngine.startRecording();
    if (issue) {
      Alert.alert(copy.voiceAlertTitle, copy.voiceIssues[issue]);
      return;
    }
    recRef.current = { startMs: Date.now(), cancel: false };
    setRec(recRef.current);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  };

  const finishRec = async () => {
    const r = recRef.current;
    recRef.current = null;
    setRec(null);
    if (!r) return;
    if (r.cancel) {
      await audioVoiceEngine.cancelRecording();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    const wantHd = hdOnRef.current;
    const clip = await audioVoiceEngine.stopAndEncodeOpus({
      holdMaxSec: wantHd ? HD_VOICE_FAST_SEC : HD_VOICE_NORMAL_SEC,
      maxSec: HD_VOICE_NORMAL_SEC,
      bitrate: HD_VOICE_NORMAL_BITRATE,
    });
    if (!clip.ok) {
      audioVoiceEngine.clearHeldPcm();
      Alert.alert(copy.voiceAlertTitle, copy.voiceIssues[clip.issue]);
      return;
    }
    const dispatchVoice = async (hd?: { hdOpusBase64: string; hdDurationSec: number }) => {
      const sent = await p2pMeshController.sendOpusVoiceNote(clip.durationSec, undefined, clip.opusBase64, {
        to: peerId,
        replyTo: replyPayload(),
        ...hd,
      });
      audioVoiceEngine.clearHeldPcm();
      setReplyTo(null);
      if (!sent) {
        Alert.alert(
          copy.notSentTitle,
          clip.opusBase64.length > 180_000 ? copy.voiceClipTooLong : copy.createOrJoinGroupFirst,
        );
        return;
      }
      scrollToLatest();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // B3.4 DF-3 (owner decision OD-9): captions are off unless the user turned them on; recognition runs on this phone
      // only (no cloud engine, no cloud consent); each caption is reviewed (send, edit or skip) unless the user opted in
      // to sending without review. Without the setting nothing is transcribed or sent and the recording is deleted.
      const appState = useAppStore.getState();
      const plan = voiceCaptionPlan({
        enabled: appState.voiceCaptionsEnabled === true,
        autoSend: appState.voiceCaptionsAutoSend === true,
        onDeviceAvailable: captionAvailable(),
        cloudAvailable: CLOUD_CAPTION_ENGINE_AVAILABLE,
        cloudConsent: false,
      });
      if (plan.action === 'none' || plan.engine !== 'on_device') {
        if (clip.wavUri) void mediaStore.remove(clip.wavUri);
        return;
      }
      const cap = await captionVoiceFile(clip.wavUri, language);
      if (!cap) return;
      if (plan.action === 'auto') {
        await p2pMeshController.sendVoiceCaption(sent.id, cap, peerId, { auto: true });
      } else {
        setCaptionReview(true);
        setCaptionDraft(cap);
        setCaptionFor(sent);
      }
    };
    const heldSec = audioVoiceEngine.heldDurationSec();
    const fast = await p2pMeshController.hasFastMediaLink();
    const plan = planHdVoice({ hdRequested: wantHd, hasFastLink: fast, durationSec: heldSec });
    if (plan === 'hd_wait_for_fast') {
      Alert.alert(copy.hdWaitFastTitle, copy.hdWaitFastBody, [
        { text: copy.hdSendNormalNow, onPress: () => void dispatchVoice() },
        { text: copy.hdKeepWaiting, style: 'cancel', onPress: () => audioVoiceEngine.clearHeldPcm() },
      ]);
      return;
    }
    if (plan === 'hd_fast') {
      const hd = await audioVoiceEngine.encodeHeldPcm({ maxSec: HD_VOICE_FAST_SEC, bitrate: HD_VOICE_FAST_BITRATE });
      if (hd.ok) {
        await dispatchVoice({ hdOpusBase64: hd.opusBase64, hdDurationSec: hd.durationSec });
        return;
      }
    }
    await dispatchVoice();
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => void startRec(),
      onPanResponderMove: (_e, g) => {
        const r = recRef.current;
        if (!r) return;
        const dx = rtl ? g.dx : -g.dx;
        const cancel = dx > 90;
        if (cancel !== r.cancel) {
          recRef.current = { ...r, cancel };
          setRec(recRef.current);
          if (cancel) void Haptics.selectionAsync();
        }
      },
      onPanResponderRelease: () => void finishRec(),
      onPanResponderTerminate: () => void finishRec(),
    }),
  ).current;

  const attach = () => setAttachOpen(true);

  const shareLocation = async () => {
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) {
        const req = await Location.requestForegroundPermissionsAsync();
        if (!req.granted) {
          Alert.alert(strings.chatAttachLocation, strings.chatLocationPermissionBody);
          return;
        }
      }
      const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }).catch(() => null);
      const fresh = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), 6000)),
      ]);
      const pos = fresh ?? last;
      if (!pos) {
        Alert.alert(strings.chatAttachLocation, strings.chatLocationUnavailable);
        return;
      }
      const sent = await p2pMeshController.sendLocationShare(
        { lat: pos.coords.latitude, lng: pos.coords.longitude, label: strings.chatCurrentLocation },
        { to: peerId, replyTo: replyPayload() },
      );
      if (sent) {
        setReplyTo(null);
        scrollToLatest();
      } else {
        Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
      }
    } catch {
      Alert.alert(strings.chatAttachLocation, strings.chatLocationShareFailed);
    }
  };

  const shareContact = async (person: ChatPerson) => {
    const sent = await p2pMeshController.sendContactShare(
      { memberId: person.memberId, name: person.displayName, userId: person.userId, pk: person.pk },
      { to: peerId, replyTo: replyPayload() },
    );
    if (sent) {
      setReplyTo(null);
      scrollToLatest();
    } else {
      Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
    }
  };

  const vaultDocs: OfflineVaultDoc[] = useMemo(
    () =>
      permits.map((doc) => {
        const content = [doc.title, doc.referenceCode, doc.dateLabel, doc.notes].filter(Boolean).join('\n');
        return { id: doc.id, title: doc.title, filename: `${doc.title || 'note'}.txt`, content };
      }),
    [permits],
  );

  const shareVaultDoc = async (doc: OfflineVaultDoc) => {
    const bytes = new TextEncoder().encode(doc.content);
    if (bytes.length === 0 || bytes.length > 48 * 1024) {
      Alert.alert(strings.i18nFileTooLarge, strings.i18nFileLimit);
      return;
    }
    const sent = await p2pMeshController.sendFileShare(
      { name: doc.filename, mime: 'text/plain', size: bytes.length, dataB64: bytesToBase64(bytes) },
      { to: peerId, replyTo: replyPayload() },
    );
    if (sent) {
      setReplyTo(null);
      scrollToLatest();
    } else {
      Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
    }
  };

  const openLocation = (lat: number, lng: number) => {
    const url = `https://maps.google.com/?q=${lat},${lng}`;
    Alert.alert(strings.i18nOpenMap, `${url}\n\n${strings.i18nMapNeedsNet}`, [
      { text: strings.cancel, style: 'cancel' },
      { text: strings.i18nOpen, onPress: () => void Linking.openURL(url).catch(() => {}) },
    ]);
  };

  const sendPhoto = async (src: 'camera' | 'library') => {
    const picked = await pickPhoto(src, false);
    if (!picked) return;
    setPhotoPreview(picked);
  };

  const confirmSendPhoto = async (forceNormal = false) => {
    const picked = photoPreview;
    if (!picked) return;
    if (viewOnceOn) {
      const vo = await makeChatPhoto(picked, VIEW_ONCE_MAX_B64);
      if (!vo) {
        Alert.alert(copy.photoAlertTitle, copy.photoTooLargeError);
        return;
      }
      const sentVo = await richChatEngine.sendViewOnce(vo.b64, vo.w, vo.h, { to: peerId, hint: cc.viewOnceHint });
      if (sentVo) {
        setPhotoPreview(null);
        setViewOnceOn(false);
        scrollToLatest();
      } else Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
      return;
    }
    const small = await makeChatPhoto(picked, MAX_PHOTO_B64);
    if (!small) {
      Alert.alert(copy.photoAlertTitle, copy.photoTooLargeError);
      return;
    }
    let hdOpts: { hdJpegB64: string; hdW: number; hdH: number; hdPlan: 'hd_fast' | 'hd_ble' } | undefined;
    if (hdOnRef.current && !forceNormal) {
      const fast = await p2pMeshController.hasFastMediaLink();
      const plan = planHdPhoto({ hdRequested: true, hasFastLink: fast });
      if (plan === 'hd_fast') {
        const hd = await makeChatPhoto(picked, HD_PHOTO_FAST_MAX_B64, HD_PHOTO_FAST_LADDER);
        if (hd && isWorthHdUpgrade(small.b64.length, hd.b64.length, Math.max(small.w, small.h), Math.max(hd.w, hd.h))) {
          hdOpts = { hdJpegB64: hd.b64, hdW: hd.w, hdH: hd.h, hdPlan: 'hd_fast' };
        }
      } else if (plan === 'hd_ble') {
        const hd = await makeChatPhoto(picked, HD_PHOTO_BLE_MAX_B64, HD_PHOTO_BLE_LADDER);
        const worth = Boolean(
          hd && isWorthHdUpgrade(small.b64.length, hd.b64.length, Math.max(small.w, small.h), Math.max(hd.w, hd.h)),
        );
        if (!hd || !worth) {
          Alert.alert(copy.hdWaitFastTitle, copy.hdWaitFastBody, [
            { text: copy.hdSendNormalNow, onPress: () => void confirmSendPhoto(true) },
            { text: copy.hdKeepWaiting, style: 'cancel' },
          ]);
          return;
        }
        hdOpts = { hdJpegB64: hd.b64, hdW: hd.w, hdH: hd.h, hdPlan: 'hd_ble' };
      }
    }
    const sent = await p2pMeshController.sendPhoto(small.b64, small.w, small.h, {
      to: peerId,
      caption: draft.trim() || undefined,
      replyTo: replyPayload(),
      ...hdOpts,
    });
    if (sent) {
      setPhotoPreview(null);
      setDraft('');
      setReplyTo(null);
      scrollToLatest();
    } else {
      Alert.alert(copy.notSentTitle, copy.createOrJoinGroupFirst);
    }
  };

  const shareMessageOutside = async (m: MeshMessage) => {
    if (!group) return;
    const link = await buildMessageLink(group, {
      id: m.id,
      senderId: m.senderId,
      senderName: m.senderName,
      text: m.text ?? '',
      timestampMs: m.timestampMs,
    });
    if (!link) {
      Alert.alert(strings.shareMsgOutsideAction, strings.shareMsgTooLong);
      return;
    }
    const body = strings.shareMsgBody
      .replace('{name}', m.senderName || strings.obDefaultName)
      .replace('{group}', group.groupName)
      .replace('{text}', m.text ?? '')
      .replace('{link}', link);
    try {
      await Share.share({ message: body });
    } catch {
      /* user closed the share sheet */
    }
  };

  const deleteForMeNow = (m: MeshMessage) => {
    void mediaStore.remove(m.opusUri);
    void mediaStore.remove(m.imageUri);
    deleteMessage(m.id);
  };
  const canDeleteForAll = (m: MeshMessage) =>
    canOfferDeleteForEveryone({ senderId: m.senderId, ts: m.timestampMs, groupId: m.groupId, toId: m.toId, type: m.type, deletedForAll: m.deletedForAll }, selfId, Date.now(), isGroup ? group : null);
  const confirmDeleteForAll = (m: MeshMessage, done?: () => void) => {
    const adminDeletesOther = m.senderId !== selfId;
    Alert.alert(strings.chatDeleteForEveryone, adminDeletesOther ? ui140(language).adminDeleteConfirm : strings.chatDeleteForEveryoneConfirm, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.deleteBtn,
        style: 'destructive',
        onPress: () => {
          // Re-check at confirmation: the message may have changed while the prompt was open.
          const live = useMeshStore.getState().messages.find((x) => x.id === m.id);
          if (!live || !canDeleteForAll(live)) return;
          done?.();
          void p2pMeshController.sendDeleteForEveryone(m.id, m.toId ?? peerId);
        },
      },
    ]);
  };

  const actionsFor = (m: MeshMessage): ActionItem[] => {
    const items: ActionItem[] = [];
    if (m.type !== 'system') {
      items.push({ key: 'reply', label: copy.actionReply, icon: 'arrow-undo', onPress: () => setReplyTo(m) });
    }
    if (isGroup && m.type !== 'system' && m.senderId !== selfId && !m.deletedForAll && group) {
      items.push({
        key: 'replyPriv',
        label: cc.replyPrivately,
        icon: 'chatbubble-ellipses-outline',
        onPress: () => openThread({ pathname: '/(modals)/thread', params: { id: groupDmThreadId(group.groupId, m.senderId), replyId: m.id } }),
      });
    }
    if (m.text) {
      items.push({
        key: 'copy',
        label: copy.actionCopyText,
        icon: 'copy',
        onPress: () => void Clipboard.setStringAsync(m.text ?? ''),
      });
    }
    if (canOfferListen(m, selfId)) {
      // §99 step 3, A20 (U035): read a received message aloud on request (phone TTS; never in quiet mode).
      const s3 = step3Strings(language);
      items.push({
        key: 'listen',
        label: s3.listen,
        icon: 'volume-high',
        onPress: () =>
          void listenToMessage({
            m,
            template: strings.elderlyTtsMessageFrom,
            quiet: useAppStore.getState().quietMode === true,
            speak: (text) => elderlyAnnouncer.speakNow(text),
          }).then((r) => {
            if (r === 'quiet_mode') Alert.alert(s3.listen, s3.listenQuiet);
            else if (r === 'tts_unavailable') Alert.alert(s3.listen, s3.listenUnavailable);
          }),
      });
    }
    if (m.type === 'voice' && m.senderId === selfId) {
      items.push({
        key: 'cap',
        label: m.text ? copy.actionEditVoiceText : copy.actionAddVoiceText,
        icon: 'text',
        onPress: () => {
          setCaptionReview(false);
          setCaptionDraft(m.text ?? '');
          setCaptionFor(m);
        },
      });
    }
    if (m.type !== 'system' && !m.deletedForAll) {
      items.push({
        key: 'star',
        label: m.starred ? strings.chatUnstarAction : strings.chatStarAction,
        icon: m.starred ? 'star' : 'star-outline',
        onPress: () => toggleStar(m.id),
      });
      items.push({
        key: 'pin',
        label: pinId === m.id ? strings.chatUnpinAction : strings.chatPinAction,
        icon: 'pin',
        onPress: () => (pinId === m.id ? unpinMessage(thread) : pinMessage(thread, m.id)),
      });
      if (richChatEngine.canPinForAll(m)) {
        const pinnedForAll = pinId === m.id && m.pinnedBy !== undefined;
        items.push({
          key: 'pinAll',
          label: pinnedForAll ? cc.unpinForAll : cc.pinForAll,
          icon: 'pin-outline',
          onPress: () => void richChatEngine.pinForAll(m, pinnedForAll),
        });
      }
      if (m.type === 'text' && m.text && group && !m.toId && !m.e2e) {
        // v11.3.0: share-a-message fallback — sealed group link through the system share sheet.
        items.push({
          key: 'shareOut',
          label: strings.shareMsgOutsideAction,
          icon: 'share-outline',
          onPress: () => void shareMessageOutside(m),
        });
      }
      if(groupShareAllowed(m)) items.push({
        key: 'forward',
        label: strings.chatForwardAction,
        icon: 'arrow-redo',
        onPress: () => {
          setForwardIds([m.id]);
          setForwardOpen(true);
        },
      });
      items.push({
        key: 'select',
        label: strings.chatSelectAction,
        icon: 'checkmark-circle-outline',
        onPress: () => {
          setSelectMode(true);
          setSelected({ [m.id]: true });
        },
      });
    }
    if (m.senderId === selfId && m.type === 'text' && !m.deletedForAll && canApplyEdit({ senderId: m.senderId, ts: m.timestampMs }, selfId, Date.now())) {
      items.push({
        key: 'edit',
        label: strings.chatEditAction,
        icon: 'pencil',
        onPress: () => {
          setEditingId(m.id);
          setDraft(m.text ?? '');
          requestAnimationFrame(() => inputRef.current?.focus());
        },
      });
    }
    if (m.senderId === selfId && m.type !== 'system') {
      items.push({ key: 'info', label: copy.actionMessageInfo, icon: 'information-circle', onPress: () => setInfoFor(m) });
    }
    if (canDeleteForAll(m)) {
      items.push({
        key: 'delAll',
        label: strings.chatDeleteForEveryone,
        icon: 'trash-bin',
        danger: true,
        onPress: () => confirmDeleteForAll(m),
      });
    }
    items.push({
      key: 'del',
      label: copy.actionDeleteForMe,
      icon: 'trash',
      danger: true,
      onPress: () => deleteForMeNow(m),
    });
    return items;
  };

  const renderMsg = (m: MeshMessage, index: number) => {
    const mine = m.senderId === selfId;
    const isSystem = m.type === 'system' || m.type === 'rollcall' || m.type === 'chime' || m.type === 'anchor';
    if (isSystem) {
      return (
        <View style={styles.sysWrap}>
          <Text style={styles.sysTxt} allowFontScaling>
            {m.type === 'anchor' ? copy.anchorSavedLabel(m.senderName, m.anchorLabel ?? '') : m.type === 'system' ? localizeSystemNotice(m, language) : m.text}
          </Text>
        </View>
      );
    }
    const older = displayRows[index + 1];
    const firstOfRun = !(older && older.kind === 'msg' && older.msg.senderId === m.senderId);
    const senderGroupId = m.groupId ?? parseThreadId(thread).groupId ?? group?.groupId;
    const senderName = senderGroupId === group?.groupId ? nameOf(m.senderId, m.senderName) : m.senderName;
    const nameColor = NAME_COLORS[m.senderId % NAME_COLORS.length];
    const reactionEntries = Object.entries(m.reactions ?? {});
    const isSelected = !!selected[m.id];
    const bubbleInk = { color: mine ? X.bubbleOutText : X.bubbleInText };
    const bubble = (
      <Pressable
        onPress={() => {
          if (selectMode) {
            setSelected((s) => {
              const next = { ...s };
              if (next[m.id]) delete next[m.id];
              else next[m.id] = true;
              return next;
            });
            return;
          }
        }}
        onLongPress={() => {
          void Haptics.selectionAsync();
          if (selectMode) return;
          setSheetFor(m);
        }}
        delayLongPress={350}
        style={[
          bubbleStyle(mine, firstOfRun, rtl, isGroup && !mine),
          mine ? styles.mine : styles.theirs,
          isSelected && { borderWidth: 2, borderColor: PlatinumTheme.colors.cyan },
        ]}
      >
        {m.starred ? (
          <Text style={{ color: PlatinumTheme.colors.gold, fontSize: 12, fontWeight: '700' }} allowFontScaling>
            ★ {strings.chatStarredFilter}
          </Text>
        ) : null}
        {m.forwarded && !m.deletedForAll ? (
          <Text style={{ color: PlatinumTheme.colors.textMuted, fontSize: 12, fontStyle: 'italic', fontWeight: '700' }} allowFontScaling>
            {strings.chatForwardedLabel}
          </Text>
        ) : null}
        {!mine && isGroup ? (
          <Pressable onPress={() => {
            if (!selectMode) openMemberProfile(m.senderId, senderGroupId);
          }} accessibilityRole="button" hitSlop={6} testID="senderNameProfile">
            <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.sender, textAlignStyle, { color: nameColor }]} allowFontScaling>
              {senderLabel(senderName, m.senderId, profile.displayName, strings.obDefaultName)}
            </Text>
          </Pressable>
        ) : null}
        {m.replyTo && !m.deletedForAll ? (
          <Pressable
            style={styles.quote}
            onPress={() => {
              const idx = displayRows.findIndex((r) => r.kind === 'msg' && r.msg.id === m.replyTo?.id);
              if (idx >= 0) listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
            }}
          >
            <Text style={[styles.quoteName, textAlignStyle]} allowFontScaling>
              {m.replyTo.senderName}
            </Text>
            <Text style={[styles.quoteTxt, textAlignStyle]} numberOfLines={2} allowFontScaling>
              {m.replyTo.preview}
            </Text>
          </Pressable>
        ) : null}
        {m.deletedForAll ? (
          <Text style={[styles.text, textAlignStyle, { fontStyle: 'italic', color: PlatinumTheme.colors.textMuted }]} allowFontScaling>
            {m.deletedById === selfId ? ui140(language).youDeleted : m.deletedByAdmin ? ui140(language).deletedByAdmin : strings.chatDeletedTombstone}
          </Text>
        ) : m.poll ? (
          <PollCard msg={m} selfId={selfId} mine={mine} onVote={(ch) => void richChatEngine.vote(m.id, ch)} />
        ) : m.sticker ? (
          <StickerView id={m.sticker} fallback={m.text} />
        ) : m.viewOnce ? (
          <ViewOnceBubble msg={m} mine={mine} onOpen={() => setVoViewer(m)} />
        ) : m.live ? (
          <LiveLocationCard
            msg={m}
            mine={mine}
            now={now}
            onOpenMap={() => openLocation(m.live?.lat ?? m.location?.lat ?? 0, m.live?.lng ?? m.location?.lng ?? 0)}
            onStop={() => void richChatEngine.stopLiveLocation(m.id)}
          />
        ) : m.bulk ? (
          <BulkMediaCard msg={m} mine={mine} onDownload={() => void requestDownload(m)} />
        ) : m.location ? (
          <TouchableOpacity onPress={() => openLocation(m.location!.lat, m.location!.lng)} accessibilityRole="button">
            <Text style={[styles.text, textAlignStyle, bubbleInk]} allowFontScaling>
              📍 {m.location.label ?? `${m.location.lat.toFixed(5)}, ${m.location.lng.toFixed(5)}`}
            </Text>
            <Text style={{ color: PlatinumTheme.colors.cyan, fontSize: 12, fontWeight: '700' }} allowFontScaling>
              {cc.openMap}
            </Text>
          </TouchableOpacity>
        ) : m.contact ? (
          <Text style={[styles.text, textAlignStyle, bubbleInk]} allowFontScaling>
            👤 {m.contact.name}
            {m.contact.userId ? ` · ${m.contact.userId}` : ''}
          </Text>
        ) : m.file ? (
          <Text style={[styles.text, textAlignStyle, bubbleInk]} allowFontScaling>
            📎 {m.file.name} ({Math.max(1, Math.round(m.file.size / 1024))} KB)
          </Text>
        ) : m.type === 'voice' ? (
          <>
            <VoiceBubble msg={m} mine={mine} />
            {m.text ? (
              <Text style={[styles.caption, textAlignStyle]} allowFontScaling>
                {m.text}
              </Text>
            ) : null}
            {m.text && m.captionAuto ? (
              <Text style={[styles.captionAuto, textAlignStyle]} allowFontScaling>
                {captionStrings(language).autoCaption}
              </Text>
            ) : null}
          </>
        ) : m.type === 'photo' ? (
          <TouchableOpacity
            onPress={() => m.imageUri && !m.viewOnce && setViewerFor({ id: m.id, senderId: m.senderId, uri: m.imageUri })}
            onLongPress={()=>{if(!selectMode){void Haptics.selectionAsync();setSheetFor(m);}}} delayLongPress={350}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={copy.viewPhotoA11yLabel}
          >
            {m.imageUri ? (
              <View>
                <Image
                  source={{ uri: m.imageUri }}
                  style={[styles.photo, m.imageW && m.imageH ? { aspectRatio: m.imageW / m.imageH } : null]}
                  resizeMode="cover"
                />
                {m.mediaQuality === 'hd' ? (
                  <View style={styles.hdBadge}>
                    <Text style={styles.hdBadgeTxt}>{copy.hdBadge}</Text>
                  </View>
                ) : null}
              </View>
            ) : (
              <Text style={[styles.text, textAlignStyle, bubbleInk]} allowFontScaling>
                {copy.photoAttachmentFallback}
              </Text>
            )}
            {m.text ? (
              <Text style={[styles.text, textAlignStyle, bubbleInk]} allowFontScaling>
                {m.text}
              </Text>
            ) : null}
          </TouchableOpacity>
        ) : (
          <>
            <Text style={[styles.text, textAlignStyle, bubbleInk, isJumboEmoji(m.text) && styles.jumbo]} allowFontScaling>
              {m.text}
            </Text>
            {m.text ? <LinkPreviewCard text={m.text} mine={mine} /> : null}
          </>
        )}
        {reactionEntries.length > 0 && !m.deletedForAll ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            {Object.entries(
              reactionEntries.reduce<Record<string, number[]>>((acc, [mid, emoji]) => {
                const list = acc[emoji] ?? [];
                list.push(Number(mid));
                acc[emoji] = list;
                return acc;
              }, {}),
            ).map(([emoji, ids]) => {
              const mineReacted = ids.includes(selfId);
              return (
                <TouchableOpacity
                  key={emoji}
                  onPress={() => void p2pMeshController.sendReaction(m.id, emoji, mineReacted, m.toId ?? peerId)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 12,
                    backgroundColor: mineReacted ? X.primarySoft : PlatinumTheme.colors.surface,
                    borderWidth: 1,
                    borderColor: mineReacted ? PlatinumTheme.colors.gold : PlatinumTheme.colors.border,
                  }}
                >
                  <Text style={{ fontSize: 13 }}>{emoji}</Text>
                  <Text style={{ color: bubbleInk.color, fontSize: 12, fontWeight: '700' }}>{ids.length}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}
        <View style={[styles.footer, rowDirStyle]}>
          {m.toId !== undefined && m.e2e ? <Ionicons name="lock-closed" size={10} color={PlatinumTheme.colors.textMuted} /> : null}
          {m.editedAtMs && !m.deletedForAll ? (
            <Text style={[styles.time, { color: mine ? X.bubbleOutText : PlatinumTheme.colors.textMuted, opacity: mine ? 0.78 : 1 }]} allowFontScaling>
              {strings.chatEditedLabel}
            </Text>
          ) : null}
          <Text numberOfLines={1} style={[styles.time, { flexShrink: 0, color: mine ? X.bubbleOutText : PlatinumTheme.colors.textMuted, opacity: mine ? 0.78 : 1 }]} allowFontScaling>
            {clockLabel(m.timestampMs)}
          </Text>
          {mine ? (
            // QA 2026-12-01: tick and status label side by side (stacked, the tick crowded the time).
            <View style={[styles.statusRow, rowDirStyle]}>
              <Ticks msgId={m.id} />
              <DeliveryStatus msgId={m.id} />
            </View>
          ) : null}
        </View>
      </Pressable>
    );
    return (
      <View style={[styles.msgRow, mine ? styles.rowMine : styles.rowTheirs, rowDirStyle]}>
        {selectMode ? (
          <Ionicons name={isSelected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={isSelected ? PlatinumTheme.colors.gold : PlatinumTheme.colors.textMuted} style={{ marginTop: 10 }} />
        ) : null}
        {!mine && isGroup ? (
          <View style={{ width: 30 }}>{firstOfRun ? <ProfileAvatar memberId={m.senderId} name={senderName} size={30} groupId={senderGroupId} /> : null}</View>
        ) : null}
        <SwipeableMessageRow disabled={selectMode || m.deletedForAll} onReply={() => setReplyTo(m)} side={mine ? (rtl ? 'start' : 'end') : rtl ? 'end' : 'start'}>
          {bubble}
        </SwipeableMessageRow>
      </View>
    );
  };

  const recSecs = rec ? Math.floor((now - rec.startMs) / 1000) : 0;

  useEffect(() => {
    if (!rec || rec.cancel) return;
    const maxMs = (hdOn ? HD_VOICE_FAST_SEC : HD_VOICE_NORMAL_SEC) * 1000;
    const left = rec.startMs + maxMs - Date.now();
    const timer = setTimeout(() => void finishRec(), Math.max(0, left));
    return () => clearTimeout(timer);
  }, [rec, hdOn]);
  const displayRows = useMemo(() => {
    const src = starredOnly ? msgs.filter((m) => m.starred) : msgs;
    return withDaySeparators(sortMessagesNewestFirst(src), now);
  }, [msgs, starredOnly, Math.floor(now / 60000)]);
  const searchHits = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return [] as number[];
    const hits: number[] = [];
    displayRows.forEach((row, i) => {
      if (row.kind === 'msg' && (row.msg.text ?? '').toLowerCase().includes(q)) hits.push(i);
    });
    return hits;
  }, [displayRows, searchQ]);
  useEffect(() => {
    if (typeof focus !== 'string' || !focus) return;
    const idx = displayRows.findIndex((r) => r.kind === 'msg' && r.msg.id === focus);
    if (idx < 0) return;
    const timer = setTimeout(() => listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.4 }), 350);
    return () => clearTimeout(timer);
  }, [focus]);
  const pinnedMsg = pinId ? msgs.find((m) => m.id === pinId) : undefined;
  const selectedIds = Object.keys(selected).filter((id) => selected[id]);
  const unreadCount = msgs.filter((m) => m.senderId !== selfId && (m.receivedMs ?? m.timestampMs) > (useChatStore.getState().lastReadMs[thread] ?? 0)).length;

  const peopleForInfo: ChatPerson[] = useMemo(
    () => Object.values(members).map((m) => ({ memberId: m.memberId, displayName: m.name })),
    [members],
  );
  const myCard: ChatPerson = {
    memberId: selfId,
    displayName: profile.displayName || strings.meFallback,
    userId: profile.userId,
  };
  const forwardTargets: ForwardTarget[] = useMemo(() => {
    const targets: ForwardTarget[] = groups.filter(g=>g.groupId===activeGroupId).map((g) => ({
      id: `g:${g.groupId}`,
      title: g.groupName,
      subtitle: strings.groupChat,
      isGroup: true,
    }));
    for (const m of mentionCandidates) {
      targets.push({
        id: `dm:${m.memberId}`,
        title: m.displayName,
        subtitle: strings.i18nDirectMessage,
        isGroup: false,
        memberId: m.memberId,
      });
    }
    return targets;
  }, [groups, activeGroupId, mentionCandidates, strings]);

  const forwarding=useRef(false);
  const viewerMessage=()=>viewerFor?boundGroupPhoto(useMeshStore.getState().messages.find(m=>m.id===viewerFor.id),viewerFor):undefined;
  const photoCopyAllowed=(m:MeshMessage)=>groupPhotoCopyAllowed(m,{documentDirectory:ChatFS.documentDirectory,
    belongs:x=>messageBelongsToThread(x as MeshMessage,thread,activeGroupId,selfId),
    blocked:id=>!!group&&isBlocked(useChatPrefsStore.getState().blocked,group.groupId,id)});
  function photoExportable(){
    const m=viewerMessage();
    return !!viewer && !!m && m.imageUri===viewer&&groupShareAllowed(m)&&m.type==='photo'&&messageBelongsToThread(m,thread,activeGroupId,selfId)&&photoCopyAllowed(m);
  }
  const pv=photoViewerStrings(language);
  const viewerActions=viewerFor?groupPhotoViewerActions<MeshMessage>({
    bind:viewerFor,
    live:id=>useMeshStore.getState().messages.find(m=>m.id===id),
    copyAllowed:photoCopyAllowed,
    deleteAllAllowed:canDeleteForAll,
    labels:{forward:strings.chatForwardAction,deleteMe:copy.actionDeleteForMe,deleteAll:strings.chatDeleteForEveryone},
    // The existing forward flow: trusted picker, recipient verification, and handleForward's integrity re-read.
    forward:id=>{setViewerFor(null);setForwardIds([id]);setForwardOpen(true);},
    deleteForMe:m=>Alert.alert(copy.actionDeleteForMe,pv.deleteConfirm,[{text:strings.cancel,style:'cancel'},
      {text:strings.deleteBtn,style:'destructive',onPress:()=>{const live=viewerMessage();if(live&&live.id===m.id){setViewerFor(null);deleteForMeNow(live);}}}]),
    deleteForAll:m=>confirmDeleteForAll(m,()=>setViewerFor(null)),
  }):undefined;
  const viewerSource=viewerMessage();
  // The photo was deleted (here or for everyone) or changed while open: close instead of showing stale media.
  useEffect(()=>{if(viewerFor&&!viewerSource)setViewerFor(null);},[viewerFor,viewerSource]);
  const handleForward = async (target: ForwardTarget) => {
    if(forwarding.current)return;
    const to = target.isGroup ? undefined : target.memberId;
    if (forwardIds.some(id => all.find(message => message.id === id)?.toId !== undefined)) {
      Alert.alert(copy.notSentTitle, 'Confidential group messages cannot be forwarded.');
      return;
    }
    const origin=captureOperationOrigin();
    const valid=()=>{
      const next=useMeshStore.getState().group;
      return !!origin?.pk&&operationOriginCurrent(origin)&&!!group&&next?.groupId===group.groupId&&next.groupKeyBase64===group.groupKeyBase64&&
        (target.isGroup?target.id==='g:'+group.groupId:to!==undefined&&to!==selfId&&target.id==='dm:'+to&&
          !isBlocked(useChatPrefsStore.getState().blocked,group.groupId,to)&&p2pMeshController.canSendConfidential(to));
    };
    if(!valid())return Alert.alert(copy.notSentTitle,'Check this group and verify the recipient’s safety number before forwarding.');
    if(!forwardIds.length||forwardIds.some(id=>!msgs.some(m=>m.id===id&&groupShareAllowed(m)))){
      Alert.alert(copy.notSentTitle,'Only ordinary messages and completed media can be forwarded.');return;
    }
    forwarding.current=true;
    let count=0;
    try{
      for(const id of forwardIds){
        const src=msgs.find(m=>m.id===id);
        const stillCurrent=()=>valid()&&useMeshStore.getState().messages.some(m=>m===src&&groupShareAllowed(m));
        if(!src||!stillCurrent())throw Error();
        const opts={to,forwarded:true};
        let queued;
        if(src.type==='photo'){
          if(!src.imageUri||!localMedia(src.imageUri,ChatFS.documentDirectory,'jpg')||!src.imageW||!src.imageH)throw Error();
          let b64=await mediaStore.readBase64(src.imageUri);
          if(!b64||!stillCurrent())throw Error();
          let w=src.imageW,h=src.imageH;
          if(b64.length>MAX_PHOTO_B64){
            const sized=await makeChatPhoto({uri:src.imageUri,width:w,height:h},MAX_PHOTO_B64);
            if(!sized||!stillCurrent())throw Error();
            b64=sized.b64;w=sized.w;h=sized.h;
          }
          queued=await p2pMeshController.sendPhoto(b64,w,h,{...opts,caption:src.text});
        }else if(src.type==='voice'){
          const opus=src.opusBase64||(src.opusUri&&localMedia(src.opusUri,ChatFS.documentDirectory,'opus64')?await mediaStore.readText(src.opusUri):null);
          if(!opus||opus.length>180000||!src.voiceDurationSec||!stillCurrent())throw Error();
          queued=await p2pMeshController.sendOpusVoiceNote(src.voiceDurationSec,undefined,opus,opts);
        }else if(src.location) queued=await p2pMeshController.sendLocationShare(src.location,opts);
        else if(src.contact) queued=await p2pMeshController.sendContactShare(src.contact,opts);
        else if(src.file) queued=await p2pMeshController.sendFileShare(src.file,opts);
        else if(src.text) queued=await p2pMeshController.sendTextMessage(src.text,opts);
        if(!queued)throw Error();
        count++;
      }
      Alert.alert('Queued for '+target.title,'Check delivery in the destination chat.');
    }catch{
      Alert.alert(copy.notSentTitle,count+' of '+forwardIds.length+' queued. Check that the originals are available and the recipient is verified.');
    }finally{
      forwarding.current=false;
      setForwardOpen(false);
      setForwardIds([]);
      setSelectMode(false);
      setSelected({});
    }
  };


  const topInset = useSafeAreaInsets().top;
  const headerLayout = threadHeaderLayout({ isGroup, canAddMembers: !!(isGroup && group && canAddMembers(group, selfId)), hasPeer: !isGroup && !!peerId });
  const mentionQuery = draft.slice(draft.lastIndexOf('@') + 1).toLowerCase();
  const mentionMatches = mentionCandidates.filter((m) => m.displayName.toLowerCase().includes(mentionQuery)).slice(0, 8);

  if (!isCurrentConversationRoute(thread, group?.groupId, selfId)) {
    return <View accessibilityRole="alert" style={{ flex: 1, padding: 24, justifyContent: 'center' }}>
      <Text>{'This conversation does not match the active group.'}</Text>
      <Pressable accessibilityRole="button" onPress={() => router.back()}><Text>{'Back'}</Text></Pressable>
    </View>;
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {!isGroup && peerId !== undefined && group?.groupId ?
        <GuardianThreadPanel group={parseThreadId(thread).groupId ?? group.groupId} peer={peerId} textColor={PlatinumTheme.colors.textMuted} /> : null}
      <View style={[styles.header, rowDirStyle, { paddingTop: topInset + 6 }]}>
        <View style={[styles.headerIdentity, rowDirStyle, stackHeader && styles.headerWideRow]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel={copy.backA11yLabel}
        >
          <Ionicons name={rtl ? 'arrow-forward' : 'arrow-back'} size={24} color={X.appBarText} />
        </TouchableOpacity>
        <Pressable
          onPress={() => (isGroup ? router.push({ pathname: '/(modals)/group-roster', params: { fromThread: thread } }) : peerId ? openMemberProfile(peerId, group?.groupId) : undefined)}
          accessibilityRole="button"
          accessibilityLabel={isGroup ? ui140(language).groupInfo : ui140(language).profile}
          hitSlop={4}
        >
          <Avatar memberId={peerId} name={title} size={40} group={isGroup} online={peerOnline} />
        </Pressable>
        <TouchableOpacity
          style={styles.headerTitleWrap}
          onPress={() => (isGroup ? router.push({ pathname: '/(modals)/group-roster', params: { fromThread: thread } }) : peerId ? openMemberProfile(peerId, group?.groupId) : router.push('/(modals)/connection-status'))}
          accessibilityRole="button"
          accessibilityLabel={`${isGroup ? ui140(language).groupInfo : peerId ? ui140(language).profile : copy.connectionStatusA11yLabel}${muted ? `. ${qaPolish(language).mutedA11y}` : ''}`}
        >
          <View style={[styles.hTitleRow, rowDirStyle]}>
            <Text style={[styles.hTitle, textAlignStyle]} allowFontScaling numberOfLines={2}>
              {title}
            </Text>
            {muted ? <Ionicons name="notifications-off" size={14} color={hexA(X.appBarText, 0.7)} /> : null}
          </View>
          <Text
            numberOfLines={2} style={[styles.hSub, textAlignStyle, typingNames.length > 0 && { color: pickReadable([PlatinumTheme.colors.emerald, X.appBarText], X.appBar) }]}
            allowFontScaling
          >
            {subtitle}
          </Text>
        </TouchableOpacity>
        </View>
        <View style={[styles.headerActions, rowDirStyle, stackHeader && styles.headerWideRow]}>
        {headerLayout.icons.includes('walkie') ? (
          <TouchableOpacity
            testID="headerWalkie"
            onPress={() => router.push('/(modals)/walkie')}
            style={styles.headerBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.walkieOpenFull}
          >
            <Ionicons name="mic-outline" size={22} color={X.appBarText} />
          </TouchableOpacity>
        ) : null}
        {headerLayout.icons.includes('call') && peerId ? <CallButton memberId={peerId} phone={members[peerId]?.phone ?? null} name={title} size="icon" /> : null}
        {/* QA 2026-12-01: add members, search and mute moved into this overflow menu so the title is readable. */}
        <TouchableOpacity
          testID="headerMenu"
          onPress={() => setMenuOpen(true)}
          style={styles.headerBtn}
          accessibilityRole="button"
          accessibilityLabel={strings.i18nChatMenu}
        >
          <Ionicons name="ellipsis-vertical" size={20} color={X.appBarText} />
        </TouchableOpacity>
        </View>
      </View>
      {searchOpen ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 8 }}>
          <TextInput
            value={searchQ}
            onChangeText={(v) => { setSearchQ(v); setSearchIdx(0); }}
            placeholder={strings.chatSearchPlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            style={{ flex: 1, backgroundColor: PlatinumTheme.colors.surface, color: PlatinumTheme.colors.textPrimary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: PlatinumTheme.colors.border }}
            allowFontScaling
          />
          <Text style={{ color: PlatinumTheme.colors.textMuted, fontSize: 12 }}>{searchHits.length ? `${searchIdx + 1}/${searchHits.length}` : '0'}</Text>
          <TouchableOpacity
            onPress={() => {
              if (!searchHits.length) return;
              const next = (searchIdx + 1) % searchHits.length;
              setSearchIdx(next);
              const idx = searchHits[next];
              if (idx !== undefined) listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.4 });
            }}
          >
            <Ionicons name="chevron-down" size={20} color={PlatinumTheme.colors.gold} />
          </TouchableOpacity>
          {/* QA 2026-12-01: search now opens from the overflow menu, so the bar closes itself (was the header icon). */}
          <TouchableOpacity
            testID="threadSearchClose"
            onPress={closeSearch}
            style={styles.headerBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.close}
          >
            <Ionicons name="close" size={20} color={PlatinumTheme.colors.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}
      {pinnedMsg && !selectMode ? (
        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: PlatinumTheme.colors.surface, borderBottomWidth: 1, borderBottomColor: PlatinumTheme.colors.border }}
          onPress={() => {
            const idx = displayRows.findIndex((r) => r.kind === 'msg' && r.msg.id === pinnedMsg.id);
            if (idx >= 0) listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.3 });
          }}
        >
          <Ionicons name="pin" size={16} color={PlatinumTheme.colors.gold} />
          <Text style={{ color: PlatinumTheme.colors.textPrimary, flex: 1, fontSize: 12 }} numberOfLines={1} allowFontScaling>
            {pinnedMsg.deletedForAll ? strings.chatDeletedTombstone : pinnedMsg.poll?.q ?? (pinnedMsg.text || strings.chatPinnedBanner)}
            {pinnedMsg.pinnedBy !== undefined && pinnedMsg.pinnedBy !== selfId
              ? ` · ${fill(cc.pinnedBy, { name: nameOf(pinnedMsg.pinnedBy, members[pinnedMsg.pinnedBy]?.name ?? `#${pinnedMsg.pinnedBy}`) })}`
              : ''}
          </Text>
          <TouchableOpacity onPress={() => unpinMessage(thread)} accessibilityRole="button" accessibilityLabel={strings.chatUnpinAction}>
            <Ionicons name="close" size={16} color={PlatinumTheme.colors.textMuted} />
          </TouchableOpacity>
        </TouchableOpacity>
      ) : null}
      {selectMode ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: PlatinumTheme.colors.surface }}>
          <Text style={{ color: PlatinumTheme.colors.textPrimary, fontWeight: '700', flex: 1 }}>{selectedIds.length} selected</Text>
          <TouchableOpacity onPress={() => void Clipboard.setStringAsync(selectedIds.map((id) => all.find((m) => m.id === id)?.text).filter(Boolean).join('\n'))}>
            <Ionicons name="copy" size={20} color={PlatinumTheme.colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => selectedIds.forEach((id) => toggleStar(id))}>
            <Ionicons name="star" size={20} color={PlatinumTheme.colors.gold} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              setForwardIds(selectedIds);
              setForwardOpen(true);
            }}
          >
            <Ionicons name="arrow-redo" size={20} color={PlatinumTheme.colors.cyan} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              selectedIds.forEach((id) => {
                const m = all.find((x) => x.id === id);
                void mediaStore.remove(m?.opusUri);
                void mediaStore.remove(m?.imageUri);
                deleteMessage(id);
              });
              setSelectMode(false);
              setSelected({});
            }}
          >
            <Ionicons name="trash" size={20} color={X.dangerText} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setSelectMode(false); setSelected({}); }}>
            <Ionicons name="close" size={20} color={PlatinumTheme.colors.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}

      {!isGroup ? (
        <Text style={styles.e2eNote} allowFontScaling>
          {copy.privateChatBanner(peerName)}
        </Text>
      ) : null}
      {peerBlocked ? (
        <TouchableOpacity onPress={toggleBlockPeer} style={styles.blockedBanner} accessibilityRole="button">
          <Ionicons name="ban-outline" size={16} color={X.dangerText} />
          <Text style={[styles.blockedTxt, textAlignStyle]} allowFontScaling>{cc.blockedBanner}</Text>
        </TouchableOpacity>
      ) : null}

      <KeyboardSafeView
        style={styles.kav}
        bottomInsetApplied
        onKeyboardChange={handleKeyboardChange}
      >
        <FlatList
          ref={listRef}
          style={[styles.list, wall ? { backgroundColor: wall.bg } : null]}
          data={displayRows}
          inverted
          keyboardShouldPersistTaps="handled"
          onScroll={(e) => setScrolledUp(e.nativeEvent.contentOffset.y > 200)}
          scrollEventThrottle={16}
          keyExtractor={(r) => (r.kind === 'msg' ? r.msg.id : r.id)}
          contentContainerStyle={styles.listContent}
          renderItem={({ item, index }) =>
            item.kind === 'day' ? (
              <View style={styles.dayWrap}>
                <Text style={styles.day} allowFontScaling>
                  {copy.formatDayLabel(item.label)}
                </Text>
              </View>
            ) : (
              renderMsg(item.msg, index)
            )
          }
          ListEmptyComponent={
            <Text style={styles.empty} allowFontScaling>
              {copy.emptyPrompt(isGroup, peerName)}
            </Text>
          }
        />

        {scrolledUp ? (
          <TouchableOpacity
            onPress={scrollToLatest}
            style={{ position: 'absolute', right: 16, bottom: 8, width: 48, height: 48, borderRadius: 24, backgroundColor: PlatinumTheme.colors.surface, borderWidth: 1, borderColor: PlatinumTheme.colors.border, alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button"
            accessibilityLabel={strings.chatJumpToLatest}
          >
            <Ionicons name="chevron-down" size={22} color={PlatinumTheme.colors.cyan} />
            {unreadCount > 0 ? (
              <View style={{ position: 'absolute', top: -4, right: -4, backgroundColor: PlatinumTheme.colors.gold, borderRadius: 8, minWidth: 16, paddingHorizontal: 4 }}>
                <Text style={{ color: PlatinumTheme.colors.inkOnGold, fontSize: 12, fontWeight: '700' }}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        ) : null}

        {mentionOpen && mentionMatches.length > 0 ? (
          <View style={{ backgroundColor: PlatinumTheme.colors.surface, borderTopWidth: 1, borderColor: PlatinumTheme.colors.border, maxHeight: 160 }}>
            <ScrollView keyboardShouldPersistTaps="handled">
              {mentionMatches.map((m) => (
                <TouchableOpacity
                  key={m.memberId}
                  style={{ paddingHorizontal: 14, paddingVertical: 10 }}
                  onPress={() => {
                    const at = draft.lastIndexOf('@');
                    const next = `${draft.slice(0, at)}@${m.displayName} `;
                    setDraft(next);
                    setMentionOpen(false);
                  }}
                >
                  <Text style={{ color: PlatinumTheme.colors.textPrimary, fontWeight: '700' }}>@{m.displayName}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={[styles.chipBarWrap, { height: chipRowHeight }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.quickScroll}
            contentContainerStyle={[styles.quickRow, rowDirStyle]}
            keyboardShouldPersistTaps="always"
          >
            {quickReplies.map((q) => (
              <TouchableOpacity
                key={q.key}
                style={[styles.quick, { height: chipHeight }, q.isLost && styles.quickDanger]}
                onPress={() => void sendText(q.label, q.isLost)}
                accessibilityRole="button"
                accessibilityLabel={q.label}
              >
                <Text
                  style={[styles.quickTxt, q.isLost && styles.quickDangerTxt]}
                  numberOfLines={2}
                  allowFontScaling
                >
                  {q.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {draft.trim().length > CHAT_TEXT_MAX_CHARS ? (
          <Text testID="chat-too-long" style={[styles.tooLongTxt, textAlignStyle]} accessibilityLiveRegion="polite" allowFontScaling>
            {chatTooLongText(draft.trim().length)}
          </Text>
        ) : null}

        {replyTo ? (
          <View style={[styles.replyBar, rowDirStyle]}>
            <View style={styles.replyAccent} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.quoteName, textAlignStyle]} allowFontScaling>
                {copy.replyingToLabel(replyTo.senderId, replyTo.senderName, selfId)}
              </Text>
              <Text style={[styles.quoteTxt, textAlignStyle]} numberOfLines={1} allowFontScaling>
                {copy.bubblePreview(replyTo)}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setReplyTo(null)}
              style={styles.replyCloseBtn}
              accessibilityRole="button"
              accessibilityLabel={copy.cancelReplyA11y}
            >
              <Ionicons name="close" size={22} color={PlatinumTheme.colors.textMuted} />
            </TouchableOpacity>
          </View>
        ) : null}

        <View style={[styles.inputBar, rowDirStyle]}>
          {rec ? (
            <View style={[styles.recBox, rowDirStyle]}>
              <Ionicons name="mic" size={20} color={rec.cancel ? PlatinumTheme.colors.textMuted : PlatinumTheme.colors.danger} />
              <Text style={styles.recTime} allowFontScaling>
                {formatDuration(recSecs)}
                {hdOn ? ` / ${formatDuration(HD_VOICE_FAST_SEC)}` : ''}
              </Text>
              <Text style={[styles.recHint, rec.cancel && { color: X.dangerText }]} allowFontScaling>
                {rec.cancel ? copy.releaseToCancel : copy.slideToCancel}
              </Text>
            </View>
          ) : (
            <View style={[styles.field, rowDirStyle]}>
              <TouchableOpacity
                onPress={() => {
                  setShowEmoji((prev) => {
                    const next = !prev;
                    if (next) Keyboard.dismiss();
                    else requestAnimationFrame(() => inputRef.current?.focus());
                    return next;
                  });
                }}
                style={styles.fieldBtn}
                accessibilityRole="button"
                accessibilityLabel={copy.emojiA11y}
                accessibilityState={{ expanded: showEmoji }}
              >
                <Ionicons name={showEmoji ? 'keypad-outline' : 'happy-outline'} size={24} color={PlatinumTheme.colors.textMuted} />
              </TouchableOpacity>
              <TextInput
                ref={inputRef}
                style={[styles.input, textAlignStyle]}
                placeholder={copy.messagePlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textMuted}
                value={draft}
                onChangeText={onDraftChange}
                multiline
                onFocus={() => setShowEmoji(false)}
                accessibilityLabel={copy.messagePlaceholder}
                allowFontScaling
              />
              <TouchableOpacity
                onPress={() => setHdOn((v) => !v)}
                style={styles.hdToggle}
                accessibilityRole="button"
                accessibilityLabel={copy.hdToggleA11y}
                accessibilityState={{ selected: hdOn }}
              >
                <View style={[styles.hdPill, hdOn && styles.hdToggleOn]}>
                  <Text style={[styles.hdToggleTxt, hdOn && styles.hdToggleTxtOn]} allowFontScaling>{copy.hdToggle}</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={attach}
                style={styles.fieldBtn}
                accessibilityRole="button"
                accessibilityLabel={copy.sendPhotoA11y}
              >
                <Ionicons name="camera-outline" size={24} color={PlatinumTheme.colors.textMuted} />
              </TouchableOpacity>
            </View>
          )}
          {draft.trim() && !rec ? (
            <TouchableOpacity
              style={styles.round}
              onPress={() => void sendText()}
              accessibilityRole="button"
              accessibilityLabel={copy.sendMessageA11y}
            >
              <Ionicons
                name="send"
                size={20}
                color={PlatinumTheme.colors.inkOnGold}
                style={rtl ? { transform: [{ scaleX: -1 }] } : undefined}
              />
            </TouchableOpacity>
          ) : (
            <View
              style={[styles.round, rec && styles.roundRec]}
              {...pan.panHandlers}
              accessibilityRole="button"
              accessibilityLabel={copy.holdToRecordA11y}
            >
              <Ionicons name="mic" size={22} color={PlatinumTheme.colors.inkOnGold} />
            </View>
          )}
        </View>
        {showEmoji ? (
          <EmojiPanel
            onPick={(e) => {
              if (emojiReactFor) {
                void p2pMeshController.sendReaction(emojiReactFor.id, e, emojiReactFor.reactions?.[selfId] === e, emojiReactFor.toId ?? peerId);
                setEmojiReactFor(null);
                setShowEmoji(false);
                return;
              }
              setDraft((d) => d + e);
            }}
            onSticker={emojiReactFor ? undefined : (stk) => void sendSticker(stk)}
          />
        ) : null}
      </KeyboardSafeView>

      <MessageActions
        visible={!!sheetFor}
        title={sheetFor ? copy.bubblePreview(sheetFor) : undefined}
        items={sheetFor ? actionsFor(sheetFor) : []}
        onClose={() => setSheetFor(null)}
        showReactions={!!sheetFor && !sheetFor.deletedForAll && sheetFor.type !== 'system'}
        myReactions={sheetFor?.reactions?.[selfId] ? [sheetFor.reactions[selfId] as string] : []}
        onSelectReaction={(emoji) => {
          if (sheetFor) void p2pMeshController.sendReaction(sheetFor.id, emoji, sheetFor.reactions?.[selfId] === emoji, sheetFor.toId ?? peerId);
        }}
        onOpenFullEmoji={() => {
          if (sheetFor) setEmojiReactFor(sheetFor);
          setShowEmoji(true);
        }}
      />

      <ChatPhotoViewer uri={viewer} allowCopy={photoExportable} onClose={()=>setViewerFor(null)} actions={viewerActions}
        info={viewerSource?{sender:viewerSource.senderId===selfId?strings.youLabel:viewerSource.senderName,time:viewerSource.timestampMs,
          bytes:viewerSource.compressedBytes,width:viewerSource.imageW,height:viewerSource.imageH}:undefined}/>

      <Modal visible={!!photoPreview} transparent animationType="fade" onRequestClose={() => setPhotoPreview(null)}>
        <View style={styles.capBackdrop}>
          <View style={styles.capCard}>
            <Text style={[styles.hTitle, textAlignStyle]} allowFontScaling>
              {copy.hdPreviewTitle}
            </Text>
            {photoPreview ? (
              <Image source={{ uri: photoPreview.uri }} style={styles.previewImg} resizeMode="contain" />
            ) : null}
            <View style={[styles.previewHdRow, rowDirStyle]}>
              <TouchableOpacity
                onPress={() => setHdOn((v) => !v)}
                style={[styles.hdToggle, { minWidth: 80 }]}
                accessibilityRole="button"
                accessibilityLabel={copy.hdToggleA11y}
                accessibilityState={{ selected: hdOn }}
              >
                <View style={[styles.hdPill, hdOn && styles.hdToggleOn]}>
                  <Text style={[styles.hdToggleTxt, hdOn && styles.hdToggleTxtOn]} allowFontScaling>{hdOn ? copy.hdOn : copy.hdOff}</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setViewOnceOn((v) => !v)}
                style={[styles.hdToggle, { minWidth: 80 }]}
                accessibilityRole="switch"
                accessibilityLabel={cc.viewOnce}
                accessibilityState={{ checked: viewOnceOn }}
              >
                <View style={[styles.hdPill, viewOnceOn && styles.hdToggleOn]}>
                  <Text style={[styles.hdToggleTxt, viewOnceOn && styles.hdToggleTxtOn]} allowFontScaling>① {cc.viewOnce}</Text>
                </View>
              </TouchableOpacity>
            </View>
            {viewOnceOn ? (
              <Text style={[styles.hSub, textAlignStyle]} allowFontScaling>{cc.viewOnceNote}</Text>
            ) : null}
            <View style={[styles.previewActions, rowDirStyle]}>
              <TouchableOpacity onPress={() => setPhotoPreview(null)} style={styles.previewBtn}>
                <Text style={styles.previewBtnGhost} allowFontScaling>
                  {copy.hdPreviewCancel}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => void confirmSendPhoto()} style={[styles.previewBtn, styles.previewBtnSend]}>
                <Text style={styles.previewBtnSendTxt} allowFontScaling>
                  {copy.hdPreviewSend}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!captionFor} transparent animationType="fade" onRequestClose={() => setCaptionFor(null)}>
        <KeyboardSafeView style={styles.capBackdrop} bottomInsetApplied={false}>
          <View style={styles.capCard}>
            <Text style={[styles.hTitle, textAlignStyle]} allowFontScaling>
              {captionReview ? vc.reviewTitle : copy.voiceCaptionTitle}
            </Text>
            <Text style={[styles.hSub, textAlignStyle]} allowFontScaling>
              {captionReview ? vc.reviewSub : copy.voiceCaptionSubtitle}
            </Text>
            <TextInput
              style={[styles.capInput, textAlignStyle]}
              value={captionDraft}
              onChangeText={setCaptionDraft}
              placeholder={copy.voiceCaptionPlaceholder}
              placeholderTextColor={PlatinumTheme.colors.textMuted}
              multiline
              autoFocus
              accessibilityLabel={copy.voiceCaptionPlaceholder}
              allowFontScaling
            />
            <View style={[styles.capActionsRow, rowDirStyle]}>
              <TouchableOpacity
                onPress={() => setCaptionFor(null)}
                style={styles.capBtn}
                accessibilityRole="button"
                accessibilityLabel={captionReview ? vc.skip : copy.voiceCaptionCancel}
              >
                <Text style={styles.capBtnTxt} allowFontScaling>
                  {captionReview ? vc.skip : copy.voiceCaptionCancel}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  const m = captionFor;
                  setCaptionFor(null);
                  if (m && captionDraft.trim()) void p2pMeshController.sendVoiceCaption(m.id, captionDraft, peerId);
                }}
                style={[styles.capBtn, { backgroundColor: PlatinumTheme.colors.emerald }]}
                accessibilityRole="button"
                accessibilityLabel={copy.voiceCaptionSend}
              >
                <Text style={[styles.capBtnTxt, { color: PlatinumTheme.colors.inkOnGold }]} allowFontScaling>
                  {copy.voiceCaptionSend}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardSafeView>
      </Modal>

      <MessageInfoModal
        visible={!!infoFor}
        message={infoFor}
        members={peopleForInfo}
        myId={selfId}
        onClose={() => setInfoFor(null)}
      />
      <ThreadHeaderMenuModal
        visible={menuOpen}
        disappearingSec={disappearingSec}
        starredOnly={starredOnly}
        muted={muted}
        meshConnectedCount={reachable.length}
        onChangeDisappearing={(sec) => setDisappearingSec(thread, sec)}
        onToggleStarredOnly={() => setStarredOnly((v) => !v)}
        onToggleMute={() => toggleMute(thread)}
        onOpenSearch={() => setSearchOpen(true)}
        addMembersLabel={headerLayout.menu.includes('addMembers') ? ui140(language).addMembers : undefined}
        onAddMembers={headerLayout.menu.includes('addMembers') && group ? () => router.push({ pathname: '/(modals)/group-edit', params: { groupId: group.groupId, addFriends: '1' } }) : undefined}
        onClose={() => setMenuOpen(false)}
        onOpenMedia={() => router.push({ pathname: '/(modals)/chat-search', params: { thread, title } })}
        onWallpaper={() => setWallpaperOpen(true)}
        onExport={() => void exportChat()}
        blockLabel={!isGroup ? fill(peerBlocked ? cc.unblock : cc.block, { name: peerName }) : undefined}
        onBlock={!isGroup ? toggleBlockPeer : undefined}
        reportLabel={!isGroup ? fill(cc.report, { name: peerName }) : undefined}
        onReport={!isGroup ? reportPeer : undefined}
      />
      <PollComposerModal visible={pollOpen} onClose={() => setPollOpen(false)} onSend={(p) => void sendPollMsg(p)} />
      <LiveDurationModal visible={liveOpen} onClose={() => setLiveOpen(false)} onPick={(ms) => void startLive(ms)} />
      <WallpaperModal
        visible={wallpaperOpen}
        current={wallpaperId}
        onClose={() => setWallpaperOpen(false)}
        onPick={(wid) => {
          setWallpaper(thread, wid);
          setWallpaperOpen(false);
        }}
      />
      <ViewOnceViewer
        msg={voViewer}
        onClose={(m) => {
          setVoViewer(null);
          void richChatEngine.markViewOnceOpened(m);
        }}
      />
      <AttachmentPickerModal
        visible={attachOpen}
        onClose={() => setAttachOpen(false)}
        onPickCamera={() => { setAttachOpen(false); void sendPhoto('camera'); }}
        onPickGallery={() => { setAttachOpen(false); void sendPhoto('library'); }}
        onShareLocation={() => { setAttachOpen(false); void shareLocation(); }}
        onOpenContactPicker={() => { setAttachOpen(false); setContactOpen(true); }}
        onOpenFilePicker={() => { setAttachOpen(false); setFileOpen(true); }}
        onPoll={() => { setAttachOpen(false); setPollOpen(true); }}
        onLiveLocation={() => { setAttachOpen(false); setLiveOpen(true); }}
        onVideo={() => { setAttachOpen(false); chooseVideo(); }}
        onDocument={() => { setAttachOpen(false); void pickDocument().then((f) => sendPickedFile(f, 'doc')); }}
      />
      <ContactShareModal
        visible={contactOpen}
        myCard={myCard}
        members={mentionCandidates}
        onSelect={(person) => void shareContact(person)}
        onClose={() => setContactOpen(false)}
      />
      <SmallFileShareModal
        visible={fileOpen}
        docs={vaultDocs}
        onSelect={(doc) => { setFileOpen(false); void shareVaultDoc(doc); }}
        onClose={() => setFileOpen(false)}
      />
      <ForwardPickerModal
        visible={forwardOpen}
        targets={forwardTargets}
        count={forwardIds.length}
        onSelect={(target) => void handleForward(target)}
        onClose={() => setForwardOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  jumbo: { fontSize: 44, lineHeight: 54 },
  blockedBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14, backgroundColor: PlatinumTheme.colors.surface, borderBottomWidth: 1, borderBottomColor: PlatinumTheme.colors.border },
  blockedTxt: { color: X.dangerText, fontSize: 13, fontWeight: '700', flex: 1 },
  tooLongTxt: { color: X.dangerText, fontSize: 12, fontWeight: '600', paddingHorizontal: 16, paddingBottom: 6 },
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  rowReverse: { flexDirection: 'row-reverse' },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 6,
    paddingVertical: 6,
    backgroundColor: X.appBar,
  },
  headerIdentity: { flexDirection: 'row', flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, alignItems: 'center', gap: 8 },
  headerActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  headerWideRow: { flexBasis: '100%', flexGrow: 0, flexShrink: 0 },
  headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerTitleWrap: { flex: 1, minWidth: 0, minHeight: 48, justifyContent: 'center', paddingVertical: 6, gap: 3 },
  hTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%', flexShrink: 1 },
  hTitle: { flexShrink: 1, color: X.appBarText, fontSize: 17, lineHeight: 24, fontWeight: '700', textAlign: 'left' },
  hSub: { color: hexA(X.appBarText, 0.82), fontSize: 12, lineHeight: 18, textAlign: 'left' },
  e2eNote: {
    color: PlatinumTheme.colors.amber,
    fontSize: 12,
    textAlign: 'center',
    backgroundColor: X.warningSoft,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  kav: { flex: 1 },
  list: { flex: 1, backgroundColor: X.wallpaper },
  listContent: { paddingVertical: 10, paddingHorizontal: 8 },
  dayWrap: { alignItems: 'center', marginVertical: 8 },
  day: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
  },
  sysWrap: { alignItems: 'center', marginVertical: 4, paddingHorizontal: 20 },
  sysTxt: {
    color: PlatinumTheme.colors.amber,
    fontSize: 12,
    textAlign: 'center',
    backgroundColor: X.warningSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    overflow: 'hidden',
  },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginVertical: 2 },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '82%', minWidth: 64, borderRadius: 16, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 9 },
  mine: { backgroundColor: X.bubbleOutBg, borderColor: X.bubbleOutBorder },
  theirs: { backgroundColor: X.bubbleInBg, borderColor: X.bubbleInBorder },
  tailMine: { borderTopEndRadius: 3 },
  tailTheirs: { borderTopStartRadius: 3 },
  sender: { fontSize: 13, fontWeight: '600', marginBottom: 2, textAlign: 'left' },
  text: { color: PlatinumTheme.colors.textPrimary, fontSize: 16, lineHeight: 22, textAlign: 'left' },
  caption: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, fontStyle: 'italic', marginTop: 4, textAlign: 'left' },
  captionAuto: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 18, marginTop: 2, textAlign: 'left' },
  photo: { width: 230, minHeight: 120, borderRadius: 10, marginBottom: 4, backgroundColor: PlatinumTheme.colors.surfaceElevated },
  hdBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  hdBadgeTxt: { color: '#FFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
  hdToggle: {
    minWidth: 48,
    minHeight: 48,
    maxWidth: '100%',
    marginHorizontal: 0,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  hdPill: {
    minWidth: 36,
    minHeight: 28,
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  hdToggleOn: { backgroundColor: PlatinumTheme.colors.emerald, borderColor: PlatinumTheme.colors.emerald },
  hdToggleTxt: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 18, fontWeight: '800', textAlign: 'center', flexShrink: 1 },
  hdToggleTxtOn: { color: PlatinumTheme.colors.inkOnGold },
  previewImg: { width: '100%', height: 260, borderRadius: 10, backgroundColor: PlatinumTheme.colors.surfaceElevated },
  previewHdRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  previewActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 12, marginTop: 8 },
  previewBtn: { minHeight: 48, minWidth: 48, maxWidth: '100%', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  previewBtnGhost: { color: PlatinumTheme.colors.textMuted, fontSize: 16, fontWeight: '600' },
  previewBtnSend: { backgroundColor: PlatinumTheme.colors.emerald },
  previewBtnSendTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 16, fontWeight: '800' },
  quote: {
    borderStartWidth: 3,
    borderStartColor: PlatinumTheme.colors.cyan,
    backgroundColor: 'rgba(0,0,0,0.22)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 4,
  },
  quoteName: { color: PlatinumTheme.colors.cyan, fontSize: 12, fontWeight: '700', textAlign: 'left' },
  quoteTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, textAlign: 'left' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 4, marginTop: 2 },
  time: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 18 },
  empty: { color: PlatinumTheme.colors.textSecondary, textAlign: 'center', padding: 30, transform: [{ scaleY: -1 }] },
  chipBarWrap: {
    flexGrow: 0,
    flexShrink: 0,
    justifyContent: 'center',
  },
  quickScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  quick: {
    flexGrow: 0,
    flexShrink: 0,
    alignSelf: 'center',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 18,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  quickDanger: {
    borderColor: PlatinumTheme.colors.danger,
    backgroundColor: PlatinumTheme.colors.dangerSoft,
  },
  quickTxt: {
    color: PlatinumTheme.colors.cyan,
    fontSize: 12,
    fontWeight: '700',
  },
  quickDangerTxt: {
    color: X.dangerText,
  },
  replyBar: {
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
  replyAccent: { width: 3, alignSelf: 'stretch', backgroundColor: PlatinumTheme.colors.cyan, borderRadius: 2 },
  replyCloseBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  inputBar: {
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    paddingHorizontal: 6,
    paddingTop: 2,
    paddingBottom: 6,
  },
  field: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: X.surfaceInput,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    borderRadius: 24,
    minHeight: 48,
  },
  fieldBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    minWidth: 0,
    color: PlatinumTheme.colors.textStrong,
    fontSize: 16,
    maxHeight: 120,
    paddingVertical: 12,
    textAlign: 'left',
  },
  round: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundRec: { backgroundColor: PlatinumTheme.colors.danger, transform: [{ scale: 1.25 }] },
  recBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: X.surfaceInput,
    borderRadius: 24,
    minHeight: 48,
    paddingHorizontal: 16,
  },
  recTime: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  recHint: { flex: 1, minWidth: 0, color: PlatinumTheme.colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center', paddingVertical: 8 },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', alignItems: 'center', justifyContent: 'center' },
  viewerImg: { width: '100%', height: '80%' },
  capBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 },
  capCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 16,
    gap: 10,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  capInput: {
    minHeight: 70,
    color: PlatinumTheme.colors.textStrong,
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    textAlignVertical: 'top',
  },
  capActionsRow: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end' },
  capBtn: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    justifyContent: 'center',
  },
  capBtnTxt: { color: PlatinumTheme.colors.textStrong, fontWeight: '700' },
});
