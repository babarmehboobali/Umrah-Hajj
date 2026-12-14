import { confirmLeaveGroup } from '@/components/chat/confirmLeaveGroup';
import { rotateGroupKeyAuthorized, setMemberAdmin } from '@/engines/GroupAdminActions';
import { identityAuthorityFence } from '@/engines/IdentityRestoreJournal';
import { ld } from '@/theme/lightAware';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router, useLocalSearchParams } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { isUserGroupAdmin, useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useChatStore } from '@/store/useChatStore';
import { pickPhoto, makeAvatar } from '@/engines/ImageTools';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { secureKeyVault } from '@/engines/SecureKeyVault';
import { generateInviteCode, INVITE_CODE_TTL_MS } from '@/engines/GroupInvite';
import { deleteGroup, startMeshSession, switchActiveGroup } from '@/engines/MeshSession';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { rosterSyncBridge } from '@/engines/RosterSyncBridge';
import { ensureRosterIdentity } from '@/engines/RosterIdentity';
import { groupThreadId } from '@/mesh/ChatModel';
import { Avatar } from '@/components/chat/Avatar';
import { t, isRtlLanguage } from '@/i18n/translations';
import { InviteFriendsModal } from '@/components/group/InviteFriendsModal';
import { PlatinumExtras as X } from '@/theme/platinumTokens';

