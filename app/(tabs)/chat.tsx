import { useSmartHint } from '@/hooks/useSmartHint';
import { statusRingStyle, statusScrollStyle, statusStripMinHeight } from '@/mesh/chatsStatusLayout';
import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  PixelRatio,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { useBottomTabBarHeight } from 'expo-router/build/layouts/Tabs';
import { openThread } from '@/navigation/openThread';
import { startCallFlow } from '@/features/call/callActions';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { usePlatinum } from '@/theme/usePlatinum';
import { PlatinumExtras } from '@/theme/platinumTokens';
import { StatusBanner } from '@/components/StatusBanner';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useChatStore } from '@/store/useChatStore';
import { hexA } from '@/theme/themes';
import { switchActiveGroup } from '@/engines/MeshSession';
import { Avatar } from '@/components/chat/Avatar';
import { useThreads, type ThreadSummary } from '@/hooks/useThreads';
import { useHasRadioLink, useLivePhoneCount, useFriendLiveFn } from '@/hooks/useLivePhones';
import { filterThreads, THREAD_FILTERS, type ThreadFilter } from '@/features/chat/threadFilter';
import { tree140 } from '@/i18n/settingsTree140';
import { openMemberProfile } from '@/features/profile/useMemberSheetStore';
import { friendPresenceLine } from '@/mesh/friendPresenceText';
import { step3Strings } from '@/i18n/step3Strings';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { noPhonesNearbyLine } from '@/features/status/bridgeChipStatus';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { clockLabel, dayKey } from '@/mesh/ChatModel';
import { t, isRtlLanguage } from '@/i18n/translations';
import { connectionBadge, formatLastSeenTime } from '@/features/status/nearbyChatStatus';
import { useForeignContactsStore, pendingIncoming, acceptedContacts } from '@/interop/contacts/foreignContacts';
import { incomingDirectRequests, useFriendsStore } from '@/store/useFriendsStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { NETWORK_LABEL } from '@/interop/flags';
import { tabBarScrollPadding } from '@/theme/tabBarLayout';
import { appLocale } from '@/i18n/appLocale';
import { InviteNearbyCard } from '@/components/InviteNearbyCard';
import { chatsEmptyStyles } from '@/components/chat/chatsEmptyLayout';
import { NewChatSheet } from '@/components/NewChatSheet';
import { MessageActions, type ActionItem } from '@/components/chat/MessageActions';
import { chatRowMenuItems, chatsHeaderMenuItems } from '@/features/chat/chatsMenus';
import { meshPillLayout } from '@/features/chat/meshPillLayout';
import { isolateLtrRun } from '@/features/status/ltrIsolate';
import { ui140 } from '@/i18n/ui140';
import { chatT, fill } from '@/i18n/chat';
import { useChatPrefsStore } from '@/store/useChatPrefsStore';
import { freshStatuses, useStatusStore } from '@/store/useStatusStore';
import { orderThreads, unreadBadge } from '@/features/chat/chatListOrder';
import { ChatRowSwipe, SWIPE_COLORS } from '@/components/chat/ChatRowSwipe';
import { statusColor } from '@/features/chat/statusColors';
import { useCommAdvice } from '@/features/comms/useCommAdvice';
import { pillAdvice } from '@/features/comms/commEngine';
import { advisorStrings } from '@/features/comms/advisorStrings';

function timeLabel(ms: number | undefined, yesterdayLabel: string): string {
  if (!ms) return '';
  const now = Date.now();
  if (dayKey(ms) === dayKey(now)) return clockLabel(ms);
  if (dayKey(ms) === dayKey(now - 86_400_000)) return yesterdayLabel;
  return new Date(ms).toLocaleDateString(appLocale(), { day: 'numeric', month: 'short' });
}

function liveBadgeLabel(
  item: ThreadSummary,
  meshActive: boolean,
  strings: ReturnType<typeof t>,
  language: string,
): string {
  // Step 3 (R5): "Connected" means phones nearby by radio; a group reached only through the internet bridge says so.
  const badge = connectionBadge({
    radioOn: meshActive,
    connected: item.nearby ?? !!item.online,
    lastSeenMs: item.lastHeardMs,
  });
  if (badge === 'connected') return strings.connBadgeConnected;
  if (item.online && meshActive) return step3Strings(language).connectedOverInternet;
  if (badge === 'last_seen' && item.lastHeardMs) {
    return strings.connBadgeLastSeen.replace('{time}', isolateLtrRun(formatLastSeenTime(item.lastHeardMs, Date.now(), language), isRtlLanguage(language)));
  }
  return strings.connBadgeNoConnection;
}

