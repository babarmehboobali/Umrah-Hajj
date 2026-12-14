import { confirmLeaveGroup } from '@/components/chat/confirmLeaveGroup';
import { ld } from '@/theme/lightAware';
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, Share } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { openThreadFromRoster } from '@/navigation/rosterThreadNav';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useMeshStore } from '@/store/useMeshStore';
import { useAppStore } from '@/store/useAppStore';
import { useRitualStore } from '@/store/useRitualStore';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { secureKeyVault } from '@/engines/SecureKeyVault';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { closeUtilityFlow } from '@/ads';
import { Avatar } from '@/components/chat/Avatar';
import { ProfileAvatar } from '@/features/profile/ProfileAvatar';
import { CallButton } from '@/components/CallButton';
import { JoinBadge } from '@/components/JoinBadge';
import { memberPhone } from '@/engines/PhoneCall';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { groupDmThreadId } from '@/mesh/ChatModel';
import { startMeshSession } from '@/engines/MeshSession';
import { t, isRtlLanguage } from '@/i18n/translations';
import { Ionicons } from '@/components/ui/Icon';
import { groupThreadId } from '@/mesh/ChatModel';
import { PlatinumExtras } from '@/theme/platinumTokens';
import { tree140 } from '@/i18n/settingsTree140';
import { canAddMembers } from '@/engines/FriendGroupInvite';
import { ui140 } from '@/i18n/ui140';
import { openMemberProfile } from '@/features/profile/useMemberSheetStore';
import { contactLabel, matchedContact } from '@/features/profile/contactSelection';
import { confirmedContactKey, localNicknameKey, useContactPreferences } from '@/features/profile/contactPreferences';
import { contactStrings } from '@/features/profile/contactStrings';
import { currentGroupContact, groupContact, ownGroupContactProof } from '@/features/profile/groupContact';
import { profileIdentity } from '@/engines/ProfileIdentity';
import { useFriendsStore } from '@/store/useFriendsStore';

const EMPTY_MEMBERS: ReturnType<typeof useMeshLinkStore.getState>['members'] = {};

/** t614u: the only relay text in Group info: one small line. Full courier/relay controls live in Settings > Range & relay. */
function CarryingLine({ rtl, label }: { rtl: boolean; label: string }) {
  const [n, setN] = useState(() => p2pMeshController.getCourierStats().foreignCarried);
  useEffect(() => {
    const read = () => setN(p2pMeshController.getCourierStats().foreignCarried);
    read();
    const id = setInterval(read, 5000);
    return () => clearInterval(id);
  }, []);
  if (!n) return null;
  return (
    <Text testID="groupCarrying" allowFontScaling style={{ color: PlatinumTheme.colors.textMuted, fontSize: 12, textAlign: rtl ? 'right' : 'left', paddingTop: 8 }}>
      {label}: {n}
    </Text>
  );
}

