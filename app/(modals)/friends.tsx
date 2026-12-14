import { useFriendLiveFn } from '@/hooks/useLivePhones';
import { friendPresenceLine } from '@/mesh/friendPresenceText';
import { step3Strings } from '@/i18n/step3Strings';
import { startFriendCallFlow } from '@/features/call/callActions';
import {QrEntry} from '@/features/qrConnect/QrEntry';
import { v116T } from '@/i18n/v116';
import { sendNearbyFriendAck } from '@/features/nearby/nearbyFriends';
import { ld } from '@/theme/lightAware';
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { consentMeshEnabled } from '@/features/consentMesh/flags';
import { CallButton } from '@/components/CallButton';
import { JoinBadge } from '@/components/JoinBadge';
import { memberPhone } from '@/engines/PhoneCall';
import { Ionicons } from '@/components/ui/Icon';
import { QrPlate } from '@/features/qr/QrPlate';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { IN_RANGE_MS } from '@/mesh/MeshProtocol';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { isRtlLanguage, t } from '@/i18n/translations';
import { Pressable } from 'react-native';
import { tree140 } from '@/i18n/settingsTree140';
import { Avatar } from '@/components/chat/Avatar';
import { ui140 } from '@/i18n/ui140';
import { openFriendProfile } from '@/features/profile/useMemberSheetStore';
import { NearbyPeopleList } from '@/components/NearbyPeopleList';
import { ProfileAvatar } from '@/features/profile/ProfileAvatar';
import { profileIdentity, profileShareText } from '@/engines/ProfileIdentity';
import { directKeys } from '@/engines/DirectKeys';
import type { PilgrimRole } from '@/types';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import * as Haptics from '@/utils/haptics';

export type PeopleSection = 'nearby' | 'friends' | 'requests';