/** v10.3 multi-group WhatsApp-style chats list: all groups + active group's private chats. */
export default function ChatsScreen() {
  usePlatinum();
  const styles = makeStyles();
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const tabInsets = useSafeAreaInsets();
  const fontScale = PixelRatio.getFontScale();
  const pill = meshPillLayout(fontScale);
  const smartHint = useSmartHint();
  const u140 = ui140(language);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const tabBarHeight = useBottomTabBarHeight();
  const listBottomPad = tabBarScrollPadding(tabInsets.bottom, fontScale);
  const rtl = isRtlLanguage(language);
  const threads = useThreads();
  const groups = useMeshStore((m) => m.groups);
  const activeGroupId = useMeshStore((m) => m.activeGroupId);
  const isSosActive = useMeshStore((m) => m.isSosActive);
  const meshActive = useMeshStore((m) => m.meshActive);
  const radioOn = meshActive || p2pMeshController.isRunning();
  const inRange = useLivePhoneCount();
  const hasRadioLink = useHasRadioLink();
  // UI register item 5: the mesh pill surfaces the advisor's first blocker or warning (full card on the Network screen).
  const topAdvice = pillAdvice(useCommAdvice());
  const topAdviceTitle = topAdvice ? advisorStrings(language).items[topAdvice.id].title : null;
  const friendLiveFn = useFriendLiveFn();
  const friendLine = (item: { memberId?: number; userId?: string; online: boolean; reach?: 'direct' | 'relay' | null; lastSeenMs?: number; radioLastMs?: number }) =>
    friendPresenceLine(
      { online: item.online, reach: item.reach ?? null, lastMs: item.lastSeenMs ?? 0, radioLastMs: item.radioLastMs ?? 0 },
      Date.now(),
      { ...strings, friendLastSeenAny: step3Strings(language).friendLastSeen },
    );
  const muted = useChatStore((s) => s.notificationsMuted);
  const setMuted = useChatStore((s) => s.setNotificationsMuted);
  const toggleMuteThread = useChatStore((s) => s.toggleMuteThread);
  const foreignContacts = useForeignContactsStore((s) => s.contacts);
  const foreignPending = pendingIncoming({ contacts: foreignContacts } as any).length;
  const foreignAcceptedUnread = acceptedContacts({ contacts: foreignContacts } as any).reduce((n, c) => n + (c.unread > 0 ? 1 : 0), 0);
  const friendRequests = useFriendsStore((s) => s.requests);
  const directPending = incomingDirectRequests(friendRequests).length;
  const foreignBadge = foreignPending + foreignAcceptedUnread + directPending;

  const cc = chatT(language);
  const pinnedChats = useChatPrefsStore((s) => s.pinnedChats);
  const archivedChats = useChatPrefsStore((s) => s.archived);
  const markedUnread = useChatPrefsStore((s) => s.markedUnread);
  const drafts = useChatPrefsStore((s) => s.drafts);
  const statusItems = useStatusStore((s) => s.items);
  const statusSeen = useStatusStore((s) => s.seenByMe);
  const [showArchived, setShowArchived] = useState(false);
  const [filter, setFilter] = useState<ThreadFilter>('all');
  const tr = tree140(language);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastName, setBroadcastName] = useState('');
  const [broadcastSelected, setBroadcastSelected] = useState<Record<number, boolean>>({});
  const profile = useAppStore((s) => s.profile);
  const members = useMeshLinkStore((s) => s.members);
  const saveBroadcastList = useChatStore((s) => s.saveBroadcastList);
  const broadcastLists = useChatStore((s) => s.broadcastLists);

  const ordered = useMemo(() => orderThreads(threads, pinnedChats, archivedChats), [threads, pinnedChats, archivedChats]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = showArchived ? ordered.archived : filterThreads(ordered.main, filter, markedUnread);
    if (!q) return base;
    // Search covers archived chats too (WhatsApp behaviour).
    return [...ordered.main, ...ordered.archived].filter(
      (item) => item.title.toLowerCase().includes(q) || item.preview.toLowerCase().includes(q)
    );
  }, [ordered, query, showArchived, filter, markedUnread]);
  const statusStrip = useMemo(() => {
    const fresh = freshStatuses(statusItems, Date.now());
    const byAuthor = new Map<number, (typeof fresh)[number]>();
    for (const s of fresh) if (!byAuthor.has(s.from)) byAuthor.set(s.from, s);
    return [...byAuthor.values()].slice(0, 12);
  }, [statusItems]);

  const pinToggle = (item: ThreadSummary) => {
    if (useChatPrefsStore.getState().togglePinChat(item.id) === 'full') Alert.alert(cc.pinChat, cc.pinFull);
  };
  const archiveToggle = (item: ThreadSummary) => useChatPrefsStore.getState().setArchived(item.id, !archivedChats[item.id]);
  const unreadToggle = (item: ThreadSummary) => {
    const isUnread = item.unread > 0 || Boolean(markedUnread[item.id]);
    if (isUnread) {
      useChatPrefsStore.getState().setMarkedUnread(item.id, false);
      if (item.kind === 'friend' && item.userId) useFriendChatStore.getState().markRead(item.userId, Date.now());
      else useChatStore.getState().markThreadRead(item.id, Date.now());
    } else useChatPrefsStore.getState().setMarkedUnread(item.id, true);
  };

  const bridgeStatus = useMeshLinkStore((s) => s.bridgeStats?.status ?? null);
  const subtitleText = useMemo(() => {
    if (radioOn) {
      if (inRange > 0) {
        const template = inRange === 1 ? strings.chatsPhonesInRangeOne : strings.chatsPhonesInRangeMany;
        return template.replace('{count}', String(inRange));
      }
      if (hasRadioLink) return strings.connBadgeConnected;
      // Stage 1 round 2: honest while the internet bridge delivers with no phone in range.
      return noPhonesNearbyLine(strings.chatsNoPhonesInRange, bridgeStatus, language);
    }
    if (groups.length > 0) {
      const template = groups.length === 1 ? strings.chatsGroupsOfflineOne : strings.chatsGroupsOfflineMany;
      return template.replace('{count}', String(groups.length));
    }
    return strings.chatsNoGroupsOffline;
  }, [radioOn, inRange, hasRadioLink, groups.length, strings, bridgeStatus, language]);

  const navigateToThread = (item: ThreadSummary) => {
    if (markedUnread[item.id]) useChatPrefsStore.getState().setMarkedUnread(item.id, false);
    openThread({ pathname: '/(modals)/thread', params: { id: item.id, groupId: item.groupId } });
  };

  const open = async (item: ThreadSummary) => {
    if (item.kind === 'friend' && item.userId) {
      // 11.7.1 (t509u/t510u): private friend chat — no group needed.
      if (markedUnread[item.id]) useChatPrefsStore.getState().setMarkedUnread(item.id, false);
      router.push({ pathname: '/(modals)/friend-chat', params: { userId: item.userId } } as never);
      return;
    }
    if (item.kind === 'group' && item.groupId !== activeGroupId) {
      const prevGroupId = activeGroupId;
      const doSwitch = async () => {
        await switchActiveGroup(item.groupId);
        setStatusNotice(`${strings.radarSwitchedTo} "${item.title}"`);
        navigateToThread(item);
      };

      if (isSosActive && prevGroupId) {
        Alert.alert(
          strings.sosActiveSwitchTitle,
          strings.sosActiveSwitchBody,
          [
            { text: strings.cancel, style: 'cancel' },
            { text: strings.switchGroup, style: 'destructive', onPress: () => void doSwitch() },
          ]
        );
        return;
      }
      await doSwitch();
      return;
    }
    navigateToThread(item);
  };

  // QA 2026-12-01: the app's own action sheet instead of a native Alert (Android dropped options past the third).
  const [menuSheet, setMenuSheet] = useState<{ title: string; items: ActionItem[] } | null>(null);

  const onLongPressRow = (item: ThreadSummary) => {
    setMenuSheet({
      title: item.title,
      items: chatRowMenuItems({
        kind: item.kind,
        hasMember: item.memberId !== undefined,
        muted: !!item.muted,
        pinned: pinnedChats.includes(item.id),
        archived: !!archivedChats[item.id],
        unreadOrMarked: item.unread > 0 || !!markedUnread[item.id],
        labels: {
          mute: strings.muteGroup,
          unmute: strings.unmuteGroup,
          call: strings.callLabel,
          editGroup: strings.editGroup,
          pin: cc.pinChat,
          unpin: cc.unpinChat,
          archive: cc.archive,
          unarchive: cc.unarchive,
          markRead: cc.markRead,
          markUnread: cc.markUnread,
        },
        onToggleMute: () => toggleMuteThread(item.id),
        onCall: () => {
          if (item.memberId !== undefined) void startCallFlow(item.memberId, item.title);
        },
        onEditGroup: () => router.push({ pathname: '/(modals)/group-edit', params: { groupId: item.groupId } }),
        onTogglePin: () => pinToggle(item),
        onToggleArchive: () => archiveToggle(item),
        onToggleUnread: () => unreadToggle(item),
      }),
    });
  };

  const openHeaderMenu = () => {
    setMenuSheet({
      title: strings.chatsTitle,
      items: chatsHeaderMenuItems({
        labels: {
          searchAll: cc.searchAll,
          status: cc.status,
          broadcast: strings.chatBroadcastTitle,
          mute: strings.muteNotificationsA11y,
          unmute: strings.unmuteNotificationsA11y,
        },
        muted,
        onSearchAll: () => router.push('/(modals)/chat-search'),
        onStatus: () => router.push('/(modals)/status'),
        onBroadcast: () => setBroadcastOpen(true),
        onToggleMute: () => setMuted(!muted),
      }),
    });
  };

  const rowDir = rtl ? styles.rowReverse : styles.rowNormal;
  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  // Stage 1 round 4 (device): these cards sat fixed above the list and left the rows a 9-19 px viewport on a phone.
  // They are the top of the list's scroll content now (FlatList ListHeaderComponent), so every row can be reached.
  const headerCards = (
    <>
      <View style={[styles.quickActions, rowDir]}>
        <TouchableOpacity
          testID="sosShortcut"
          style={[styles.quickAction, styles.emergencyRow, rowDir]}
          onPress={() => router.push('/(modals)/sos-lost-card')}
          accessibilityRole="button"
          accessibilityLabel={strings.emergencyHelpRow}
        >
          <Ionicons name="alert-circle-outline" size={22} color={PlatinumTheme.colors.danger} />
          <Text style={[styles.quickActionText, textAlignStyle]} allowFontScaling>{strings.sosAction}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="headerScanQr"
          style={[styles.quickAction, rowDir]}
          onPress={() => router.push('/(modals)/profile-qr-scan')}
          accessibilityRole="button"
          accessibilityLabel={tr.scanQr}
        >
          <Ionicons name="scan-outline" size={22} color={PlatinumTheme.colors.gold} />
          <Text style={[styles.quickActionText, textAlignStyle]} allowFontScaling>{tr.scanQr}</Text>
        </TouchableOpacity>
      </View>
      {/* t615u design board: "Mesh active - Nearby N" pill under the green header. Tapping opens the mesh diagnostics screen. */}
      <Pressable
        testID="meshPill"
        style={[styles.meshPill, rowDir, rtl && styles.meshPillRtl, pill.stacked && styles.meshPillStacked]}
        onPress={() => router.push('/(modals)/connection-status')}
        accessibilityRole="button"
        accessibilityLabel={topAdviceTitle ? `${subtitleText}. ${topAdviceTitle}` : subtitleText}
        hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
      >
        <View
          testID="meshPillDot"
          style={[styles.meshDot, topAdvice && { backgroundColor: topAdvice.severity === 'blocker' ? PlatinumExtras.dangerText : PlatinumTheme.colors.amber }]}
        />
        <View style={[styles.meshPillBody, pill.stacked ? styles.meshPillBodyStacked : rowDir]}>
          <Text style={[styles.meshPillTxt, textAlignStyle]} numberOfLines={pill.statusLines} allowFontScaling>
            {subtitleText}
          </Text>
          {topAdviceTitle ? (
            <Text testID="meshPillAdvice" style={[styles.meshPillTxt, styles.meshPillAdvice, textAlignStyle]} numberOfLines={pill.adviceLines} allowFontScaling>
              {topAdviceTitle}
            </Text>
          ) : null}
        </View>
      </Pressable>

      {searchOpen ? (
        <View style={[styles.searchWrap, rowDir]}>
          <Ionicons name="search" size={16} color={PlatinumTheme.colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={strings.searchChatsPlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            accessibilityLabel={strings.searchChats}
            style={[styles.searchInput, textAlignStyle]}
            autoFocus
            allowFontScaling
          />
        </View>
      ) : null}

      {groups.length > 0 || threads.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll} accessibilityRole="tablist" contentContainerStyle={[styles.filterRow, rowDir]} keyboardShouldPersistTaps="handled">
          {THREAD_FILTERS.map((f) => {
            const on = filter === f;
            const label = f === 'all' ? tr.filterAll : f === 'unread' ? tr.filterUnread : f === 'friends' ? tr.filterFriends : tr.filterGroups;
            return (
              <TouchableOpacity key={f} testID={`chatFilter-${f}`} onPress={() => setFilter(f)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}>
                <Text style={[styles.chipTxt, on && styles.chipTxtOn]} allowFontScaling maxFontSizeMultiplier={1.3}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      {statusNotice ? (
        <View style={[styles.noticeBar, rowDir]}>
          <Ionicons name="radio" size={15} color={PlatinumTheme.colors.emerald} />
          <Text style={[styles.noticeTxt, textAlignStyle]} numberOfLines={2} allowFontScaling>
            {statusNotice}
          </Text>
          <TouchableOpacity
            style={styles.closeNoticeBtn}
            onPress={() => setStatusNotice(null)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={strings.dismissNoticeA11y}
          >
            <Ionicons name="close" size={16} color={PlatinumTheme.colors.textSecondary} />
          </TouchableOpacity>
        </View>
      ) : null}

      {smartHint.text ? (
        <TouchableOpacity
          testID="smartHint"
          style={[styles.hintRow, rowDir]}
          onPress={() => router.push('/(modals)/connection-status')}
          accessibilityRole="button"
          accessibilityLabel={smartHint.text}
        >
          <Ionicons name="information-circle-outline" size={18} color={PlatinumTheme.colors.amber} />
          <Text style={[styles.hintTxt, textAlignStyle]} numberOfLines={3} allowFontScaling maxFontSizeMultiplier={1.4}>{smartHint.text}</Text>
        </TouchableOpacity>
      ) : null}

      <TouchableOpacity
        style={[styles.requestsRow, rowDir]}
        onPress={() => router.push('/(modals)/requests')}
        accessibilityRole="button"
        accessibilityLabel={strings.chatsRequestsRow}
      >
        <View style={styles.requestsIcon}>
          <Ionicons name="git-network" size={18} color={PlatinumTheme.colors.emerald} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.requestsTitle, textAlignStyle]} numberOfLines={2} allowFontScaling maxFontSizeMultiplier={1.5}>
            {strings.chatsRequestsRow}
          </Text>
          {/* QA 2026-12-01 follow-up: at font 2.0 the subtitle was cut ("...and lin.."); cap its growth like the title. */}
          <Text style={[styles.requestsSub, textAlignStyle]} numberOfLines={3} allowFontScaling maxFontSizeMultiplier={1.5}>
            {strings.chatsRequestsSub}
          </Text>
        </View>
        {foreignBadge > 0 ? (
          <View style={styles.requestsBadge}>
            <Text style={styles.requestsBadgeTxt}>{foreignBadge > 99 ? '99+' : foreignBadge}</Text>
          </View>
        ) : null}
        <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={PlatinumTheme.colors.textMuted} />
      </TouchableOpacity>
    </>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardSafeView style={styles.body} bottomInsetApplied={false} bottomChromeHeight={tabBarHeight}>
      <StatusBanner />
      {/* Keep the title readable: search, menu and profile stay here; QR and SOS are labelled shortcuts in the list. */}
      <View style={styles.header}>
        <View style={[styles.titleRow, rowDir]}>
          <Text style={[styles.title, textAlignStyle]} allowFontScaling accessibilityRole="header">
            {strings.chatsTitle}
          </Text>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) setQuery('');
            }}
            accessibilityRole="button"
            accessibilityLabel={strings.searchChats}
          >
            <Ionicons name={searchOpen ? 'close' : 'search'} size={22} color={PlatinumTheme.colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={openHeaderMenu}
            accessibilityRole="button"
            accessibilityLabel={strings.chatsMoreA11y}
          >
            <Ionicons name="ellipsis-vertical" size={20} color={PlatinumTheme.colors.textPrimary} />
            {muted ? <View style={styles.mutedDot} /> : null}
          </TouchableOpacity>
          <TouchableOpacity
            testID="headerProfile"
            style={styles.iconBtn}
            onPress={() => openMemberProfile('self')}
            accessibilityRole="button"
            accessibilityLabel={tr.myProfile}
          >
            <Avatar memberId={profile.memberId} name={profile.displayName || '?'} size={34} />
          </TouchableOpacity>
        </View>
      </View>
      {groups.length === 0 && threads.length === 0 ? (
          <ScrollView
            style={styles.emptyScroll}
            contentContainerStyle={{ paddingBottom: listBottomPad }}
            keyboardShouldPersistTaps="handled"
          >
            {headerCards}
            <View style={styles.emptyWrap}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="people-outline" size={40} color={PlatinumTheme.colors.gold} />
            </View>
            <Text style={styles.emptyTitle} allowFontScaling>
              {u140.chatsEmptyTitle}
            </Text>
            <Text style={styles.emptyBody} allowFontScaling>
              {u140.chatsEmptyBody}
            </Text>
            <TouchableOpacity
              testID="emptyNewChat"
              style={[styles.emptyPrimaryBtn, rowDir]}
              onPress={() => setNewChatOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={u140.newChat}
            >
              <Ionicons name="chatbubble-ellipses" size={20} color={PlatinumTheme.colors.inkOnGold} />
              <Text style={styles.emptyPrimaryTxt} allowFontScaling>
                {u140.newChat}
              </Text>
            </TouchableOpacity>
            <InviteNearbyCard />
            </View>
          </ScrollView>
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={filtered}
          ListEmptyComponent={filter !== 'all' || Boolean(query.trim()) ? <Text style={styles.filterEmpty} allowFontScaling>{tr.noMatches}</Text> : undefined}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingBottom: listBottomPad }}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          ListHeaderComponent={
            <View>
              {headerCards}
              {!showArchived && !query ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[statusScrollStyle, { minHeight: statusStripMinHeight(fontScale) }]} contentContainerStyle={[styles.statusStrip, rowDir]}>
                  <TouchableOpacity onPress={() => router.push('/(modals)/status')} style={styles.statusItem} accessibilityRole="button" accessibilityLabel={cc.addStatus}>
                    <View style={[styles.statusRing, { borderColor: PlatinumTheme.colors.border }]}>
                      <Ionicons name="add" size={24} color={PlatinumTheme.colors.gold} />
                    </View>
                    <Text style={styles.statusName} numberOfLines={1} allowFontScaling maxFontSizeMultiplier={1.3}>{cc.status}</Text>
                  </TouchableOpacity>
                  {statusStrip.map((st) => (
                    <TouchableOpacity key={`${st.from}:${st.sid}`} onPress={() => router.push('/(modals)/status')} style={styles.statusItem} accessibilityRole="button" accessibilityLabel={`${cc.status}: ${st.name}`}>
                      <View style={[styles.statusRing, { borderColor: st.from === profile.memberId || statusSeen[st.sid] ? PlatinumTheme.colors.border : PlatinumTheme.colors.gold }]}>
                        <View style={[styles.statusDot, { backgroundColor: statusColor(st.bg) }]}>
                          <Text style={styles.statusDotTxt} numberOfLines={1}>{st.txt.slice(0, 2)}</Text>
                        </View>
                      </View>
                      <Text style={styles.statusName} numberOfLines={1} allowFontScaling maxFontSizeMultiplier={1.3}>
                        {st.from === profile.memberId ? cc.myStatus : st.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              ) : null}
              {showArchived ? (
                <TouchableOpacity style={[styles.archRow, rowDir]} onPress={() => setShowArchived(false)} accessibilityRole="button" accessibilityLabel={cc.archivedTitle}>
                  <Ionicons name={rtl ? 'arrow-forward' : 'arrow-back'} size={20} color={PlatinumTheme.colors.textSecondary} />
                  <Text style={[styles.archTxt, textAlignStyle]} allowFontScaling>{cc.archivedTitle}</Text>
                </TouchableOpacity>
              ) : ordered.archived.length > 0 && !query ? (
                <TouchableOpacity style={[styles.archRow, rowDir]} onPress={() => setShowArchived(true)} accessibilityRole="button" accessibilityLabel={fill(cc.archivedRow, { n: String(ordered.archived.length) })}>
                  <Ionicons name="archive-outline" size={20} color={PlatinumTheme.colors.textSecondary} />
                  <Text style={[styles.archTxt, textAlignStyle]} allowFontScaling>{fill(cc.archivedRow, { n: String(ordered.archived.length) })}</Text>
                  {ordered.archivedUnread > 0 ? (
                    <View style={styles.badge}><Text style={styles.badgeTxt}>{ordered.archivedUnread}</Text></View>
                  ) : null}
                </TouchableOpacity>
              ) : null}
            </View>
          }
          ListFooterComponent={
            <View style={styles.footerWrap}>
              <TouchableOpacity
                style={[styles.joinFooterBtn, rowDir]}
                onPress={() => router.push('/(modals)/qr-pairing')}
                accessibilityRole="button"
                accessibilityLabel={strings.joinAnotherGroup}
              >
                <Ionicons name="qr-code-outline" size={18} color={PlatinumTheme.colors.gold} />
                <Text style={styles.joinFooterTxt} numberOfLines={1} maxFontSizeMultiplier={1.5}>
                  {strings.joinAnotherGroup}
                </Text>
              </TouchableOpacity>
            </View>
          }
          renderItem={({ item }) => {
            const unreadA11y = item.unread
              ? `, ${strings.threadUnreadCountA11y.replace('{count}', String(item.unread))}`
              : '';
            const mutedA11y = item.muted ? `, ${strings.threadMutedA11y}` : '';
            const badgeN = unreadBadge(item.unread, Boolean(markedUnread[item.id]));
            const draftTxt = drafts[item.id]?.trim();
            const isPinned = pinnedChats.includes(item.id);
            return (
              <ChatRowSwipe
                start={[
                  { key: 'pin', label: isPinned ? cc.unpinChat : cc.pinChat, icon: 'pin', color: SWIPE_COLORS.pin, onPress: () => pinToggle(item) },
                  { key: 'unread', label: badgeN !== 0 ? cc.markRead : cc.markUnread, icon: 'mail-unread-outline', color: SWIPE_COLORS.unread, onPress: () => unreadToggle(item) },
                ]}
                end={[{ key: 'arch', label: archivedChats[item.id] ? cc.unarchive : cc.archive, icon: 'archive-outline', color: SWIPE_COLORS.archive, onPress: () => archiveToggle(item) }]}
              >
              <TouchableOpacity
                style={[styles.row, rowDir]}
                onPress={() => void open(item)}
                onLongPress={() => onLongPressRow(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}${item.scopeName ? `, ${item.scopeName}` : ''}${unreadA11y}${mutedA11y}`}
              >
                <View style={styles.avatarWrap}>
                  {item.photoUri ? (
                    <Image source={{ uri: item.photoUri }} style={styles.groupPhoto} />
                  ) : (
                    <Avatar
                      memberId={item.memberId}
                      name={item.title}
                      size={52}
                      group={item.kind === 'group'}
                      online={(item.kind === 'dm' || item.kind === 'friend') && item.online}
                      presence={item.kind === 'friend' && item.online && item.reach === 'relay' ? 'hop' : undefined}
                    />
                  )}
                  {item.kind === 'group' && item.isLiveGroup ? (
                    <View
                      style={[
                        styles.liveDot,
                        { backgroundColor: meshActive ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.amber },
                      ]}
                    />
                  ) : null}
                </View>

                <View style={styles.mid}>
                  <View style={[styles.line, rowDir]}>
                    <Text style={[styles.name, textAlignStyle]} numberOfLines={1} allowFontScaling>
                      {item.title}
                    </Text>
                    {item.kind === 'group' && item.isLiveGroup ? (
                      <View style={styles.liveTag}>
                        <Text style={styles.liveTagTxt} allowFontScaling numberOfLines={2}>
                          {liveBadgeLabel(item, radioOn, strings, language)}
                        </Text>
                      </View>
                    ) : null}
                    {isPinned ? <Ionicons name="pin" size={14} color={PlatinumTheme.colors.textMuted} accessibilityLabel={cc.pinChat} /> : null}
                    {item.muted ? (
                      <Ionicons
                        name="volume-mute"
                        size={14}
                        color={PlatinumTheme.colors.textMuted}
                        accessibilityLabel={strings.threadMutedBadgeA11y}
                      />
                    ) : null}
                    <Text style={[styles.time, item.unread > 0 && styles.timeUnread]} allowFontScaling>
                      {timeLabel(item.last?.receivedMs ?? item.last?.timestampMs ?? item.lastMs, strings.yesterdayLabel)}
                    </Text>
                  </View>

                  {item.scopeName ? (
                    <Text style={[styles.presenceLine, textAlignStyle]} numberOfLines={1} allowFontScaling maxFontSizeMultiplier={1.4}>
                      {item.scopeName}
                    </Text>
                  ) : null}
                  {item.kind === 'friend' && friendLine(item) ? (
                    <Text
                      style={[styles.presenceLine, textAlignStyle, friendLine(item)!.tone === 'live' && styles.presenceLive, friendLine(item)!.tone === 'relay' && styles.presenceRelay]}
                      numberOfLines={1}
                      allowFontScaling
                      maxFontSizeMultiplier={1.4}
                    >
                      {friendLine(item)!.text}
                    </Text>
                  ) : null}
                  <View style={[styles.line, rowDir]}>
                    <Text
                      style={[styles.preview, textAlignStyle, item.unread > 0 && styles.previewUnread]}
                      numberOfLines={1}
                      allowFontScaling
                    >
                      {draftTxt ? <Text style={styles.draftLbl}>{cc.draft}: </Text> : null}
                      {draftTxt || item.preview}
                    </Text>
                    {badgeN > 0 ? (
                      <View style={styles.badge}>
                        <Text style={styles.badgeTxt} allowFontScaling>
                          {badgeN > 99 ? strings.unreadOverflowBadge : badgeN}
                        </Text>
                      </View>
                    ) : badgeN < 0 ? (
                      <View style={styles.unreadDot} accessibilityLabel={cc.markUnread} />
                    ) : null}
                  </View>
                </View>

                {item.kind === 'group' ? (
                  <TouchableOpacity
                    style={styles.gearBtn}
                    onPress={() => router.push({ pathname: '/(modals)/group-edit', params: { groupId: item.groupId } })}
                    accessibilityRole="button"
                    accessibilityLabel={`${strings.editGroup} ${item.title}`}
                  >
                    <Ionicons name="ellipsis-vertical" size={18} color={PlatinumTheme.colors.textSecondary} />
                  </TouchableOpacity>
                ) : null}
              </TouchableOpacity>
              </ChatRowSwipe>
            );
          }}
        />
      )}
      </KeyboardSafeView>

      <TouchableOpacity
        testID="newChatFab"
        style={[styles.fab, rtl ? styles.fabRtl : null, { bottom: tabBarHeight + 12 }]}
        onPress={() => setNewChatOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={u140.newChat}
      >
        <Ionicons name="chatbubble-ellipses" size={26} color={PlatinumTheme.colors.inkOnGold} />
      </TouchableOpacity>
      <NewChatSheet visible={newChatOpen} onClose={() => setNewChatOpen(false)} />
      <MessageActions visible={!!menuSheet} title={menuSheet?.title} items={menuSheet?.items ?? []} onClose={() => setMenuSheet(null)} />

      <Modal visible={broadcastOpen} transparent animationType="fade" onRequestClose={() => setBroadcastOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }} onPress={() => setBroadcastOpen(false)}>
          <Pressable style={{ backgroundColor: PlatinumTheme.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32, maxHeight: '80%' }} onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: PlatinumTheme.colors.gold, fontWeight: '700', fontSize: 13, marginBottom: 8 }}>{strings.chatBroadcastTitle}</Text>
            <Text style={{ color: PlatinumTheme.colors.textPrimary, fontWeight: '700', fontSize: 16, marginBottom: 8 }}>{strings.chatBroadcastRecipients.replace('{count}', String(Object.values(broadcastSelected).filter(Boolean).length))}</Text>
            <TextInput
              value={broadcastName}
              onChangeText={setBroadcastName}
              placeholder={strings.chatNewBroadcast}
              placeholderTextColor={PlatinumTheme.colors.textMuted}
              style={{ backgroundColor: PlatinumTheme.colors.bg, color: PlatinumTheme.colors.textPrimary, borderRadius: 12, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: PlatinumTheme.colors.border }}
            />
            <TextInput
              value={broadcastText}
              onChangeText={setBroadcastText}
              placeholder={strings.chatBroadcastMessagePlaceholder}
              placeholderTextColor={PlatinumTheme.colors.textMuted}
              multiline
              style={{ backgroundColor: PlatinumTheme.colors.bg, color: PlatinumTheme.colors.textPrimary, borderRadius: 12, padding: 10, minHeight: 70, marginBottom: 8, borderWidth: 1, borderColor: PlatinumTheme.colors.border }}
            />
            <ScrollView style={{ maxHeight: 220 }}>
              {Object.values(members)
                .filter((m) => m.memberId !== profile.memberId)
                .map((m) => {
                  const on = !!broadcastSelected[m.memberId];
                  return (
                    <TouchableOpacity
                      key={m.memberId}
                      style={{ flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 10, minHeight: 48 }}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      onPress={() => setBroadcastSelected((s) => ({ ...s, [m.memberId]: !s[m.memberId] }))}
                    >
                      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.textMuted} />
                      <Text style={{ color: PlatinumTheme.colors.textPrimary, fontWeight: '700' }}>{m.name}</Text>
                    </TouchableOpacity>
                  );
                })}
            </ScrollView>
            {broadcastLists.length > 0 ? (
              <View style={{ marginTop: 8 }}>
                <Text style={{ color: PlatinumTheme.colors.textMuted, fontSize: 12, marginBottom: 4 }}>{strings.chatBroadcastSavedLists}</Text>
                {broadcastLists.map((list) => (
                  <TouchableOpacity
                    key={list.id}
                    onPress={() => {
                      const next: Record<number, boolean> = {};
                      for (const id of list.memberIds) next[id] = true;
                      setBroadcastSelected(next);
                      setBroadcastName(list.name);
                    }}
                    style={{ minHeight: 44, justifyContent: 'center' }}
                  >
                    <Text style={{ color: PlatinumTheme.colors.cyan, fontWeight: '700' }}>{list.name} ({list.memberIds.length})</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
            <TouchableOpacity
              style={{ marginTop: 12, backgroundColor: PlatinumTheme.colors.gold, borderRadius: 16, minHeight: 52, justifyContent: 'center', alignItems: 'center' }}
              onPress={() => {
                const ids = Object.entries(broadcastSelected).filter(([, v]) => v).map(([k]) => Number(k));
                if (broadcastName.trim() && ids.length > 0) {
                  saveBroadcastList({ id: `bc_${Date.now()}`, name: broadcastName.trim(), memberIds: ids });
                }
                if (broadcastText.trim() && ids.length > 0) {
                  void p2pMeshController.sendBroadcastMessage(ids, broadcastText.trim());
                }
                setBroadcastOpen(false);
                setBroadcastText('');
              }}
            >
              <Text style={{ color: PlatinumTheme.colors.inkOnGold, fontWeight: '700' }}>{strings.chatBroadcastTitle}</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  presenceLine: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 16 },
  presenceLive: { color: PlatinumTheme.colors.emerald, fontWeight: '600' },
  presenceRelay: { color: PlatinumTheme.colors.cyan },
  statusStrip: { gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  statusItem: { width: 64, alignItems: 'center', gap: 4 },
  statusRing: { ...statusRingStyle, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  statusDot: { width: 47, height: 47, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  statusDotTxt: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  statusName: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, maxWidth: 64 },
  archRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingHorizontal: 20 },
  archTxt: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '600' },
  draftLbl: { color: PlatinumTheme.colors.emerald, fontWeight: '700' },
  unreadDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: PlatinumTheme.colors.gold },
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  rowNormal: { flexDirection: 'row' },
  rowReverse: { flexDirection: 'row-reverse' },
  header: { paddingStart: 20, paddingEnd: 8, paddingTop: 10, paddingBottom: 10, backgroundColor: PlatinumTheme.colors.bg },
  meshPill: { flexDirection: 'row', alignItems: 'center', gap: 9, alignSelf: 'stretch', marginHorizontal: 16, marginTop: 10, marginBottom: 2, minHeight: 48, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 16, backgroundColor: PlatinumExtras.primarySoft },
  meshPillRtl: { alignSelf: 'stretch' },
  meshPillStacked: { borderRadius: 20 },
  meshDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: PlatinumTheme.colors.emerald },
  meshPillTxt: { flexShrink: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  meshPillAdvice: { fontWeight: '700' },
  meshPillBody: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  meshPillBodyStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 2, paddingVertical: 6 },
  titleRow: { alignItems: 'center', gap: 4 },
  title: { flex: 1, minWidth: 0, color: PlatinumTheme.colors.textPrimary, fontSize: 28, fontWeight: '700', lineHeight: 34 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 20, marginTop: 2 },
  mutedDot: { position: 'absolute', top: 12, right: 12, width: 8, height: 8, borderRadius: 4, backgroundColor: PlatinumTheme.colors.amber },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 56,
    height: 56,
    borderRadius: 20,
    backgroundColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  fabRtl: { right: undefined, left: 20 },
  filterScroll: { flexGrow: 0 },
  filterRow: { paddingHorizontal: 16, paddingVertical: 10, gap: 8, alignItems: 'center' },
  chip: { minHeight: 48, paddingHorizontal: 17, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: PlatinumTheme.colors.border, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: PlatinumTheme.colors.gold, borderColor: PlatinumTheme.colors.gold },
  chipTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 21, fontWeight: '600' },
  chipTxtOn: { color: PlatinumTheme.colors.inkOnGold },
  filterEmpty: { color: PlatinumTheme.colors.textMuted, fontSize: 14, textAlign: 'center', padding: 32 },
  iconBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  searchWrap: {
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginTop: 8,
    paddingHorizontal: 12,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  searchInput: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 14, minHeight: 48 },
  noticeBar: {
    alignItems: 'center',
    gap: 8,
    backgroundColor: hexA(PlatinumTheme.colors.emerald, 0.12),
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: PlatinumTheme.colors.border,
  },
  noticeTxt: { flex: 1, color: PlatinumTheme.colors.emerald, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  closeNoticeBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ...chatsEmptyStyles,
  emptyIconCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: hexA(PlatinumTheme.colors.gold, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  emptyHintRow: { alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap', maxWidth: '100%' },
  emptyHint: { color: PlatinumTheme.colors.textMuted, fontSize: 13, lineHeight: 18, textAlign: 'center', flexShrink: 1 },
  emptyTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 20, fontWeight: '700', textAlign: 'center', lineHeight: 26 },
  emptyBody: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 6,
  },
  emptyPrimaryBtn: {
    width: '100%',
    minHeight: 56,
    borderRadius: 16,
    backgroundColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  emptyPrimaryTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 16, fontWeight: '700', lineHeight: 22 },
  emptySecondaryBtn: {
    width: '100%',
    minHeight: 56,
    borderRadius: 16,
    backgroundColor: PlatinumTheme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  emptySecondaryTxt: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700', lineHeight: 22 },
  row: {
    backgroundColor: PlatinumTheme.colors.bg,
    alignItems: 'center',
    gap: 12,
    paddingStart: 18,
    paddingEnd: 10,
    paddingVertical: 14,
    minHeight: 86,
  },
  avatarWrap: { position: 'relative' },
  groupPhoto: { width: 52, height: 52, borderRadius: 26, backgroundColor: PlatinumTheme.colors.surfaceElevated },
  liveDot: {
    position: 'absolute',
    bottom: 1,
    end: 1,
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: PlatinumTheme.colors.bg,
  },
  mid: { flex: 1, minWidth: 0, gap: 5 },
  line: { alignItems: 'center', gap: 6 },
  name: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700', lineHeight: 22 },
  liveTag: {
    backgroundColor: PlatinumTheme.colors.inkOnGold,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.emerald,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  liveTagTxt: { color: PlatinumTheme.colors.emerald, fontSize: 11, fontWeight: '700', lineHeight: 13 },
  time: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 18 },
  timeUnread: { color: PlatinumTheme.colors.emerald, fontWeight: '700' },
  preview: { flex: 1, color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 21 },
  previewUnread: { color: PlatinumTheme.colors.textPrimary, fontWeight: '700' },
  badge: {
    minWidth: 22,
    minHeight: 24,
    borderRadius: 12,
    paddingHorizontal: 6,
    backgroundColor: PlatinumTheme.colors.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 11, fontWeight: '700', lineHeight: 15 },
  gearBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  requestsRow: { zIndex: 2, flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 8, marginBottom: 10, paddingHorizontal: 14, paddingVertical: 13, borderRadius: 18, borderWidth: 1, borderColor: PlatinumTheme.colors.border, backgroundColor: PlatinumTheme.colors.surface },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, marginHorizontal: 16, marginTop: 8, borderRadius: 16, backgroundColor: PlatinumTheme.colors.surface },
  hintTxt: { flex: 1, color: PlatinumTheme.colors.amber, fontSize: 13, lineHeight: 18 },
  requestsIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: hexA(PlatinumTheme.colors.emerald, 0.18), alignItems: 'center', justifyContent: 'center' },
  requestsTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '700' },
  requestsSub: { color: PlatinumTheme.colors.textMuted, fontSize: 12, marginTop: 1 },
  requestsBadge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: PlatinumTheme.colors.gold, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  requestsBadgeTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 12, fontWeight: '800' },
  sep: { height: 1, backgroundColor: PlatinumTheme.colors.border, marginStart: 78 },
  footerWrap: { paddingTop: 20, paddingBottom: 8, alignItems: 'center' },
  joinFooterBtn: {
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  joinFooterTxt: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '600', lineHeight: 20 },
  quickActions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 4, flexWrap: 'wrap' },
  quickAction: { flex: 1, minWidth: 136, flexDirection: 'row', gap: 9, alignItems: 'center', minHeight: 54, borderRadius: 17, backgroundColor: PlatinumTheme.colors.surface, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: PlatinumTheme.colors.border },
  quickActionText: { flex: 1, minWidth: 0, color: PlatinumTheme.colors.textPrimary, fontSize: 14, lineHeight: 21, fontWeight: '600' },
  emergencyRow: { backgroundColor: PlatinumTheme.colors.dangerSoft },
  emergencyIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  emergencyTxt: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700', lineHeight: 22 },
});

