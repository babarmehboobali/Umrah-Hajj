/**
 * v11.2.0 member profile sheet. Opens from the radar, friends, roster, chat avatars and elderly mode.
 * Shows only what the member chose to share; "My profile" shows exactly what the group sees.
 */
import React, { memo, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { openThread } from '@/navigation/openThread';
import { useShallow } from 'zustand/react/shallow';
import { useNameResolver } from '@/features/profile/useNameResolver';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useCompassHeading } from '@/hooks/useCompassHeading';
import { isRtlLanguage, t, type TranslationStrings } from '@/i18n/translations';
import { Avatar } from '@/components/chat/Avatar';
import { CallButton } from '@/components/CallButton';
import { JoinBadge } from '@/components/JoinBadge';
import { WalkieHoldToTalk } from '@/components/WalkieHoldToTalk';
import { groupDmThreadId } from '@/mesh/ChatModel';
import { isValidE164 } from '@/engines/PhoneCall';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { formatDistance, helloMedicalField, lastSeen, relativeBearing, resolveRole, type ProfileRole } from './memberProfile';
import { useMemberSheetStore } from './useMemberSheetStore';

const C = PlatinumTheme.colors;

function roleLabel(r: ProfileRole, s: TranslationStrings): string {
  return r === 'leader' ? s.profileRoleLeader : r === 'elderly' ? s.profileRoleElderly : s.profileRoleMember;
}
function seenLabel(ms: number | undefined, now: number, s: TranslationStrings): string {
  const l = lastSeen(ms, now);
  if (l.kind === 'now') return s.profileLastSeenNow;
  if (l.kind === 'min') return s.profileLastSeenMin.replace('{n}', String(l.n));
  if (l.kind === 'hours') return s.profileLastSeenHours.replace('{n}', String(l.n));
  return s.profileNeverSeen;
}