/** t615u: also rendered inside the People tab (embedded, one section at a time). With no `section` it is the old all-in-one modal. */
export function FriendsModalInner({ section, embedded, header, topBar, topInsetApplied }: { section?: PeopleSection; embedded?: boolean; header?: React.ReactNode; topBar?: React.ReactNode; /** The parent already pads the top safe area (People tab). */ topInsetApplied?: boolean } = {}) {
  const show = (id: PeopleSection) => !section || section === id;
  const treeStrings = { noPendingRequests: tree140(useAppStore.getState().language).noPendingRequests };
  const { profile, language } = useAppStore();
  const group = useMeshStore((s) => s.group);
  const members = useMeshLinkStore((s) => s.members);
  const {
    friends,
    requests,
    blocked,
    acceptRequest,
    declineRequest,
    rejectForSession,
    removeFriend,
    blockUser,
    unblockUser,
    pruneExpiredRequests,
  } = useFriendsStore();

  const friendLiveFn = useFriendLiveFn();
  const tr = t(language);
  const u140 = ui140(language);
  const rtl = isRtlLanguage(language);
  const [myQr, setMyQr] = useState<string | null>(null);

  useEffect(() => {
    pruneExpiredRequests();
    void (async () => {
      // B3.4 task A: the identity fails closed when the secure store cannot be read: no QR is shown then.
      try {
        await profileIdentity.ensure();
      } catch {
        return;
      }
      await directKeys.ensure();
      setMyQr(profileIdentity.buildMyProfileQr({ ...profile, place: undefined }, directKeys.publicKey()));
    })();
  }, []);

  const roleLabel = (r: PilgrimRole): string => {
    switch (r) {
      case 'pilgrim':
        return tr.profileRolePilgrim;
      case 'group_leader':
        return tr.profileRoleGroupLeader;
      case 'family_head':
        return tr.profileRoleFamilyHead;
      case 'mutawwif':
        return tr.profileRoleMutawwif;
      case 'elderly':
        return tr.profileRoleElderly;
    }
  };

  // Nearby mesh peers already known by this phone (no anonymous lobby broadcast)
  const nearbyPeers = Object.values(members).filter(
    (m) =>
      m.memberId !== profile.memberId &&
      !friends.some((f) => f.memberId === m.memberId) &&
      !blocked.some((b) => b.memberId === m.memberId)
  );

  const handleAccept = async (userId: string) => {
    const accepted = acceptRequest(userId);
    if (!accepted) {
      Alert.alert(tr.friendsTitle, tr.friendsRequestExpired);
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // 11.6.0: a request that came from People nearby is answered over the public channel too.
    // 1.4.0 / 11.9.0: one call answers on every route (Nearby, group mesh) and keeps retrying until the requester confirms.
    await sendNearbyFriendAck(accepted.userId);
  };

  const handleShareMyQr = async () => {
    if (!myQr) return;
    try {
      await Share.share({
        // Stage 1 H2: the signed id (the one inside the QR); profile.userId is empty unless the profile editor stored it.
        message: profileShareText(profile.displayName || 'Pilgrim', profileIdentity.userId() || profile.userId || '', myQr),
      });
    } catch {}
  };

  const confirmRemove = (userId: string, name: string) => {
    Alert.alert(tr.friendsRemoveBtn, `${tr.friendsRemoveConfirm} (${name})?`, [
      { text: tr.profileElderlyNotNow, style: 'cancel' },
      { text: tr.friendsRemoveBtn, style: 'destructive', onPress: () => removeFriend(userId) },
    ]);
  };

  const confirmBlock = (userId: string, memberId: number, name: string) => {
    Alert.alert(tr.friendsBlockBtn, `${tr.friendsBlockConfirm} (${name})?`, [
      { text: tr.profileElderlyNotNow, style: 'cancel' },
      {
        text: tr.friendsBlockBtn,
        style: 'destructive',
        onPress: () => blockUser({ userId, memberId, displayName: name }),
      },
    ]);
  };

  const incomingRequests = requests.filter((r) => r.direction === 'incoming');
  const outgoingRequests = requests.filter((r) => r.direction === 'outgoing');

  return (
    <SafeAreaView style={[styles.safe, topBar ? { backgroundColor: X.appBar } : null]} edges={embedded ? (topInsetApplied ? [] : ['top']) : undefined}>
      {topBar}
      <ScrollView style={topBar ? { backgroundColor: PlatinumTheme.colors.bg } : undefined} contentContainerStyle={[styles.body, embedded && { paddingBottom: 120 }]}>
        <QrEntry/>
        {header ? header : (
        <View style={[styles.row, rtl && styles.rtlRow]}>
          <Text style={styles.title}>{tr.friendsTitle}</Text>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={tr.profileClose}
          >
            <Text style={styles.close}>{tr.profileClose}</Text>
          </TouchableOpacity>
        </View>
        )}

        {consentMeshEnabled && show('nearby') && (
          <TouchableOpacity accessibilityRole="button" style={styles.primaryBtn}
            onPress={() => router.push('/(modals)/consentmesh-invite')}>
            <Text style={styles.primaryBtnTxt}>Signed invitations</Text>
          </TouchableOpacity>
        )}

        {show('nearby') ? (
          <>
        {/* Primary QR Actions */}
        <View style={[styles.actionRow, rtl && styles.rtlRow]}>
          <TouchableOpacity
            style={[styles.primaryBtn, { flex: 1 }]}
            onPress={() => router.push('/(modals)/profile-qr-scan')}
            accessibilityRole="button"
            accessibilityLabel={tr.friendsScanQrBtn}
          >
            <Ionicons name="scan-outline" size={20} color={PlatinumTheme.colors.inkOnGold} />
            <Text style={styles.primaryBtnTxt}>{tr.friendsScanQrBtn}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.outlineBtn, { flex: 1 }]}
            onPress={() => void handleShareMyQr()}
            accessibilityRole="button"
            accessibilityLabel={tr.friendsShowMyQrBtn}
            disabled={!myQr}
          >
            <Ionicons name="qr-code-outline" size={20} color={PlatinumTheme.colors.gold} />
            <Text style={styles.outlineBtnTxt}>{tr.friendsShowMyQrBtn}</Text>
          </TouchableOpacity>
        </View>
        <View style={{ marginTop: 14 }} testID="friends-my-qr-box">
          <QrPlate value={myQr} size={180} testID="friends-my-qr-code" />
        </View>

        {/* 11.6.0 (t470u): everyone nearby with a SmartPath app (this app or RoamMesh), with Add */}
        <TouchableOpacity
          style={[styles.outlineBtn, { marginTop: 10 }]}
          onPress={() => router.push('/(modals)/people-nearby' as never)}
          accessibilityRole="button"
          accessibilityLabel={v116T(language).pnTitle}
        >
          <Ionicons name="people-outline" size={20} color={PlatinumTheme.colors.gold} />
          <Text style={styles.outlineBtnTxt}>{v116T(language).pnTitle}</Text>
        </TouchableOpacity>
          </>
        ) : null}

        {/* Incoming & Outgoing Requests */}
        {show('requests') && incomingRequests.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.sectionHeader}>{tr.friendsIncomingHeader}</Text>
            {incomingRequests.map((req) => (
              <View key={req.id} style={styles.personCard}>
                <View style={[styles.personTop, rtl && styles.rtlRow]}>
                  <Pressable onPress={() => openFriendProfile(req.userId)} accessibilityRole="button" accessibilityLabel={`${u140.profile}: ${req.displayName}`}>
                    <Avatar memberId={req.memberId} name={req.displayName} size={48} />
                  </Pressable>
                  <TouchableOpacity style={{ flex: 1 }} onPress={() => openFriendProfile(req.userId)} accessibilityRole="button" accessibilityLabel={`${u140.profile}: ${req.displayName}`}>
                    <Text style={styles.personName}>{req.displayName}</Text>
                    <Text style={styles.personMeta}>
                      {req.userId} • {roleLabel(req.role)}
                    </Text>
                  </TouchableOpacity>
                </View>
                <View style={[styles.personActions, rtl && styles.rtlRow]}>
                  <TouchableOpacity
                    style={[styles.acceptBtn, { flex: 1 }]}
                    onPress={() => void handleAccept(req.userId)}
                    accessibilityRole="button"
                    accessibilityLabel={tr.friendsAcceptBtn}
                  >
                    <Text style={styles.acceptBtnTxt}>{tr.friendsAcceptBtn}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.declineBtn, { flex: 1 }]}
                    onPress={() => rejectForSession(req.userId)}
                    accessibilityRole="button"
                    accessibilityLabel={tr.friendsDeclineBtn}
                  >
                    <Text style={styles.declineBtnTxt}>{tr.friendsDeclineBtn}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {show('requests') && outgoingRequests.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.sectionHeader}>{tr.friendsOutgoingHeader}</Text>
            {outgoingRequests.map((req) => (
              <View key={req.id} style={styles.personCard}>
                <Text style={styles.personName}>
                  {req.displayName} ({req.userId})
                </Text>
                <Text style={styles.pendingNote}>
                  {req.deliveredOverMesh
                    ? tr.friendsRequestSentMesh
                    : tr.friendsRequestQueuedOffline}
                </Text>
                <TouchableOpacity
                  style={styles.outlineBtn}
                  onPress={() => void handleShareMyQr()}
                  accessibilityRole="button"
                  accessibilityLabel={tr.friendsShowQrForThem}
                >
                  <Text style={styles.outlineBtnTxt}>{tr.friendsShowQrForThem}</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : null}

        {section === 'requests' && incomingRequests.length === 0 && outgoingRequests.length === 0 ? (
          <View style={styles.card} testID="requests-empty">
            <Text style={styles.emptyTxt}>{treeStrings.noPendingRequests}</Text>
          </View>
        ) : null}

        {show('friends') ? (
        <View style={styles.card}>
          <View style={[styles.friendHeading, rtl && styles.rtlRow]}>
            <Text accessibilityRole="header" style={[styles.friendTitle, rtl && styles.textRight]}>{tr.toolFriendsTitle}</Text>
            <Text style={styles.friendCount}>{friends.length}</Text>
          </View>
          {friends.length === 0 ? (
            <Text style={styles.emptyTxt}>{tr.friendsEmptyHint}</Text>
          ) : (
            friends.map((f) => {
              const link = members[f.memberId];
              const live = friendLiveFn({ userId: f.userId, memberId: f.memberId, lastSeenMs: f.lastSeenMs });
              const presence = friendPresenceLine(live, Date.now(), { ...tr, friendLastSeenAny: step3Strings(language).friendLastSeen });
              const inRange = presence?.tone === 'live';
              return (
                <View key={f.userId} style={styles.friendRow}>
                  <View style={[styles.personTop, rtl && styles.rtlRow]}>
                    <Pressable style={[styles.friendIdentity, rtl && styles.rtlRow]} onPress={() => openFriendProfile(f.userId)}
                      accessibilityRole="button" testID={'friendProfile-' + f.userId}>
                      <Avatar memberId={f.memberId} name={f.displayName} size={48} />
                      <View style={styles.personText}>
                        <Text style={[styles.friendName, rtl && styles.textRight]} numberOfLines={2}>{f.displayName}</Text>
                        <Text style={[styles.friendPresence, inRange && styles.statusInRange, rtl && styles.textRight]}>
                          {presence?.text ?? tr.friendsOfflineLastSeen}
                        </Text>
                        <JoinBadge method={link?.jm} />
                      </View>
                    </Pressable>
                    <Pressable accessibilityRole="button" testID={'friendOptions-' + f.userId} style={styles.friendOptions}
                      accessibilityLabel={tr.chatsMoreA11y + ', ' + f.displayName}
                      onPress={() => Alert.alert(f.displayName, f.userId + ' · ' + roleLabel(f.role), [
                        { text: tr.friendsRemoveBtn, onPress: () => confirmRemove(f.userId, f.displayName) },
                        { text: tr.friendsBlockBtn, style: 'destructive', onPress: () => confirmBlock(f.userId, f.memberId, f.displayName) },
                        { text: tr.cancel, style: 'cancel' },
                      ])}>
                      <Ionicons name="ellipsis-horizontal" size={22} color={PlatinumTheme.colors.textSecondary} />
                    </Pressable>
                  </View>
                  <View style={[styles.friendActions, rtl && styles.rtlRow]}>
                    <TouchableOpacity
                      style={[styles.smallPrimaryBtn, styles.friendMessage]}
                      onPress={() => {
                        if (!embedded) router.back();
                        // 11.7.1 (t509u/t510u): every friend opens the private friend chat — with or without a shared group.
                        router.push({ pathname: '/(modals)/friend-chat', params: { userId: f.userId, accountKey: f.ed25519PublicKeyHex } } as never);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={tr.friendsMessageBtn}
                    >
                      <Ionicons name="chatbubble-outline" size={18} color={PlatinumTheme.colors.inkOnGold} />
                      <Text style={styles.smallPrimaryTxt}>{tr.friendsMessageBtn}</Text>
                    </TouchableOpacity>

                    {group ? (
                      <TouchableOpacity
                        style={styles.smallOutlineBtn}
                        onPress={() => void handleShareMyQr()}
                        accessibilityRole="button"
                        accessibilityLabel={tr.friendsInviteGroupBtn}
                      >
                        <Text style={styles.smallOutlineTxt}>{tr.friendsInviteGroupBtn}</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity style={styles.friendCall} accessibilityRole="button"
                      accessibilityLabel={tr.callMemberA11y.replace('{name}', f.displayName)}
                      onPress={() => startFriendCallFlow(f.userId, f.memberId, f.displayName)}>
                      <Ionicons name="call-outline" size={18} color={PlatinumTheme.colors.emerald} />
                      <Text style={styles.friendCallText}>{tr.callLabel}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </View>
        ) : null}

        {show('nearby') ? (
        <View style={styles.card}>
          <Text style={styles.sectionHeader}>{tr.friendsNearbyHeader}</Text>
          {/* 1.4.0 / 11.9.0 (t601u/t602u): every phone nearby with a name, Add friend -> Accept -> Message. No group, no QR. */}
          <NearbyPeopleList />
          {nearbyPeers.length === 0 ? null : (
            nearbyPeers.map((peer) => (
              <View key={peer.memberId} style={styles.personCard}>
                {/* v11.5.0 (t348u): name/meta get the full row width; actions wrap on their own row (the old single
                    row squeezed the text column to ~0 px, so it wrapped one letter per line and filled the screen). */}
                <View style={[styles.personTop, rtl && styles.rtlRow]}>
                  <ProfileAvatar memberId={peer.memberId} name={peer.name} size={48} />
                  <View style={styles.personText}>
                    <Text style={[styles.personName, rtl && styles.textRight]} numberOfLines={2}>{peer.name}</Text>
                    <Text style={[styles.personMeta, rtl && styles.textRight]} numberOfLines={2}>
                      #{peer.memberId} • {(Date.now() - peer.lastHeardMs < IN_RANGE_MS) ? tr.friendsInRange : tr.friendsOfflineLastSeen}
                    </Text>
                    <JoinBadge method={peer.jm} />
                  </View>
                </View>
                <View style={[styles.personActions, rtl && styles.rtlRow]} testID="nearby-actions">
                  <CallButton memberId={peer.memberId} phone={memberPhone(peer)} name={peer.name} />
                  <TouchableOpacity
                    style={styles.smallPrimaryBtn}
                    onPress={() => router.push('/(modals)/profile-qr-scan')}
                    accessibilityRole="button"
                    accessibilityLabel={tr.friendsScanQrBtn}
                  >
                    <Text style={styles.smallPrimaryTxt}>{tr.friendsScanQrBtn}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>
        ) : null}

        {/* Blocked Users */}
        {show('friends') && blocked.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.sectionHeader}>
              {tr.friendsBlockedHeader} ({blocked.length})
            </Text>
            {blocked.map((b) => (
              <View key={b.userId} style={[styles.personTop, rtl && styles.rtlRow]}>
                <Text style={[styles.personMeta, { flex: 1 }]}>
                  {b.displayName} ({b.userId})
                </Text>
                <TouchableOpacity
                  style={styles.smallOutlineBtn}
                  onPress={() => unblockUser(b.userId)}
                  accessibilityRole="button"
                  accessibilityLabel={tr.friendsUnblockBtn}
                >
                  <Text style={styles.smallOutlineTxt}>{tr.friendsUnblockBtn}</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 16, gap: 14, paddingBottom: 36 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rtlRow: { flexDirection: 'row-reverse' },
  textRight: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700' },
  closeBtn: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700' },
  actionRow: { flexDirection: 'row', gap: 10 },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  primaryBtnTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 14, fontWeight: '700' },
  outlineBtn: {
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  outlineBtnTxt: { color: PlatinumTheme.colors.gold, fontSize: 14, fontWeight: '700' },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    gap: 10,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  sectionHeader: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700' },
  helperTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 13 },
  emptyTxt: { color: PlatinumTheme.colors.textMuted, fontSize: 13, fontStyle: 'italic' },
  friendHeading: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 2 },
  friendTitle: { flexShrink: 1, fontSize: 20, fontWeight: '700', color: PlatinumTheme.colors.textStrong },
  friendCount: { fontSize: 14, fontWeight: '600', color: PlatinumTheme.colors.textSecondary, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: PlatinumTheme.colors.bg, borderRadius: 14 },
  friendRow: { gap: 12, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: PlatinumTheme.colors.border },
  friendIdentity: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, gap: 12 },
  friendName: { color: PlatinumTheme.colors.textStrong, fontSize: 17, fontWeight: '700' },
  friendPresence: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, marginTop: 2 },
  friendOptions: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  friendActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  friendMessage: { flexGrow: 1, minHeight: 48, justifyContent: 'center', borderRadius: 16 },
  friendCall: { minHeight: 48, borderRadius: 16, borderWidth: 1, borderColor: PlatinumTheme.colors.border, paddingHorizontal: 16, gap: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  friendCallText: { fontSize: 14, fontWeight: '600', color: PlatinumTheme.colors.emerald },
  personCard: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 12,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  personTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  personText: { flex: 1, minWidth: 0, gap: 2 },
  personName: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700' },
  personMeta: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, fontWeight: '700' },
  statusBadge: { color: PlatinumTheme.colors.textMuted, fontSize: 12, fontWeight: '700', marginTop: 2 },
  statusInRange: { color: PlatinumTheme.colors.emerald },
  pendingNote: { color: PlatinumTheme.colors.amber, fontSize: 13, fontWeight: '700' },
  personActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  acceptBtn: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.emerald,
    justifyContent: 'center',
    alignItems: 'center',
  },
  acceptBtnTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 14, fontWeight: '700' },
  declineBtn: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  declineBtnTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  smallPrimaryBtn: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  smallPrimaryTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 13, fontWeight: '700' },
  smallOutlineBtn: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.gold,
    justifyContent: 'center',
    alignItems: 'center',
  },
  smallOutlineTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700' },
  smallDangerBtn: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.danger,
    justifyContent: 'center',
    alignItems: 'center',
  },
  smallDangerTxt: { color: X.dangerText, fontSize: 13, fontWeight: '700' },
});

export default function FriendsModal() {
  return <FriendsModalInner />;
}
