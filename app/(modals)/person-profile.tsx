/**
 * 1.4.0 / 11.9.0 (t612u): WhatsApp-style person profile. Opens from every place a person can be tapped (chat header, a group
 * message sender, the group member list, People nearby, Friends, Requests, the radar).
 * Photo / initials, name, About, nearby / last seen, safety number + QR, Message / Add friend (Friends ✓), Mute, Block,
 * Report, Groups in common. Admins who opened a member from Group info also get Make admin / Remove from group.
 */
import { SharedProfileFields } from '@/features/profile/PrivateProfileFields';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { openThread } from '@/navigation/openThread';
import { tree140 } from '@/i18n/settingsTree140';
import QRCode from 'react-native-qrcode-svg';
import { Ionicons } from '@/components/ui/Icon';
import { Avatar } from '@/components/chat/Avatar';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore, isUserGroupAdmin } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useFriendsStore, isFriendVerified } from '@/store/useFriendsStore';
import { step3Strings } from '@/i18n/step3Strings';
import { useChatStore } from '@/store/useChatStore';
import { useChatPrefsStore, blockKey } from '@/store/useChatPrefsStore';
import { useStatusStore, freshStatuses } from '@/store/useStatusStore';
import { usePeopleNearbyStore } from '@/features/nearby/usePeopleNearbyStore';
import { hasStoredRequest, useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { sendNearbyFriendAck, sendNearbyFriendRequest } from '@/features/nearby/nearbyFriends';
import { friendThreadId } from '@/features/nearby/friendThreads';
import { buildNearbyPeople } from '@/mesh/nearbyPeople';
import { groupDmThreadId, groupThreadId } from '@/mesh/ChatModel';
import { profileIdentity } from '@/engines/ProfileIdentity';
import { getCachedRosterSigner } from '@/engines/RosterIdentity';
import { contactLabel, matchedContact, verifyContactProof } from '@/features/profile/contactSelection';
import { confirmedContactKey, localNicknameKey, useContactPreferences } from '@/features/profile/contactPreferences';
import { contactStrings } from '@/features/profile/contactStrings';
import { currentGroupContact, groupContact } from '@/features/profile/groupContact';
import { setMemberAdmin } from '@/engines/GroupAdminActions';
import { isRtlLanguage, t } from '@/i18n/translations';
import { chatT, fill } from '@/i18n/chat';
import { ui140 } from '@/i18n/ui140';
import { isRadioTransport } from '@/mesh/livePresence';
import {
  friendUserIdForPerson,
  groupsInCommon,
  keyFingerprint,
  parsePersonRef,
  profileActions,
  profilePresence,
  safetyNumberFor,
  type ProfileAction,
} from '@/features/profile/personProfile';

const C = PlatinumTheme.colors;

function ProfileScreen() {
  const params = useLocalSearchParams<{ kind?: string; id?: string; groupId?: string }>();
  const ref = useMemo(() => parsePersonRef({ kind: params.kind, id: params.id, groupId: params.groupId }), [params.kind, params.id, params.groupId]);
  const language = useAppStore((s) => s.language);
  const selfId = useAppStore((s) => s.profile.memberId);
  const u = ui140(language);
  const contactText = contactStrings(language);
  const s3 = step3Strings(language);
  const tr140 = tree140(language);
  const cc = chatT(language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  const friends = useFriendsStore((s) => s.friends);
  const friendBlocked = useFriendsStore((s) => s.blocked);
  const requestsList = useFriendsStore((s) => s.requests);
  const groups = useMeshStore((s) => s.groups);
  const activeGroupId = useMeshStore((s) => s.activeGroupId);
  const peers = useMeshStore((s) => s.peers);
  const messages = useMeshStore((s) => s.messages);
  const groupId = ref?.kind === 'member' ? (ref.groupId ?? activeGroupId ?? undefined) : undefined;
  const group = groupId ? groups.find(g => g.groupId === groupId) : undefined;
  const members = useMeshLinkStore(s => !groupId || s.outboxGroupId === groupId ? s.members : s.membersByGroup[groupId]);
  const blockedMap = useChatPrefsStore((s) => s.blocked);
  const mutedThreads = useChatStore((s) => s.mutedThreads);
  const toggleMute = useChatStore((s) => s.toggleMuteThread);
  const statuses = useStatusStore((s) => s.items);
  const nearbyPeople = usePeopleNearbyStore((s) => s.people);
  const nearbyBlocked = usePeopleNearbyStore((s) => s.blocked);
  const pendingReqs = useFriendChatStore((s) => s.pendingReqs);
  const requested = useFriendChatStore((s) => s.requested);
  const nearbyToUser = useFriendChatStore((s) => s.nearbyToUser);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [ownKey, setOwnKey] = useState<string | undefined>(undefined);
  const [viewerKey, setViewerKey] = useState('');
  const [proof, setProof] = useState('');
  const [alias, setAlias] = useState('');

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, []);

  // Nearby friend mappings come from authenticated friend traffic. Group member numbers stay scoped.
  const nearbyRow = useMemo(() => {
    if (ref?.kind !== 'nearby') return null;
    const rows = buildNearbyPeople({ people: nearbyPeople, blocked: nearbyBlocked, nearbyToUser, requested, friends, now });
    return rows.find((r) => r.nearbyId === ref.nearbyId) ?? null;
  }, [ref, nearbyPeople, nearbyBlocked, nearbyToUser, requested, friends, now]);

  const friendUserId = friendUserIdForPerson(ref, nearbyRow?.friendUserId);
  const row = group && ref?.kind === 'member' ? groupContact(group.groupId,ref.memberId,members?.[ref.memberId]?.rpk) : null;
  const binding = useContactPreferences(s => row ? s.bindings[confirmedContactKey(viewerKey,row)] : undefined);
  const friend = row ? matchedContact(row,binding,friends)?.friend :
    friendUserId ? friends.find(f => f.userId === friendUserId) : undefined;
  const nickname = useContactPreferences(s => friend ? s.nicknames[localNicknameKey(viewerKey,friend.ed25519PublicKeyHex)] : undefined);
  useEffect(() => setAlias(nickname ?? ''),[nickname,friend?.ed25519PublicKeyHex]);

  const incoming = ref?.kind === 'friend' && !friend ? requestsList.find((r) => r.userId === ref.userId && r.direction === 'incoming') : undefined;
  const memberId = ref?.kind === 'member' ? ref.memberId : (friend?.memberId ?? incoming?.memberId);
  const link = memberId ? members?.[memberId] : undefined;
  const peer = memberId && (!groupId || groupId === activeGroupId) ? peers[memberId] : undefined;
  const isSelf = ref?.kind === 'member' && ref.memberId === selfId;

  // Only use saved authorship from this group for the display name. Contact matching
  // and private profile details still require their existing verified identity.
  const historyName = ref?.kind === 'member' && groupId && messages.find(message =>
    message.groupId === groupId && message.senderId === ref.memberId && message.verifiedSignature &&
    message.type !== 'system' && message.senderName?.trim())?.senderName;
  const name =
    friend?.displayName ||
    incoming?.displayName ||
    link?.name ||
    peer?.displayName ||
    nearbyRow?.name ||
    historyName ||
    (ref?.kind === 'member' ? `#${ref.memberId}` : ref?.kind === 'nearby' ? `#${ref.nearbyId}` : '');

  const theirKey = friend?.ed25519PublicKeyHex || incoming?.ed25519PublicKeyHex || link?.rpk;
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const identity = await profileIdentity.ensure();
        if (alive) setViewerKey(identity.publicKeyHex);
        void useContactPreferences.getState().load();
      } catch {
        /* identity may be unavailable: fall back to the roster key below */
      }
      const own = friend || incoming ? useAppStore.getState().profile.ed25519PublicKeyHex || profileIdentity.publicKeyHex() : getCachedRosterSigner()?.publicKeyHex;
      if (alive) setOwnKey(own || undefined);
    })();
    return () => {
      alive = false;
    };
  }, [friend, incoming]);
  const myUserId = useAppStore((st) => st.profile.userId);
  const safety = useMemo(() => {
    const keyed = friend || incoming;
    const them = keyed ? { id: keyed.userId, keyHex: theirKey } : { id: `member-${memberId ?? 0}`, keyHex: theirKey };
    const me = keyed ? { id: myUserId ?? '', keyHex: ownKey } : { id: `member-${selfId}`, keyHex: ownKey };
    return safetyNumberFor(me, them);
  }, [ownKey, theirKey, friend, incoming, memberId, myUserId, selfId]);
  const fingerprint = useMemo(() => keyFingerprint(theirKey), [theirKey]);

  const lastHeard = Math.max(link?.lastHeardMs ?? 0, peer?.lastSeenMs ?? 0, friend?.lastSeenMs ?? 0, nearbyRow?.lastSeen ?? 0) || undefined;
  // Round 2 (device, honesty): "nearby" only after a radio hearing; a bridge-only peer is said as such (R5 rule).
  const radioLast = Math.max(link?.radioMs ?? (link && isRadioTransport(link.transport) ? link.lastHeardMs : 0), nearbyRow?.lastSeen ?? 0);
  // Round 2 review: 'Connected over the internet' only for a hearing that really came over the bridge.
  const internetLast = link && link.transport === 'internet' ? link.lastHeardMs : 0;
  const presence = profilePresence({ lastHeardMs: lastHeard, radioLastMs: radioLast, nowMs: now, linkedNow: Boolean(nearbyRow && now - nearbyRow.lastSeen < 95_000), internetLastMs: internetLast });
  const presenceText =
    presence.kind === 'nearby'
      ? u.presenceNearby
      : presence.kind === 'internet'
        ? s3.connectedOverInternet
        : presence.kind === 'recent' || presence.kind === 'offline'
          ? presence.ageMs < 3_600_000
            ? (presence.byRadio ? u.presenceMin : s3.presenceMinAny).replace('{n}', String(Math.max(1, Math.floor(presence.ageMs / 60_000))))
            : (presence.byRadio ? u.presenceHours : s3.presenceHoursAny).replace('{n}', String(Math.floor(presence.ageMs / 3_600_000)))
          : u.presenceUnknown;

  const about = useMemo(() => {
    if (!memberId) return u.profileDefaultAbout;
    const mine = freshStatuses(statuses, now)
      .filter((s) => s.from === memberId)
      .sort((a, b) => b.at - a.at)[0];
    return mine?.txt?.trim() || u.profileDefaultAbout;
  }, [statuses, memberId, now, u.profileDefaultAbout]);

  const dmThread = groupId && memberId ? groupDmThreadId(groupId, memberId) : null;
  const muteThread = friend ? friendThreadId(friend.userId) : dmThread;
  const muted = Boolean(muteThread && mutedThreads[muteThread]);
  const blocked = Boolean(
    (groupId && memberId && blockedMap[blockKey(groupId, memberId)]) || (friend && friendBlocked.some((b) => b.userId === friend.userId)),
  );
  const requestLabel = ref?.kind === 'nearby' && hasStoredRequest(pendingReqs, ref.nearbyId, requested[ref.nearbyId]) ? strings.deliveryDelivered : u.requestSent;
  const requestedAlready = ref?.kind === 'nearby' && nearbyRow?.state === 'requested';

  const common = useMemo(
    () => (memberId ? groupsInCommon(memberId, groups, messages, Object.keys(peers).map(Number), activeGroupId) : []),
    [memberId, groups, messages, peers, activeGroupId],
  );

  const viewerIsGroupAdmin = Boolean(group && isUserGroupAdmin(group, selfId));
  const targetIsAdmin = Boolean(group && memberId && (group.admins ?? []).includes(memberId));
  const actions: ProfileAction[] = ref
    ? profileActions({
        kind: ref.kind,
        isSelf,
        isFriend: Boolean(friend),
        blocked,
        muted,
        viewerIsGroupAdmin,
        targetIsAdmin,
        fromGroup: ref.kind === 'member' && Boolean(ref.groupId) && Boolean(group),
      }).filter((a) => (a === 'mute' || a === 'unmute' ? Boolean(muteThread) : true))
    : [];

  if (!ref || (!name && !friend && !incoming)) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <Header title={u.profile} rtl={rtl} onBack={() => router.back()} />
        <Text style={[styles.gone, align]}>{u.personGone}</Text>
      </SafeAreaView>
    );
  }

  const openMessage = () => {
    if (friend) {
      const current = useFriendsStore.getState().friends;
      const verifiedRow = row ? currentGroupContact(row.group,row.member) : null;
      const target = row ? matchedContact(verifiedRow,binding,current)?.friend :
        current.find(f => f.userId === friend.userId && f.ed25519PublicKeyHex === friend.ed25519PublicKeyHex);
      if (target) router.replace({ pathname:'/(modals)/friend-chat', params:{userId:target.userId, accountKey:target.ed25519PublicKeyHex} } as never);
      return;
    }
    else if (dmThread && groupId) openThread({ pathname: '/(modals)/thread', params: { id: dmThread, groupId } });
    else router.replace('/(modals)/new-chat' as never);
  };

  const confirmContact = () => {
    if (!row || !viewerKey || viewerKey !== profileIdentity.publicKeyHex()) return;
    const candidate = verifyContactProof(proof,row,Date.now());
    const selected = candidate && matchedContact(row,candidate,useFriendsStore.getState().friends);
    if (!candidate || !selected) {
      Alert.alert(contactText.confirm,contactText.invalid);
      return;
    }
    Alert.alert(contactLabel(selected.friend.displayName,selected.friend.ed25519PublicKeyHex),contactText.confirmed,[
      {text:strings.cancel,style:'cancel'},
      {text:contactText.confirm,onPress:async () => {
        const current = currentGroupContact(row.group,row.member);
        const match = matchedContact(current,candidate,useFriendsStore.getState().friends);
        if (!match || viewerKey !== profileIdentity.publicKeyHex() ||
            !(await useContactPreferences.getState().confirm(viewerKey,candidate))) {
          Alert.alert(contactText.confirm,contactText.error);
          return;
        }
        if (!matchedContact(currentGroupContact(row.group,row.member),candidate,useFriendsStore.getState().friends)) return;
        setProof('');
        router.replace({ pathname:'/(modals)/friend-chat', params:{userId:match.friend.userId,accountKey:candidate.accountKey} } as never);
      }},
    ]);
  };

  const addFriend = async () => {
    if (incoming) {
      setBusy(true);
      try {
        if (useFriendsStore.getState().acceptRequest(incoming.userId)) await sendNearbyFriendAck(incoming.userId);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (ref.kind === 'nearby') {
      setBusy(true);
      try {
        const res = await sendNearbyFriendRequest(ref.nearbyId);
        if (!res.ok) Alert.alert(u.addFriend, res.reason === 'queued' ? strings.friendsRequestQueuedOffline : u.nearbyPeopleEmpty);
      } finally {
        setBusy(false);
      }
      return;
    }
    Alert.alert(u.addFriend, u.addFriendHelp.replace('{name}', name), [
      { text: strings.cancel, style: 'cancel' },
      { text: u.nearbyPeople, onPress: () => router.push('/(modals)/new-chat' as never) },
    ]);
  };

  const doBlock = (on: boolean) => {
    const apply = (b: boolean) => {
      if (groupId && memberId) useChatPrefsStore.getState().setBlocked(groupId, memberId, b);
      if (friend) {
        if (b) useFriendsStore.getState().blockUser({ userId: friend.userId, memberId: friend.memberId, displayName: friend.displayName });
        else useFriendsStore.getState().unblockUser(friend.userId);
      }
    };
    if (!on) return apply(false);
    Alert.alert(fill(cc.block, { name }), cc.blockConfirm, [
      { text: strings.cancel, style: 'cancel' },
      { text: fill(cc.block, { name }), style: 'destructive', onPress: () => apply(true) },
    ]);
  };

  const doReport = () => {
    Alert.alert(fill(cc.report, { name }), cc.reportConfirm, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: fill(cc.report, { name }),
        style: 'destructive',
        onPress: () => {
          const sample = memberId
            ? messages
                .filter((m) => m.senderId === memberId && m.text)
                .slice(0, 5)
                .map((m) => `[${new Date(m.timestampMs).toISOString()}] ${m.text}`)
                .join('\n')
            : '';
          const prefs = useChatPrefsStore.getState();
          prefs.addReport({ id: `rep_${Date.now().toString(36)}`, thread: dmThread ?? '', memberId: memberId ?? 0, name, sample, atMs: Date.now() });
          doBlockSilently();
          Alert.alert(fill(cc.report, { name }), cc.reportSaved, [
            { text: cc.close, style: 'cancel' },
            {
              text: cc.reportSend,
              onPress: () =>
                void Linking.openURL(`mailto:admin@smartpathapps.com?subject=${encodeURIComponent(`Report: ${name}`)}&body=${encodeURIComponent(sample)}`),
            },
          ]);
        },
      },
    ]);
  };
  const doBlockSilently = () => {
    if (groupId && memberId) useChatPrefsStore.getState().setBlocked(groupId, memberId, true);
    if (friend) useFriendsStore.getState().blockUser({ userId: friend.userId, memberId: friend.memberId, displayName: friend.displayName });
  };

  const toggleAdmin = async () => {
    if (!group || !memberId) return;
    const ok = await setMemberAdmin(group.groupId, memberId, selfId, !targetIsAdmin);
    if (!ok) {
      if (targetIsAdmin && (group.admins?.length ?? 0) === 1) Alert.alert(strings.cannotDemoteLastAdminTitle, strings.cannotDemoteLastAdminBody);
      else Alert.alert(strings.errorBoundaryTitle);
    }
  };

  const removeFromGroup = () => {
    if (!memberId) return;
    Alert.alert(u.removeFromGroup, u.removeConfirm.replace('{name}', name), [
      { text: strings.cancel, style: 'cancel' },
      {
        text: u.removeFromGroup,
        style: 'destructive',
        onPress: () => {
          useMeshStore.getState().removePeer(memberId);
          router.back();
        },
      },
    ]);
  };

  const has = (a: ProfileAction) => actions.includes(a);
  const Item = ({ icon, label, onPress, danger, testID, right }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; danger?: boolean; testID?: string; right?: React.ReactNode }) => (
    <Pressable style={[styles.item, rtl && styles.rowRev]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
      <Ionicons name={icon} size={22} color={danger ? C.danger : C.textSecondary} />
      <Text style={[styles.itemTxt, danger && { color: C.danger }, align]} allowFontScaling>{label}</Text>
      {right}
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Header title={u.profile} rtl={rtl} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.hero}>
          <Avatar memberId={memberId ?? (ref.kind === 'nearby' ? ref.nearbyId : undefined)} name={name} size={104} online={presence.kind === 'nearby'} />
          <Text style={styles.name} numberOfLines={2} accessibilityRole="header" allowFontScaling>{name}</Text>
          {nickname ? <Text selectable style={styles.userId}>{nickname}</Text> : null}
          <Text selectable style={styles.userId}>{contactLabel(friend?.userId ?? incoming?.userId ??
            (memberId ? '#' + memberId : ref.kind === 'nearby' ? '#' + ref.nearbyId : ''),theirKey)}</Text>
          <View style={styles.presenceRow}>
            <View style={[styles.dot, { backgroundColor: presence.kind === 'nearby' ? C.emerald : C.textMuted }]} />
            <Text style={styles.presence} allowFontScaling>{presenceText}</Text>
          </View>
          {targetIsAdmin && group ? <Text style={styles.badge}>{u.adminBadge}</Text> : null}

        </View>

        {friend && !blocked && <SharedProfileFields account={friend.ed25519PublicKeyHex} />}
        {row && !friend && !isSelf && !blocked && (
          <View style={styles.hero}>
            <TextInput style={styles.userId} placeholder={contactText.code} accessibilityLabel={contactText.code}
              testID="profile-contact-proof" value={proof} onChangeText={setProof} maxLength={600}
              autoCapitalize="none" autoCorrect={false} />
            <Item icon="link-outline" label={contactText.confirm} onPress={confirmContact} testID="profile-confirm-contact" />
          </View>
        )}
        {friend && !blocked && (
          <View style={styles.hero}>
            <TextInput style={styles.userId} placeholder={contactText.nickname} accessibilityLabel={contactText.nickname}
              testID="profile-private-nickname" value={alias} onChangeText={setAlias} maxLength={60} />
            <Item icon="create-outline" label={contactText.save} onPress={async () => {
              if (viewerKey !== profileIdentity.publicKeyHex() ||
                  !(await useContactPreferences.getState().nickname(viewerKey,friend.ed25519PublicKeyHex,alias))) {
                Alert.alert(contactText.nickname,contactText.error);
              }
            }} testID="profile-save-nickname" />
          </View>
        )}
        {isSelf ? (
          <>
            <Text style={[styles.hint, align]}>{u.youTag}</Text>
            <Item icon="qr-code-outline" label={tr140.myQr} onPress={() => router.push({ pathname: '/(modals)/profile-setup', params: { showQr: '1' } } as never)} testID="profile-my-qr" />
          </>
        ) : (
          <View style={[styles.quick, rtl && styles.rowRev]}>
            {has('message') ? (
              <Pressable style={styles.quickBtn} onPress={openMessage} accessibilityRole="button" accessibilityLabel={u.message} testID="profile-message">
                <Ionicons name="chatbubble-ellipses" size={22} color={C.inkOnGold} />
                <Text style={styles.quickTxt}>{u.message}</Text>
              </Pressable>
            ) : null}
            {has('friends') ? (
              <View style={[styles.quickBtn, styles.quickDone]} accessibilityLabel={u.friendsTick} testID="profile-friends">
                <Ionicons name="checkmark-circle" size={22} color={C.emerald} />
                <Text style={[styles.quickTxt, { color: C.emerald }]}>{u.friendsTick}</Text>
              </View>
            ) : null}
            {has('addFriend') ? (
              <Pressable
                style={[styles.quickBtn, styles.quickOutline, (busy || requestedAlready) && { opacity: 0.6 }]}
                onPress={() => void addFriend()}
                disabled={busy || requestedAlready}
                accessibilityRole="button"
                accessibilityLabel={requestedAlready ? requestLabel : incoming ? strings.reqAccept : u.addFriend}
                testID="profile-add-friend"
              >
                <Ionicons name={requestedAlready ? 'time-outline' : 'person-add'} size={22} color={C.gold} />
                <Text style={[styles.quickTxt, { color: C.gold }]}>{requestedAlready ? requestLabel : incoming ? strings.reqAccept : u.addFriend}</Text>
              </Pressable>
            ) : null}
          </View>
        )}

        <View style={styles.card}>
          <Text style={[styles.cardTitle, align]}>{u.profileAbout}</Text>
          <Text style={[styles.cardBody, align]} allowFontScaling>{about}</Text>
        </View>

        {!isSelf ? (
          <View style={styles.card}>
            <Text style={[styles.cardTitle, align]}>{u.safetyNumber}</Text>
            {safety ? (
              <>
                <Text style={styles.safety} selectable allowFontScaling testID="profile-safety-number">{safety}</Text>
                <View style={styles.qrWrap}>
                  <QRCode value={safety.replace(/ /g, '')} size={132} backgroundColor="#FFFFFF" color={C.inkOnGold} />
                </View>
                <Text style={[styles.cardHint, align]} allowFontScaling>{u.safetyHelp.replace('{name}', name)}</Text>
                {friend && friend.ed25519PublicKeyHex ? (
                  // §99 step 3, A23 (U041): kept verified state, bound to the compared identity key.
                  isFriendVerified(friend) ? (
                    <View style={[styles.verifyRow, rtl && styles.rowRev]}>
                      <Ionicons name="shield-checkmark" size={18} color={C.emerald} />
                      <Text style={styles.verifiedTxt} allowFontScaling testID="profile-verified">{s3.verifiedBadge}</Text>
                      <Pressable onPress={() => useFriendsStore.getState().clearFriendVerified(friend.userId)} style={styles.verifyClear} accessibilityRole="button" accessibilityLabel={s3.clearVerified} hitSlop={8}>
                        <Text style={styles.verifyClearTxt} allowFontScaling>{s3.clearVerified}</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable
                      style={[styles.quickBtn, styles.quickOutline]}
                      onPress={() =>
                        Alert.alert(s3.markVerified, s3.verifyConfirm.replace(/\{name\}/g, name), [
                          { text: s3.cancel, style: 'cancel' },
                          { text: s3.markVerified, onPress: () => void useFriendsStore.getState().markFriendVerified(friend.userId, friend.ed25519PublicKeyHex) },
                        ])
                      }
                      accessibilityRole="button"
                      accessibilityLabel={s3.markVerified}
                      testID="profile-mark-verified"
                    >
                      <Text style={[styles.quickTxt, { color: C.gold }]} allowFontScaling>{s3.markVerified}</Text>
                    </Pressable>
                  )
                ) : null}
              </>
            ) : fingerprint ? (
              <>
                <Text style={styles.safety} selectable allowFontScaling testID="profile-fingerprint">{fingerprint}</Text>
                <Text style={[styles.cardHint, align]} allowFontScaling>{u.safetyHelp.replace('{name}', name)}</Text>
              </>
            ) : (
              <Text style={[styles.cardHint, align]} allowFontScaling>{u.safetyNeedFriend.replace('{name}', name)}</Text>
            )}
          </View>
        ) : null}

        {memberId ? (
          <View style={styles.card}>
            <Text style={[styles.cardTitle, align]}>{u.groupsInCommon}</Text>
            {common.length === 0 ? (
              <Text style={[styles.cardHint, align]}>{u.noGroupsInCommon}</Text>
            ) : (
              common.map((g) => (
                <Pressable
                  key={g.groupId}
                  style={[styles.groupRow, rtl && styles.rowRev]}
                  onPress={() => openThread({ pathname: '/(modals)/thread', params: { id: groupThreadId(g.groupId), groupId: g.groupId } })}
                  accessibilityRole="button"
                  accessibilityLabel={g.groupName}
                >
                  <Avatar name={g.groupName} size={36} group />
                  <Text style={[styles.itemTxt, align]} numberOfLines={1}>{g.groupName}</Text>
                </Pressable>
              ))
            )}
          </View>
        ) : null}

        {!isSelf ? (
          <View style={styles.card}>
            {has('mute') || has('unmute') ? (
              <Item
                icon={muted ? 'notifications-outline' : 'notifications-off-outline'}
                label={muted ? u.unmute : u.mute}
                onPress={() => muteThread && toggleMute(muteThread)}
                testID="profile-mute"
              />
            ) : null}
            {has('makeAdmin') || has('removeAdmin') ? (
              <Item icon="shield-checkmark-outline" label={targetIsAdmin ? u.removeAdmin : u.makeAdmin} onPress={() => void toggleAdmin()} testID="profile-admin" />
            ) : null}
            {friend && !isSelf && !blocked && <Item icon="person-remove-outline" testID="profile-unfriend"
              label={language==='en'?'Remove friend':strings.friendsRemoveBtn}
              onPress={()=>Alert.alert(strings.friendsRemoveBtn,strings.friendsRemoveConfirm+' ('+name+')?',[
                {text:strings.cancel,style:'cancel'},
                {text:strings.friendsRemoveBtn,style:'destructive',onPress:()=>{
                  const store=useFriendsStore.getState();
                  if(!store.friends.some(f=>f.userId===friend.userId && f.ed25519PublicKeyHex===friend.ed25519PublicKeyHex))return;
                  store.removeFriend(friend.userId);
                  router.back();
                }}
              ])}/>}
            <Item
              icon={blocked ? 'checkmark-circle-outline' : 'ban-outline'}
              label={fill(blocked ? cc.unblock : cc.block, { name })}
              onPress={() => doBlock(!blocked)}
              danger={!blocked}
              testID="profile-block"
            />
            <Item icon="flag-outline" label={fill(cc.report, { name })} onPress={doReport} danger testID="profile-report" />
            {has('removeFromGroup') ? <Item icon="person-remove-outline" label={u.removeFromGroup} onPress={removeFromGroup} danger testID="profile-remove" /> : null}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Header({ title, rtl, onBack }: { title: string; rtl: boolean; onBack: () => void }) {
  return (
    <View style={[styles.header, rtl && styles.rowRev]}>
      <Pressable onPress={onBack} style={styles.back} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}>
        <Ionicons name={rtl ? 'arrow-forward' : 'arrow-back'} size={24} color={C.textPrimary} />
      </Pressable>
      <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} accessibilityRole="header">{title}</Text>
    </View>
  );
}

export default ProfileScreen;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 8 },
  rowRev: { flexDirection: 'row-reverse' },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: C.textPrimary, fontSize: 20, fontWeight: '700' },
  body: { padding: 16, paddingBottom: 48, gap: 14 },
  hero: { alignItems: 'center', gap: 8, paddingVertical: 8 },
  name: { color: C.textPrimary, fontSize: 24, fontWeight: '700', textAlign: 'center', marginTop: 6 },
  presenceRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  presence: { color: C.textSecondary, fontSize: 15 },
  badge: { color: C.gold, fontSize: 13, fontWeight: '700', borderWidth: 1, borderColor: C.gold, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 2 },
  userId: { color: C.textMuted, fontSize: 13 },
  hint: { color: C.textMuted, fontSize: 14 },
  quick: { flexDirection: 'row', gap: 10 },
  quickBtn: { flex: 1, minHeight: 56, borderRadius: 14, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8 },
  quickOutline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: C.gold },
  quickDone: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: C.emerald },
  quickTxt: { color: C.inkOnGold, fontSize: 14, fontWeight: '700' },
  card: { backgroundColor: C.surface, borderRadius: 14, padding: 14, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  cardTitle: { color: C.gold, fontSize: 12, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  cardBody: { color: C.textPrimary, fontSize: 16, lineHeight: 22 },
  cardHint: { color: C.textMuted, fontSize: 13, lineHeight: 18 },
  safety: { color: C.textPrimary, fontSize: 17, letterSpacing: 1.5, lineHeight: 26, textAlign: 'center', fontVariant: ['tabular-nums'] },
  qrWrap: { alignSelf: 'center', padding: 10, backgroundColor: '#FFFFFF', borderRadius: 12 },
  verifyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  verifiedTxt: { flex: 1, color: C.emerald, fontSize: 15, fontWeight: '700' },
  verifyClear: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  verifyClearTxt: { color: C.textSecondary, fontSize: 14, textDecorationLine: 'underline' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52 },
  itemTxt: { flex: 1, color: C.textPrimary, fontSize: 16 },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  gone: { color: C.textSecondary, fontSize: 16, padding: 24 },
});