export default function GroupRosterModal() {
  // The thread whose header opened Group info (Stage 1 round 2: "Message" goes back to it instead of stacking a copy).
  const { fromThread } = useLocalSearchParams<{ fromThread?: string }>();
  const { peers, group, updateGroupMeta, renamePeer, removePeer } = useMeshStore();
  const { quietMode, toggleQuietMode, localPressureHpa, language } = useAppStore();
  const { phase, tawafLap, saiLap } = useRitualStore();
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const contactText = contactStrings(language);
  const peerList = Object.values(peers);
  const linkMembers = useMeshLinkStore(s => !group || s.outboxGroupId === group.groupId ? s.members : EMPTY_MEMBERS);
  useEffect(() => { void useContactPreferences.getState().load(); },[]);
  const bindings = useContactPreferences(s => s.bindings);
  const nicknames = useContactPreferences(s => s.nicknames);
  const friends = useFriendsStore(s => s.friends);
  const viewer = useAppStore(s => s.profile.ed25519PublicKeyHex) || profileIdentity.publicKeyHex();
  const labels = new Map(peerList.map(peer => {
    const row = group ? groupContact(group.groupId,peer.memberId,linkMembers[peer.memberId]?.rpk) : null;
    const selected = row && viewer ? matchedContact(row,bindings[confirmedContactKey(viewer,row)],friends) : null;
    const alias = selected && viewer ? nicknames[localNicknameKey(viewer,selected.friend.ed25519PublicKeyHex)] : undefined;
    return [peer.memberId, alias ? alias + ' · ' + peer.displayName : peer.displayName];
  }));
  const u140 = ui140(language);
  const tr140 = tree140(language);
  const selfMemberId = useAppStore((s) => s.profile.memberId);
  const canAdd = canAddMembers(group, selfMemberId);

  const handleRollCall = async () => {
    const label =
      phase === 'sai'
        ? strings.rosterSaiRoundLabel.replace('{lap}', String(saiLap))
        : strings.rosterTawafRoundLabel.replace('{lap}', String(tawafLap));
    await p2pMeshController.requestRollCallCheckIn(label);
    Alert.alert(strings.rosterRollCallSentTitle, strings.rosterRollCallSentBody);
  };

  const rotateKeyForLostPhone = async () => {
    if (!group) return;
    const rotated = await zeroTrustSecurity.generateNewGroup(group.groupName, group.hotel, localPressureHpa);
    await secureKeyVault.saveGroupKey(rotated.groupKeyBase64, group.groupId);
    updateGroupMeta(group.groupId, {
      groupKeyBase64: rotated.groupKeyBase64,
      groupHashHex: rotated.groupHashHex,
    });
    const updated = useMeshStore.getState().groups.find((g) => g.groupId === group.groupId);
    if (updated) await startMeshSession(updated);
    Alert.alert(strings.rosterNewKeyTitle, strings.rosterNewKeyBody);
  };

  async function shareContactProof() {
    if (!group) return;
    try {
      const proof = await ownGroupContactProof(group.groupId);
      if (!proof) throw new Error('Group contact proof unavailable');
      await Share.share({ message:proof });
    } catch {
      Alert.alert(contactText.share,contactText.error);
    }
  }

  function openMemberConversation(member: number) {
    if (group) {
      const row = currentGroupContact(group.groupId,member);
      const viewer = profileIdentity.publicKeyHex();
      const bound = row && viewer ? useContactPreferences.getState().bindings[confirmedContactKey(viewer,row)] : undefined;
      const match = matchedContact(row,bound,useFriendsStore.getState().friends);
      if (match) {
        router.push({pathname:'/(modals)/friend-chat',params:{userId:match.friend.userId,accountKey:match.friend.ed25519PublicKeyHex}} as never);
        return;
      }
    }
    openThreadFromRoster(router,group ? groupDmThreadId(group.groupId,member) : 'dm:' + member,group?.groupId,fromThread);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.row, rtl && styles.rowReverse]}>
          <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {group
              ? strings.rosterGroupTitle.replace('{groupName}', group.groupName)
              : strings.rosterDefaultTitle}
          </Text>
          <TouchableOpacity
            onPress={() => {
              router.back();
              closeUtilityFlow();
            }}
            style={styles.closeBtn}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
          >
            <Text style={styles.close} allowFontScaling>
              {strings.done}
            </Text>
          </TouchableOpacity>
        </View>

        {/* t615u design board: Group info quick actions (Message / Walkie-talkie / Search / Add). */}
        {group ? (
          <View testID="groupQuickActions" style={[styles.quickRow, rtl && styles.rowReverse]}>
            {[
              { id: 'message', icon: 'chatbubble-outline', label: tr140.qaMessage, on: () => openThreadFromRoster(router, groupThreadId(group.groupId), group.groupId, fromThread) },
              { id: 'walkie', icon: 'mic-outline', label: tr140.qaWalkie, on: () => router.push('/(modals)/walkie') },
              { id: 'search', icon: 'search-outline', label: tr140.qaSearch, on: () => router.push('/(modals)/chat-search') },
              ...(canAdd ? [{ id: 'add', icon: 'person-add-outline', label: tr140.qaAdd, on: () => router.push({ pathname: '/(modals)/group-edit', params: { groupId: group.groupId, addFriends: '1' } }) }] : []),
            ].map((q) => (
              <TouchableOpacity key={q.id} testID={`groupQuick-${q.id}`} style={styles.quickBtn} onPress={q.on} accessibilityRole="button" accessibilityLabel={q.label}>
                <Ionicons name={q.icon as never} size={22} color={PlatinumTheme.colors.emerald} />
                <Text style={styles.quickTxt} numberOfLines={1} allowFontScaling maxFontSizeMultiplier={1.3}>{q.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        {/* 1.4.0 / 11.9.0 (t603u): admins see a prominent WhatsApp-style "Add members" row; it opens the friends list
            (friends added nearby with no shared group included). */}
        {group && canAdd ? (
          <TouchableOpacity
            testID="addMembersBtn"
            style={[styles.addMembersBtn, rtl && styles.rowReverse]}
            onPress={() => router.push({ pathname: '/(modals)/group-edit', params: { groupId: group.groupId, addFriends: '1' } })}
            accessibilityRole="button"
            accessibilityLabel={u140.addMembers}
          >
            <View style={styles.addMembersIcon}>
              <Ionicons name="person-add" size={20} color={PlatinumTheme.colors.inkOnGold} />
            </View>
            <Text style={[styles.addMembersTxt, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
              {u140.addMembers}
            </Text>
            <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={PlatinumTheme.colors.textMuted} />
          </TouchableOpacity>
        ) : null}

        {group ? (
          <TouchableOpacity
            style={styles.editGroupBtn}
            onPress={() => router.push({ pathname: '/(modals)/group-edit', params: { groupId: group.groupId } })}
            accessibilityRole="button"
            accessibilityLabel={strings.rosterEditGroupBtn}
          >
            <Text style={[styles.editGroupTxt, { textAlign: 'center' }]} allowFontScaling>
              {strings.rosterEditGroupBtn}
            </Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.rollBtn}
          onPress={() => void handleRollCall()}
          accessibilityRole="button"
          accessibilityLabel={strings.rosterCheckInBtn}
        >
          <Text style={[styles.rollTxt, { textAlign: 'center' }]} allowFontScaling>
            {strings.rosterCheckInBtn}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.quietBtn, quietMode && styles.quietOn]}
          onPress={toggleQuietMode}
          accessibilityRole="button"
          accessibilityLabel={quietMode ? strings.rosterQuietModeOn : strings.rosterQuietModeOff}
        >
          <Text style={[styles.quietTxt, { textAlign: 'center' }]} allowFontScaling>
            {quietMode ? strings.rosterQuietModeOn : strings.rosterQuietModeOff}
          </Text>
        </TouchableOpacity>

        {group && (
          <TouchableOpacity style={styles.smallBtn} accessibilityRole="button" testID="share-group-contact-proof"
            onPress={() => void shareContactProof()}>
            <Text style={styles.smallTxt}>{contactText.share}</Text>
          </TouchableOpacity>
        )}

        {peerList.map((p) => (
          <View key={p.memberId} style={styles.card}>
            <View style={[styles.row, rtl && styles.rowReverse]}>
              <ProfileAvatar memberId={p.memberId} name={p.displayName} size={36} groupId={group?.groupId} />
              <TouchableOpacity
                style={{ flex: 1, marginStart: 10, minHeight: 44, justifyContent: 'center' }}
                onPress={() => openMemberProfile(p.memberId, group?.groupId)}
                accessibilityRole="button"
                accessibilityLabel={labels.get(p.memberId) + " · " + contactLabel("#" + p.memberId,linkMembers[p.memberId]?.rpk)}
                testID={`rosterMember-${p.memberId}`}
              >
                <Text style={[styles.name, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
                  {labels.get(p.memberId)}
                </Text>
                <Text style={[styles.meta, {textAlign:rtl ? 'right' : 'left'}]}>{contactLabel('#' + p.memberId,linkMembers[p.memberId]?.rpk)}</Text>
              </TouchableOpacity>
              <Text style={styles.role} allowFontScaling>
                {p.role === 'elderly'
                  ? strings.rosterRoleElderly
                  : p.role === 'leader'
                    ? strings.rosterRoleLeader
                    : strings.rosterRoleMember}
              </Text>
            </View>
            <Text style={[styles.meta, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
              {strings.rosterMemberMeta
                .replace('{zone}', p.proximityZone)
                .replace('{distance}', String(p.distanceMeters))
                .replace('{battery}', String(p.batteryPct))
                .replace('{gate}', String(p.lastGateId))}
            </Text>
            <View style={[styles.row, rtl && styles.rowReverse, { justifyContent: 'space-between', marginTop: 4 }]}>
              <JoinBadge method={linkMembers[p.memberId]?.jm} />
              <CallButton phone={memberPhone(linkMembers[p.memberId])} name={p.displayName} />
            </View>
            <View style={[styles.actionsRow, rtl && styles.rowReverse]}>
              <TouchableOpacity
                style={styles.smallBtn}
                onPress={() => renamePeer(p.memberId, p.displayName, p.role === 'elderly' ? 'member' : 'elderly')}
                accessibilityRole="button"
                accessibilityLabel={
                  p.role === 'elderly' ? strings.rosterUnflagElderly : strings.rosterFlagElderly
                }
              >
                <Text style={styles.smallTxt} allowFontScaling>
                  {p.role === 'elderly' ? strings.rosterUnflagElderly : strings.rosterFlagElderly}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.smallBtn}
                onPress={() =>
                  openMemberConversation(p.memberId)
                }
                accessibilityRole="button"
                accessibilityLabel={strings.rosterMessageBtn}
              >
                <Text style={styles.smallTxt} allowFontScaling>
                  {strings.rosterMessageBtn}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.delBtn}
                onPress={() => removePeer(p.memberId)}
                accessibilityRole="button"
                accessibilityLabel={strings.rosterRemoveBtn}
              >
                <Text style={styles.delTxt} allowFontScaling>
                  {strings.rosterRemoveBtn}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        {group ? (
          <TouchableOpacity
            testID="leaveGroupBtn"
            style={styles.leaveGroupBtn}
            onPress={() => confirmLeaveGroup(group.groupId, strings, () => router.back(), () => {
              router.push({pathname:'/(modals)/group-edit',params:{groupId:group.groupId}});
            })}
            accessibilityRole="button"
            accessibilityLabel={strings.rosterLeaveGroupBtn}
          >
            <Text style={styles.leaveTxt} allowFontScaling>
              {strings.rosterLeaveGroupBtn}
            </Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={styles.rotateBtn}
          onPress={() => void rotateKeyForLostPhone()}
          accessibilityRole="button"
          accessibilityLabel={strings.rosterRotateKeyBtn}
        >
          <Text style={[styles.rotateTxt, { textAlign: 'center' }]} allowFontScaling>
            {strings.rosterRotateKeyBtn}
          </Text>
        </TouchableOpacity>
        <CarryingLine rtl={rtl} label={strings.rangeCarrying} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  addMembersBtn: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 14, borderRadius: 16, backgroundColor: PlatinumTheme.colors.surface, borderWidth: 1, borderColor: PlatinumTheme.colors.emerald },
  addMembersIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: PlatinumTheme.colors.emerald, alignItems: 'center', justifyContent: 'center' },
  addMembersTxt: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700' },
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  rowReverse: { flexDirection: 'row-reverse' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 18, lineHeight: 24, fontWeight: '700', flex: 1 },
  closeBtn: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  editGroupBtn: {
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 14,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
  },
  editGroupTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  rollBtn: {
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 14,
    minHeight: 48,
    padding: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rollTxt: { color: '#052E16', fontSize: 12, lineHeight: 17, fontWeight: '700' },
  quietBtn: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    minHeight: 48,
    padding: 13,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietOn: { backgroundColor: PlatinumTheme.colors.surfaceElevated, borderColor: PlatinumTheme.colors.gold },
  quietTxt: { color: PlatinumTheme.colors.gold, fontSize: 12, lineHeight: 17, fontWeight: '700' },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 6,
  },
  name: { color: PlatinumTheme.colors.textStrong, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  role: { color: PlatinumTheme.colors.cyan, fontSize: 11, lineHeight: 16, fontWeight: '700' },
  meta: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 17 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  smallBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 11, lineHeight: 15, fontWeight: '700', textAlign: 'center' },
  delBtn: {
    minHeight: 48,
    backgroundColor: ld('#3F1419', '#F6E4E6'),
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leaveGroupBtn: { alignItems: 'center', justifyContent: 'center', minHeight: 52, paddingVertical: 14, marginBottom: 10, borderRadius: 14, backgroundColor: PlatinumTheme.colors.surface, borderWidth: 1.5, borderColor: PlatinumTheme.colors.danger },
  quickRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  quickBtn: { flex: 1, minHeight: 64, borderRadius: 14, borderWidth: 1, borderColor: PlatinumTheme.colors.border, backgroundColor: PlatinumTheme.colors.surface, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4 },
  quickTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  leaveTxt: { color: PlatinumExtras.dangerText, fontSize: 16, lineHeight: 22, fontWeight: '700', textAlign: 'center' },
  delTxt: { color: ld('#FCA5A5', '#800404'), fontSize: 11, lineHeight: 15, fontWeight: '700', textAlign: 'center' },
  rotateBtn: {
    backgroundColor: ld('#7F1D1D', '#F6E4E4'),
    borderRadius: 14,
    minHeight: 48,
    paddingVertical: 13,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  rotateTxt: { color: PlatinumTheme.colors.textStrong, fontWeight: '700', fontSize: 13, lineHeight: 18 },
});