const Row = ({ icon, text, rtl }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string; rtl: boolean }) => (
  <View style={[styles.row, rtl && styles.rowRtl]}>
    <Ionicons name={icon} size={20} color={C.textSecondary} />
    <Text style={[styles.rowTxt, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
      {text}
    </Text>
  </View>
);

/** Direction arrow — owns the compass so it only runs while the sheet is open. */
const DirectionArrow = memo(function DirectionArrow({ bearingDeg, label }: { bearingDeg: number; label: string }) {
  const heading = useCompassHeading();
  return (
    <View style={styles.arrowWrap} accessible accessibilityLabel={label}>
      <View style={{ transform: [{ rotate: `${relativeBearing(bearingDeg, heading)}deg` }] }}>
        <Ionicons name="navigate" size={28} color={C.gold} />
      </View>
      <Text style={styles.arrowTxt}>{label}</Text>
    </View>
  );
});

const OtherMember = memo(function OtherMember({ id, s, rtl, onClose }: { id: number; s: TranslationStrings; rtl: boolean; onClose: () => void }) {
  const member = useMeshLinkStore((st) => st.members[id]);
  const peer = useMeshStore((st) => st.peers[id]);
  const { admins, groupId } = useMeshStore(useShallow((st) => ({ admins: st.group?.admins, groupId: st.group?.groupId })));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const tm = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(tm);
  }, []);
  const nameOf = useNameResolver();
  const name = nameOf(id, member?.name ?? peer?.displayName ?? `#${id}`);
  const role = resolveRole(id, admins, member?.role ?? peer?.role);
  const dist = formatDistance(peer?.distanceMeters);
  const battery = member?.batteryPct ?? peer?.batteryPct;
  const phone = member?.phone && isValidE164(member.phone) ? member.phone : null;
  // v11.5.0 / v1.1.0: Locate → wayfinder to their last-seen point when known, else back to the radar.
  const locate = () => {
    onClose();
    if (peer?.lastSeenCoord) {
      const pinId = `last-${id}`;
      void p2pMeshController.broadcastAnchor({
        id: pinId,
        kind: 'custom',
        label: `${s.lastSeenPrefix}: ${name}`,
        floor: useAppStore.getState().currentFloor,
        coord: peer.lastSeenCoord,
        pinnedBy: s.radarSourceLabel,
        timestampMs: Date.now(),
      });
      useMeshStore.getState().setActiveWayfinderPin(pinId);
      router.push('/(modals)/wayfinder');
    } else {
      router.push('/(tabs)/radar');
    }
  };
  const openChat = () => {
    onClose();
    openThread({ pathname: '/(modals)/thread', params: { id: groupId ? groupDmThreadId(groupId, id) : `dm:${id}`, groupId } });
  };
  return (
    <>
      <View style={[styles.head, rtl && styles.rowRtl]}>
        <Avatar memberId={id} name={name} size={72} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[styles.name, { textAlign: rtl ? 'right' : 'left' }]} numberOfLines={2} allowFontScaling>
            {name}
          </Text>
          <Text style={[styles.role, { textAlign: rtl ? 'right' : 'left' }]}>{roleLabel(role, s)}</Text>
          <JoinBadge method={member?.jm} />
        </View>
      </View>
      <Row icon="time-outline" text={seenLabel(member?.lastHeardMs ?? peer?.lastSeenMs, now, s)} rtl={rtl} />
      {dist && peer ? <DirectionArrow bearingDeg={peer.bearingDeg} label={s.profileDistance.replace('{distance}', dist)} /> : null}
      {peer && Number.isFinite(peer.filteredRssi) && peer.filteredRssi < 0 && peer.transport !== 'internet' ? (
        <Row icon="cellular-outline" text={s.profileSignal.replace('{rssi}', String(Math.round(peer.filteredRssi)))} rtl={rtl} />
      ) : null}
      {typeof battery === 'number' && battery >= 0 ? <Row icon="battery-half-outline" text={s.profileBattery.replace('{pct}', String(Math.round(battery)))} rtl={rtl} /> : null}
      <CallButton memberId={id} phone={phone} name={name} size="lg" />
      <View style={[styles.actions, rtl && styles.rowRtl]}>
        <Pressable style={styles.secondary} onPress={openChat} accessibilityRole="button" accessibilityLabel={s.profileMessage}>
          <Ionicons name="chatbubble-outline" size={20} color={C.textPrimary} />
          <Text style={styles.secondaryTxt}>{s.profileMessage}</Text>
        </Pressable>
        <Pressable
          style={styles.secondary}
          onPress={() => {
            onClose();
            router.push({ pathname: '/(modals)/walkie', params: { to: String(id) } });
          }}
          accessibilityRole="button"
          accessibilityLabel={s.walkieOpenFull}
        >
          <Ionicons name="radio-outline" size={20} color={C.textPrimary} />
          <Text style={styles.secondaryTxt}>{s.walkieScreenTitle}</Text>
        </Pressable>
        <Pressable style={styles.secondary} onPress={locate} accessibilityRole="button" accessibilityLabel={s.profileLocate} testID="profile-locate">
          <Ionicons name="navigate-outline" size={20} color={C.textPrimary} />
          <Text style={styles.secondaryTxt}>{s.profileLocate}</Text>
        </Pressable>
      </View>
      <Text style={[styles.section, { textAlign: rtl ? 'right' : 'left' }]}>{s.profileWalkie.replace('{name}', name)}</Text>
      <WalkieHoldToTalk targetPeerId={String(id)} compact />
      {member?.med ? (
        <View style={styles.medBox}>
          <Text style={[styles.section, { textAlign: rtl ? 'right' : 'left' }]}>{s.profileMedicalTitle}</Text>
          <Text style={[styles.rowTxt, { textAlign: rtl ? 'right' : 'left' }]} allowFontScaling>
            {member.med}
          </Text>
        </View>
      ) : null}
    </>
  );
});

