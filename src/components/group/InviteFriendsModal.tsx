import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import Constants from 'expo-constants';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFriendsStore, type FriendContact } from '@/store/useFriendsStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { canAddMembers, isInvitableFriend, withGroupInviteMark } from '@/engines/FriendGroupInvite';
import { sendFriendDm } from '@/features/nearby/nearbyFriends';
import { buildFriendInviteMessage, friendsNotInGroup, planFriendInvites } from '@/engines/FriendInvite';
import { isPublicKey } from '@/mesh/DirectCrypto';
import { IN_RANGE_MS } from '@/mesh/MeshProtocol';
import { isRtlLanguage, t } from '@/i18n/translations';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { accessibleLineHeight } from '@/theme/scale';
import type { MeshGroup } from '@/types';

export interface InviteFriendsModalProps {
  visible: boolean;
  onClose: () => void;
  group: MeshGroup;
  /** Mesh member ids already in this group (hidden from the picker). */
  groupMemberIds: number[];
}

/**
 * v11.1 "Add from friends": the admin picks saved friends and sends them the group invite.
 * Friends linked right now whose X25519 key we hold get an end-to-end sealed private message over the mesh;
 * everyone else gets the same invite through the phone's share menu (the admin chooses the app and person).
 */
export function InviteFriendsModal({ visible, onClose, group, groupMemberIds }: InviteFriendsModalProps) {
  const language = useAppStore((s) => s.language);
  const selfId = useAppStore((s) => s.profile.memberId);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  const friends = useFriendsStore((s) => s.friends);
  const linkMembers = useMeshLinkStore((s) => s.members);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState(false);

  const candidates = useMemo(() => friendsNotInGroup(friends, groupMemberIds), [friends, groupMemberIds]);
  const sealable = useMemo(() => {
    const now = Date.now();
    const ids = new Set<number>();
    for (const m of Object.values(linkMembers)) {
      if (isPublicKey(m.pk) && now - m.lastHeardMs <= IN_RANGE_MS) ids.add(m.memberId);
    }
    return ids;
  }, [linkMembers]);

  const selectedIds = Object.keys(selected).filter((k) => selected[k]);
  const toggle = (f: FriendContact) => setSelected((prev) => ({ ...prev, [f.userId]: !prev[f.userId] }));

  const send = async () => {
    if (selectedIds.length === 0 || sending) return;
    setSending(true);
    try {
      const storeUrl = (Constants.expoConfig?.extra?.storeShareUrl as string) || 'https://smartpathapps.com/umrah-radar';
      const message = buildFriendInviteMessage(strings.shareGroupInviteMessage, {
        groupName: group.groupName,
        deepLink: zeroTrustSecurity.encodeDeepLinkInvite(group),
        storeUrl,
        codeLine: group.inviteCode ? `\n${strings.shareInviteCodeLine.replace('{code}', group.inviteCode)}` : '',
      });
      if (!canAddMembers(group, selfId)) return; // only the creator / an admin adds members
      // 1.4.0 / 11.9.0: verified friends are added through their end-to-end encrypted friend chat (retried until their
      // receipt arrives, any transport). Anyone it cannot reach that way falls back to the share menu / invite.
      const plan = planFriendInvites(candidates, selectedIds, new Set<number>(), selfId);
      const everyone = [...plan.meshRecipients, ...plan.shareRecipients];
      plan.meshRecipients = [];
      plan.shareRecipients = [];
      let meshSent = 0;
      for (const f of everyone) {
        const res = isInvitableFriend(f) ? await sendFriendDm(f.userId, withGroupInviteMark(message)) : null;
        if (res && res.ok) meshSent += 1;
        else plan.shareRecipients.push(f);
      }
      if (plan.shareRecipients.length > 0) {
        await Share.share({ message });
      }
      Alert.alert(
        strings.inviteFriendsDoneTitle,
        strings.inviteFriendsDoneBody
          .replace('{mesh}', String(meshSent))
          .replace('{shared}', String(plan.shareRecipients.length))
      );
      setSelected({});
      onClose();
    } catch {
      Alert.alert(strings.inviteFriendsErrorTitle, strings.inviteFriendsErrorBody);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <View style={[styles.header, rtl && styles.rowReverse]}>
          <Text allowFontScaling style={[styles.title, align]} accessibilityRole="header">
            {strings.inviteFriendsTitle}
          </Text>
          <Pressable
            onPress={onClose}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.close}
            hitSlop={8}
          >
            <Ionicons name="close" size={24} color={PlatinumTheme.colors.textPrimary} />
          </Pressable>
        </View>
        <Text allowFontScaling style={[styles.sub, align]}>
          {strings.inviteFriendsSubtitle.replace('{groupName}', group.groupName)}
        </Text>

        <ScrollView contentContainerStyle={styles.list}>
          {candidates.length === 0 ? (
            <Text allowFontScaling style={[styles.empty, align]}>
              {strings.inviteFriendsEmpty}
            </Text>
          ) : (
            candidates.map((f) => {
              const on = Boolean(selected[f.userId]);
              const viaMesh = sealable.has(f.memberId);
              return (
                <Pressable
                  key={f.userId}
                  onPress={() => toggle(f)}
                  style={[styles.row, rtl && styles.rowReverse, on && styles.rowOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${f.displayName}, ${viaMesh ? strings.inviteFriendsViaMesh : strings.inviteFriendsViaShare}`}
                >
                  <Ionicons
                    name={on ? 'checkbox' : 'square-outline'}
                    size={24}
                    color={on ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.textSecondary}
                  />
                  <View style={styles.rowText}>
                    <Text allowFontScaling style={[styles.name, align]}>
                      {f.displayName}
                    </Text>
                    <Text allowFontScaling style={[styles.meta, align]}>
                      {viaMesh ? strings.inviteFriendsViaMesh : strings.inviteFriendsViaShare}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </ScrollView>

        <Pressable
          onPress={() => void send()}
          disabled={selectedIds.length === 0 || sending}
          style={[styles.sendBtn, (selectedIds.length === 0 || sending) && styles.disabled]}
          accessibilityRole="button"
          accessibilityState={{ disabled: selectedIds.length === 0 || sending, busy: sending }}
          accessibilityLabel={strings.inviteFriendsSendBtn.replace('{count}', String(selectedIds.length))}
        >
          <Text allowFontScaling style={styles.sendTxt}>
            {strings.inviteFriendsSendBtn.replace('{count}', String(selectedIds.length))}
          </Text>
        </Pressable>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: PlatinumTheme.colors.bg, paddingHorizontal: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, gap: 12 },
  rowReverse: { flexDirection: 'row-reverse' },
  title: { flex: 1, flexShrink: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 20, fontWeight: '700', lineHeight: accessibleLineHeight(20) },
  iconBtn: { minWidth: PlatinumTheme.minTap, minHeight: PlatinumTheme.minTap, alignItems: 'center', justifyContent: 'center' },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: accessibleLineHeight(14), marginTop: 6, marginBottom: 12 },
  list: { paddingBottom: 24, gap: 8 },
  empty: { color: PlatinumTheme.colors.textMuted, fontSize: 15, lineHeight: accessibleLineHeight(15), paddingVertical: 24 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: PlatinumTheme.minTap,
    padding: 12,
    borderRadius: 12,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  rowOn: { borderColor: PlatinumTheme.colors.emerald },
  rowText: { flex: 1, flexShrink: 1 },
  name: { color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700', lineHeight: accessibleLineHeight(16), flexWrap: 'wrap' },
  meta: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: accessibleLineHeight(13), flexWrap: 'wrap' },
  sendBtn: {
    minHeight: PlatinumTheme.minTap,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  disabled: { opacity: 0.5 },
  sendTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 16, fontWeight: '700', lineHeight: accessibleLineHeight(16), textAlign: 'center' },
});