export default function GroupEditModal() {
  const params = useLocalSearchParams<{ groupId?: string; addFriends?: string }>();
  const language = useAppStore((s) => s.language);
  const selfId = useAppStore((s) => s.profile.memberId);
  const localPressureHpa = useAppStore((s) => s.localPressureHpa);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const groups = useMeshStore((s) => s.groups);
  const activeGroupId = useMeshStore((s) => s.activeGroupId);
  const peers = useMeshStore((s) => s.peers);
  const updateGroupMeta = useMeshStore((s) => s.updateGroupMeta);
  const removePeer = useMeshStore((s) => s.removePeer);

  const targetGroup = useMemo(
    () => groups.find((g) => g.groupId === (params.groupId ?? activeGroupId)) ?? groups[0] ?? null,
    [groups, params.groupId, activeGroupId]
  );

  const tid = targetGroup ? groupThreadId(targetGroup.groupId) : '';
  const isMuted = useChatStore((s) => (tid ? Boolean(s.mutedThreads[tid]) : false));
  const toggleMuteThread = useChatStore((s) => s.toggleMuteThread);

  const [name, setName] = useState(targetGroup?.groupName ?? '');
  const [description, setDescription] = useState(targetGroup?.description ?? '');
  const [photoUri, setPhotoUri] = useState<string | undefined>(targetGroup?.photoUri);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [inviteFriendsOpen, setInviteFriendsOpen] = useState(params.addFriends === '1');

  if (!targetGroup) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={[styles.body, { flex: 1, justifyContent: 'center', alignItems: 'center' }]}>
          <Text allowFontScaling style={styles.title}>{strings.groupNotFound}</Text>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
          >
            <Text allowFontScaling style={styles.primaryTxt}>{strings.done}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const isAdmin = isUserGroupAdmin(targetGroup, selfId);
  const isLive = targetGroup.groupId === activeGroupId;
  const adminIds = targetGroup.admins ?? [];
  const peerList = isLive ? Object.values(peers) : [];

  const handlePickPhoto = async () => {
    if (!isAdmin) return;
    try {
      const picked = await pickPhoto('library', true);
      if (!picked) return;
      const avatar = await makeAvatar(picked);
      const next = avatar?.uri ?? picked.uri;
      setPhotoUri(next);
      updateGroupMeta(targetGroup.groupId, { photoUri: next });
    } catch {}
  };

  const handleSaveDetails = async () => {
    if (!isAdmin) return;
    const trimmed = name.trim();
    if (!trimmed) {
      Alert.alert(strings.groupNameRequiredTitle, strings.groupNameRequiredBody);
      return;
    }
    const nameChanged = trimmed !== targetGroup.groupName;
    updateGroupMeta(targetGroup.groupId, {
      groupName: trimmed,
      description: description.trim() || undefined,
      photoUri,
    });
    if (nameChanged) {
      try {
        const signer = await ensureRosterIdentity();
        // A5 r6 correction (SIGN-01): the broadcast only persists / sends under the authority taken with the signer.
        const authority = identityAuthorityFence();
        if (rosterSyncBridge.getRosterState(targetGroup.groupId) && authority()) {
          const { event } = rosterSyncBridge.createRenameEvent(targetGroup.groupId, trimmed, { signer });
          await p2pMeshController.broadcastRosterEvents(targetGroup.groupId, [event], authority);
        }
      } catch {}
    }
    Alert.alert(strings.saved, strings.groupUpdated);
  };

  const handleRegenerateInvite = () => {
    if (!isAdmin) return;
    const nextCode = generateInviteCode();
    const expires = Date.now() + INVITE_CODE_TTL_MS;
    const updated = { ...targetGroup, inviteCode: nextCode, inviteCodeExpiresMs: expires };
    const payload = zeroTrustSecurity.encodeQrPayload(updated);
    updateGroupMeta(targetGroup.groupId, {
      inviteCode: nextCode,
      inviteCodeExpiresMs: expires,
      invitePayload: payload,
    });
    Alert.alert(
      strings.inviteRegeneratedTitle,
      `${strings.inviteCodeShortLabel}: ${nextCode} (${strings.inviteCodeDurationHint})`
    );
  };

  const handleRotateKey = async () => {
    if (!isAdmin) return;
    const fresh = await zeroTrustSecurity.generateNewGroup(
      targetGroup.groupName,
      targetGroup.hotel,
      localPressureHpa
    );
    const nextCode = generateInviteCode();
    const expires = Date.now() + INVITE_CODE_TTL_MS;

    // A5 r6 correction (Codex SIGN-03): the new key is written and used only after the signed roster rotation was
    // accepted and not refused, under an authority no restore withdrew (rotateGroupKeyAuthorized). A refused rotation
    // changes nothing (the current key, record and roster stay) and is reported.
    const rotated = await rotateGroupKeyAuthorized(targetGroup.groupId, async () => {
      await secureKeyVault.saveGroupKey(fresh.groupKeyBase64, targetGroup.groupId);
      updateGroupMeta(targetGroup.groupId, {
        groupKeyBase64: fresh.groupKeyBase64,
        groupHashHex: fresh.groupHashHex,
        inviteCode: nextCode,
        inviteCodeExpiresMs: expires,
      });
    });
    if (!rotated) {
      Alert.alert(strings.errorBoundaryTitle);
      return;
    }
    if (isLive) {
      const latest = useMeshStore.getState().groups.find((g) => g.groupId === targetGroup.groupId);
      if (latest) await startMeshSession(latest);
    }
    Alert.alert(strings.newKeyMadeTitle, strings.newKeyMadeBody);
  };

  const handleToggleAdmin = async (memberId: number) => {
    if (!isAdmin) return;
    const currentlyAdmin = adminIds.includes(memberId);
    const ok = await setMemberAdmin(targetGroup.groupId, memberId, selfId, !currentlyAdmin);
    if (!ok) {
      if (currentlyAdmin && adminIds.length === 1) Alert.alert(strings.cannotDemoteLastAdminTitle, strings.cannotDemoteLastAdminBody);
      else Alert.alert(strings.errorBoundaryTitle);
    }
  };

  const handleLeave = () => confirmLeaveGroup(targetGroup.groupId, strings, () => router.back());

  const handleDelete = () => {
    if (deleteConfirmName.trim().toLowerCase() !== targetGroup.groupName.trim().toLowerCase()) {
      Alert.alert(
        strings.typeGroupNameToDeleteTitle,
        strings.typeGroupNameToDeleteBody.replace('{groupName}', targetGroup.groupName)
      );
      return;
    }
    Alert.alert(
      strings.deleteGroupConfirmTitle,
      strings.deleteGroupHonestNote,
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.deleteGroup,
          style: 'destructive',
          onPress: () => {
            void deleteGroup(targetGroup.groupId).then(() => router.back());
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={[styles.header, rtl && styles.rowReverse]}>
          <Text allowFontScaling style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]}>
            {strings.groupSettingsTitle}
          </Text>
          <TouchableOpacity
            onPress={() => router.back()}
            style={[styles.closeBtn, rtl && { alignItems: 'flex-start' }]}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
          >
            <Text allowFontScaling style={styles.closeTxt}>{strings.done}</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.photoPicker}
          disabled={!isAdmin}
          onPress={() => void handlePickPhoto()}
          accessibilityRole="button"
          accessibilityLabel={strings.changeGroupPhoto}
        >
          {photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.photoImg} />
          ) : (
            <Avatar memberId={1} name={targetGroup.groupName} size={84} group />
          )}
          {isAdmin ? (
            <View style={styles.cameraBadge}>
              <Ionicons name="camera" size={14} color={PlatinumTheme.colors.inkOnGold} />
            </View>
          ) : null}
        </TouchableOpacity>

        {!isLive ? (
          <TouchableOpacity
            style={[styles.goLiveBtn, rtl && styles.rowReverse]}
            onPress={() => void switchActiveGroup(targetGroup.groupId)}
            accessibilityRole="button"
            accessibilityLabel={strings.goLiveOnGroup}
          >
            <Ionicons name="radio" size={18} color={PlatinumTheme.colors.inkOnGold} />
            <Text allowFontScaling style={styles.goLiveTxt}>{strings.goLiveOnGroup}</Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={[styles.actionRow, rtl && styles.rowReverse]}
          onPress={() => toggleMuteThread(tid)}
          accessibilityRole="button"
          accessibilityLabel={isMuted ? strings.unmuteGroup : strings.muteGroup}
          accessibilityState={{ checked: isMuted }}
        >
          <Ionicons
            name={isMuted ? 'volume-mute' : 'notifications'}
            size={20}
            color={isMuted ? PlatinumTheme.colors.amber : PlatinumTheme.colors.gold}
          />
          <Text allowFontScaling style={[styles.actionRowTxt, { textAlign: rtl ? 'right' : 'left' }]}>
            {isMuted ? strings.unmuteGroup : strings.muteGroup}
          </Text>
        </TouchableOpacity>

        <View style={styles.card}>
          <Text allowFontScaling style={[styles.sectionTitle, { textAlign: rtl ? 'right' : 'left' }]}>
            {strings.groupInfoSection}
          </Text>
          <Text allowFontScaling style={[styles.label, { textAlign: rtl ? 'right' : 'left' }]}>
            {strings.groupNameLabel}
          </Text>
          <TextInput
            allowFontScaling
            value={name}
            onChangeText={setName}
            editable={isAdmin}
            accessibilityLabel={strings.groupNameLabel}
            style={[styles.input, { textAlign: rtl ? 'right' : 'left' }, !isAdmin && styles.readOnly]}
            maxLength={36}
          />

          <Text allowFontScaling style={[styles.label, { textAlign: rtl ? 'right' : 'left' }]}>
            {strings.groupDescriptionLabel}
          </Text>
          <TextInput
            allowFontScaling
            value={description}
            onChangeText={setDescription}
            editable={isAdmin}
            accessibilityLabel={strings.groupDescriptionLabel}
            placeholder={strings.groupDescriptionPlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            style={[styles.input, styles.multiline, { textAlign: rtl ? 'right' : 'left' }, !isAdmin && styles.readOnly]}
            maxLength={140}
            multiline
          />

          {isAdmin ? (
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => void handleSaveDetails()}
              accessibilityRole="button"
              accessibilityLabel={strings.saveChanges}
            >
              <Text allowFontScaling style={styles.primaryTxt}>{strings.saveChanges}</Text>
            </TouchableOpacity>
          ) : (
            <Text allowFontScaling style={[styles.hint, { textAlign: rtl ? 'right' : 'left' }]}>
              {strings.onlyAdminsCanEdit}
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <Text allowFontScaling style={[styles.sectionTitle, { textAlign: rtl ? 'right' : 'left' }]}>
            {strings.inviteSection}
          </Text>
          <View style={styles.codeBox}>
            <Text allowFontScaling style={styles.codeLabel}>{strings.inviteCodeLabel}</Text>
            <Text allowFontScaling style={styles.codeValue}>
              {targetGroup.inviteCode ?? strings.inviteCodeEmptyPlaceholder}
            </Text>
          </View>
          <Text allowFontScaling style={[styles.hint, { textAlign: rtl ? 'right' : 'left' }]}>
            {strings.inviteCodeHonestHint}
          </Text>

          <View style={[styles.btnRow, rtl && styles.rowReverse]}>
            <TouchableOpacity
              style={[styles.secondaryBtn, rtl && styles.rowReverse]}
              onPress={() =>
                router.push({ pathname: '/(modals)/qr-pairing', params: { groupId: targetGroup.groupId, mode: 'show' } })
              }
              accessibilityRole="button"
              accessibilityLabel={strings.showQrInvite}
            >
              <Ionicons name="qr-code" size={18} color={PlatinumTheme.colors.gold} />
              <Text allowFontScaling style={styles.secondaryTxt}>{strings.showQrInvite}</Text>
            </TouchableOpacity>

            {isAdmin ? (
              <TouchableOpacity
                style={[styles.secondaryBtn, rtl && styles.rowReverse]}
                onPress={handleRegenerateInvite}
                accessibilityRole="button"
                accessibilityLabel={strings.regenerateInvite}
              >
                <Ionicons name="refresh" size={18} color={PlatinumTheme.colors.cyan} />
                <Text allowFontScaling style={[styles.secondaryTxt, { color: PlatinumTheme.colors.cyan }]}>
                  {strings.regenerateInvite}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {isAdmin ? (
            <TouchableOpacity
              style={[styles.secondaryBtn, rtl && styles.rowReverse]}
              onPress={() => setInviteFriendsOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={strings.addFromFriends}
            >
              <Ionicons name="people-outline" size={18} color={PlatinumTheme.colors.emerald} />
              <Text allowFontScaling style={[styles.secondaryTxt, { color: PlatinumTheme.colors.emerald }]}>
                {strings.addFromFriends}
              </Text>
            </TouchableOpacity>
          ) : null}

          {isAdmin && isLive ? (
            <TouchableOpacity
              style={[styles.secondaryBtn, rtl && styles.rowReverse]}
              onPress={() => router.push('/(modals)/agency-dashboard')}
              accessibilityRole="button"
              accessibilityLabel={strings.agencyDashboardOpenBtn}
            >
              <Ionicons name="stats-chart-outline" size={18} color={PlatinumTheme.colors.gold} />
              <Text allowFontScaling style={[styles.secondaryTxt, { color: PlatinumTheme.colors.gold }]}>
                {strings.agencyDashboardOpenBtn}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text allowFontScaling style={[styles.sectionTitle, { textAlign: rtl ? 'right' : 'left' }]}>
            {strings.membersAndAdminsSection}
          </Text>

          <View style={[styles.memberRow, rtl && styles.rowReverse]}>
            <Avatar memberId={selfId || 1} name={strings.youLabel} size={38} />
            <View style={{ flex: 1 }}>
              <Text allowFontScaling style={[styles.memberName, { textAlign: rtl ? 'right' : 'left' }]}>
                {strings.youLabel}
              </Text>
              <Text allowFontScaling style={[styles.memberMeta, { textAlign: rtl ? 'right' : 'left' }]}>
                {isAdmin ? strings.adminBadge : strings.memberBadge}
              </Text>
            </View>
            {isAdmin && adminIds.length > 1 ? (
              <TouchableOpacity
                style={styles.smallBtn}
                onPress={() => void handleToggleAdmin(selfId)}
                accessibilityRole="button"
                accessibilityLabel={strings.stepDownAdmin}
              >
                <Text allowFontScaling style={styles.smallBtnTxt}>{strings.stepDownAdmin}</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {peerList.map((p) => {
            const peerIsAdmin = adminIds.includes(p.memberId);
            return (
              <View key={p.memberId} style={[styles.memberRow, rtl && styles.rowReverse]}>
                <Avatar memberId={p.memberId} name={p.displayName} size={38} online />
                <View style={{ flex: 1 }}>
                  <Text allowFontScaling style={[styles.memberName, { textAlign: rtl ? 'right' : 'left' }]}>
                    {p.displayName}
                  </Text>
                  <Text allowFontScaling style={[styles.memberMeta, { textAlign: rtl ? 'right' : 'left' }]}>
                    {peerIsAdmin ? strings.adminBadge : strings.memberBadge} • {p.distanceMeters}{strings.distanceMetersShort}
                  </Text>
                </View>
                {isAdmin ? (
                  <View style={[styles.memberActions, rtl && styles.rowReverse]}>
                    <TouchableOpacity
                      style={styles.smallBtn}
                      onPress={() => void handleToggleAdmin(p.memberId)}
                      accessibilityRole="button"
                      accessibilityLabel={peerIsAdmin ? strings.removeAdmin : strings.makeAdmin}
                    >
                      <Text allowFontScaling style={styles.smallBtnTxt}>
                        {peerIsAdmin ? strings.removeAdmin : strings.makeAdmin}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.removeBtn}
                      onPress={() => removePeer(p.memberId)}
                      accessibilityRole="button"
                      accessibilityLabel={strings.removeMember}
                    >
                      <Text allowFontScaling style={styles.removeTxt}>{strings.removeMember}</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            );
          })}

          {peerList.length === 0 ? (
            <Text allowFontScaling style={[styles.hint, { textAlign: rtl ? 'right' : 'left' }]}>
              {isLive ? strings.noPeersInRangeEdit : strings.switchLiveToSeeMembers}
            </Text>
          ) : null}
        </View>

        {isAdmin ? (
          <View style={styles.card}>
            <Text allowFontScaling style={[styles.sectionTitle, { textAlign: rtl ? 'right' : 'left' }]}>
              {strings.securitySection}
            </Text>
            <TouchableOpacity
              style={[styles.warnBtn, rtl && styles.rowReverse]}
              onPress={() => void handleRotateKey()}
              accessibilityRole="button"
              accessibilityLabel={strings.makeNewGroupKey}
            >
              <Ionicons name="key-outline" size={18} color={PlatinumTheme.colors.textStrong} />
              <Text allowFontScaling style={styles.warnBtnTxt}>{strings.makeNewGroupKey}</Text>
            </TouchableOpacity>
            <Text allowFontScaling style={[styles.hint, { textAlign: rtl ? 'right' : 'left' }]}>
              {strings.rotateKeyExplain}
            </Text>
          </View>
        ) : null}

        <TouchableOpacity
          style={[styles.leaveBtn, rtl && styles.rowReverse]}
          onPress={handleLeave}
          accessibilityRole="button"
          accessibilityLabel={strings.leaveGroup}
        >
          <Ionicons name="exit-outline" size={18} color={X.dangerText} />
          <Text allowFontScaling style={styles.leaveTxt}>{strings.leaveGroup}</Text>
        </TouchableOpacity>

        {isAdmin ? (
          <View style={styles.dangerCard}>
            <Text allowFontScaling style={[styles.dangerTitle, { textAlign: rtl ? 'right' : 'left' }]}>
              {strings.deleteGroup}
            </Text>
            <Text allowFontScaling style={[styles.hint, { textAlign: rtl ? 'right' : 'left' }]}>
              {strings.deleteGroupHonestNote}
            </Text>
            <TextInput
              allowFontScaling
              value={deleteConfirmName}
              onChangeText={setDeleteConfirmName}
              accessibilityLabel={strings.deleteGroupConfirmInputLabel}
              placeholder={targetGroup.groupName}
              placeholderTextColor={PlatinumTheme.colors.textMuted}
              style={[styles.input, { textAlign: rtl ? 'right' : 'left' }]}
            />
            <TouchableOpacity
              style={[styles.deleteBtn, rtl && styles.rowReverse]}
              onPress={handleDelete}
              accessibilityRole="button"
              accessibilityLabel={strings.deleteGroup}
            >
              <Ionicons name="trash-outline" size={18} color="#FFF" />
              <Text allowFontScaling style={styles.deleteTxt}>{strings.deleteGroup}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
      </KeyboardSafeView>
      <InviteFriendsModal
        visible={inviteFriendsOpen}
        onClose={() => setInviteFriendsOpen(false)}
        group={targetGroup}
        groupMemberIds={[selfId, ...peerList.map((p) => p.memberId)]}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 14, paddingBottom: 36 },
  rowReverse: { flexDirection: 'row-reverse' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700', flexShrink: 1 },
  closeBtn: { minHeight: 48, minWidth: 64, alignItems: 'flex-end', justifyContent: 'center' },
  closeTxt: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700' },
  photoPicker: { alignSelf: 'center', position: 'relative', minWidth: 48, minHeight: 48 },
  photoImg: { width: 84, height: 84, borderRadius: 42 },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    end: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goLiveBtn: {
    backgroundColor: PlatinumTheme.colors.emerald,
    minHeight: 50,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  goLiveTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 50,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  actionRowTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', flex: 1 },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 20,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 10,
  },
  sectionTitle: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', textAlign: 'left' },
  label: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, fontWeight: '700', textAlign: 'left' },
  input: {
    backgroundColor: PlatinumTheme.colors.bg,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
    fontSize: 14,
    textAlign: 'left',
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  readOnly: { opacity: 0.75 },
  primaryBtn: {
    backgroundColor: PlatinumTheme.colors.gold,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  primaryTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 14, fontWeight: '700' },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  secondaryBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  secondaryTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  codeBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
    alignItems: 'center',
    gap: 2,
  },
  codeLabel: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, textAlign: 'center' },
  codeValue: { color: PlatinumTheme.colors.textStrong, fontSize: 24, fontWeight: '700', letterSpacing: 4 },
  hint: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18, textAlign: 'left' },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4, flexWrap: 'wrap' },
  memberName: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', textAlign: 'left' },
  memberMeta: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, textAlign: 'left' },
  memberActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  smallBtn: {
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    paddingHorizontal: 10,
    minHeight: 48,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtnTxt: { color: PlatinumTheme.colors.cyan, fontSize: 11, fontWeight: '700' },
  removeBtn: {
    backgroundColor: PlatinumTheme.colors.dangerSoft,
    paddingHorizontal: 10,
    minHeight: 48,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeTxt: { color: X.dangerText, fontSize: 11, fontWeight: '700' },
  warnBtn: {
    backgroundColor: PlatinumTheme.colors.danger,
    minHeight: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  warnBtnTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  leaveBtn: {
    backgroundColor: PlatinumTheme.colors.dangerSoft,
    minHeight: 50,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  leaveTxt: { color: ld('#FCA5A5', '#800404'), fontSize: 14, fontWeight: '700', flexShrink: 1 },
  dangerCard: {
    backgroundColor: ld('#1F0B0E', '#F6E5E7'),
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.danger,
    gap: 10,
  },
  dangerTitle: { color: X.dangerText, fontSize: 14, fontWeight: '700', textAlign: 'left' },
  deleteBtn: {
    backgroundColor: PlatinumTheme.colors.danger,
    minHeight: 50,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  deleteTxt: { color: '#FFF', fontSize: 14, fontWeight: '700', flexShrink: 1 },
});