const MyProfile = memo(function MyProfile({ s, rtl, onClose }: { s: TranslationStrings; rtl: boolean; onClose: () => void }) {
  const profile = useAppStore((st) => st.profile);
  const admins = useMeshStore((st) => st.group?.admins);
  const joinMethod = useMeshStore((st) => st.group?.joinMethod);
  const med = helloMedicalField(profile);
  const phone = profile.sharePhone && profile.phone && isValidE164(profile.phone) ? profile.phone : null;
  return (
    <>
      <Text style={[styles.hint, { textAlign: rtl ? 'right' : 'left' }]}>{s.profileSheetHowOthersSee}</Text>
      <View style={[styles.head, rtl && styles.rowRtl]}>
        <Avatar memberId={profile.memberId} name={profile.displayName || '—'} size={72} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[styles.name, { textAlign: rtl ? 'right' : 'left' }]} numberOfLines={2}>
            {profile.displayName || '—'}
          </Text>
          <Text style={[styles.role, { textAlign: rtl ? 'right' : 'left' }]}>{roleLabel(resolveRole(profile.memberId, admins, profile.role), s)}</Text>
          <JoinBadge method={joinMethod} />
        </View>
      </View>
      <Row icon="call-outline" text={phone ?? s.profileHiddenPhone} rtl={rtl} />
      <Row icon="medkit-outline" text={med || s.profileHiddenMedical} rtl={rtl} />
      <Pressable
        style={styles.secondary}
        onPress={() => {
          onClose();
          router.push('/(modals)/profile-setup');
        }}
        accessibilityRole="button"
        accessibilityLabel={s.profileSheetEdit}
      >
        <Ionicons name="create-outline" size={20} color={C.textPrimary} />
        <Text style={styles.secondaryTxt}>{s.profileSheetEdit}</Text>
      </Pressable>
    </>
  );
});

/** Mounted once at the root. */
export function MemberProfileSheet() {
  const open = useMemberSheetStore((st) => st.open);
  const close = useMemberSheetStore((st) => st.close);
  const language = useAppStore((st) => st.language);
  const { s, rtl } = useMemo(() => ({ s: t(language), rtl: isRtlLanguage(language) }), [language]);
  if (open === null) return null;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={close} accessibilityRole="button" accessibilityLabel={s.profileClose} />
      <View style={styles.sheet}>
        <View style={[styles.titleRow, rtl && styles.rowRtl]}>
          <Text style={styles.title}>{open === 'self' ? s.profileSheetMyTitle : s.profileSheetTitle}</Text>
          <Pressable style={styles.close} onPress={close} accessibilityRole="button" accessibilityLabel={s.profileClose} hitSlop={8}>
            <Ionicons name="close" size={24} color={C.textPrimary} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 32 }}>
          {open === 'self' ? <MyProfile s={s} rtl={rtl} onClose={close} /> : <OtherMember id={open} s={s} rtl={rtl} onClose={close} />}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '86%', backgroundColor: C.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 24, paddingTop: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 },
  rowRtl: { flexDirection: 'row-reverse' },
  title: { color: C.textPrimary, fontSize: 18, fontWeight: '600' },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  name: { color: C.textPrimary, fontSize: 22, fontWeight: '600' },
  role: { color: C.textSecondary, fontSize: 15 },
  hint: { color: C.textMuted, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 48 },
  rowTxt: { color: C.textPrimary, fontSize: 16, flexShrink: 1 },
  arrowWrap: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 48 },
  arrowTxt: { color: C.textPrimary, fontSize: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  secondary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, paddingHorizontal: 16, borderRadius: 8, borderWidth: 1, borderColor: C.border, flexGrow: 1 },
  secondaryTxt: { color: C.textPrimary, fontSize: 16, fontWeight: '500' },
  section: { color: C.textSecondary, fontSize: 14, fontWeight: '600' },
  medBox: { gap: 8, padding: 16, borderRadius: 8, backgroundColor: C.surfaceElevated },
});
