import { ld } from '@/theme/lightAware';
import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import type { ProximityZone, RadarPeer } from '@/types';
import { useNearbyMembers } from '@/hooks/useReachableMembers';
import { isRtlLanguage, t } from '@/i18n/translations';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { agoText, type PresenceStrings } from '@/mesh/friendPresenceText';

/** Step 3, A4 (U013): localised relative time (shared connStatus*Ago strings), no English literals. */
function formatRelativeSeen(lastSeenMs: number, nowMs: number, strings: PresenceStrings): string {
  return agoText(Math.max(0, nowMs - lastSeenMs), strings);
}

export default function FamilyLiveViewScreen() {
  const { language, trustedMemberIds, toggleTrustedMember } = useAppStore();
  const { peers, addAnchor, setActiveWayfinderPin } = useMeshStore();
  // Step 3 (R5): "in range" means heard over a radio, never only through the internet bridge.
  const reachable = useNearbyMembers();
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const nowMs = Date.now();

  const reachableIds = useMemo(
    () => new Set(reachable.map((m) => m.memberId)),
    [reachable]
  );

  // Sort close family (trustedMemberIds) first, then active mesh peers
  const sortedPeers = useMemo(() => {
    const trustedSet = new Set(trustedMemberIds);
    return Object.values(peers).sort((a, b) => {
      const aTrusted = trustedSet.has(a.memberId) ? 0 : 1;
      const bTrusted = trustedSet.has(b.memberId) ? 0 : 1;
      if (aTrusted !== bTrusted) return aTrusted - bTrusted;
      return b.lastSeenMs - a.lastSeenMs;
    });
  }, [peers, trustedMemberIds]);

  const zoneMeta: Record<ProximityZone, { label: string; color: string; bg: string }> = {
    with_you: {
      label: strings.familyZoneWithYou,
      color: PlatinumTheme.colors.emerald,
      bg: X.successSoft,
    },
    nearby: {
      label: strings.familyZoneNearby,
      color: PlatinumTheme.colors.gold,
      bg: X.primarySoft,
    },
    drifting: {
      label: strings.familyZoneDrifting,
      color: PlatinumTheme.colors.amber,
      bg: X.warningSoft,
    },
    signal_lost: {
      label: strings.familyZoneSignalLost,
      color: X.dangerText,
      bg: PlatinumTheme.colors.dangerSoft,
    },
  };

  const handleTakeMeToMember = (peer: RadarPeer) => {
    if (!peer.lastSeenCoord) return;
    const pinId = `family_${peer.memberId}`;
    addAnchor({
      id: pinId,
      kind: 'custom',
      label: peer.displayName,
      floor: 'G',
      coord: peer.lastSeenCoord,
      pinnedBy: 'family',
      timestampMs: Date.now(),
    });
    setActiveWayfinderPin(pinId);
    router.back();
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={[styles.header, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={strings.commonBack}
        >
          <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={26} color={PlatinumTheme.colors.textStrong} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{strings.familyLiveTitle}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.subBanner}>{strings.familyLiveSubtitle}</Text>

        {sortedPeers.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="people-outline" size={44} color={PlatinumTheme.colors.textMuted} />
            <Text style={styles.emptyTitle}>{strings.familyEmptyTitle}</Text>
            <Text style={styles.emptySub}>{strings.familyEmptySub}</Text>
          </View>
        ) : (
          sortedPeers.map((peer) => {
            const isCloseFamily = trustedMemberIds.includes(peer.memberId);
            const inRange = reachableIds.has(peer.memberId) && peer.proximityZone !== 'signal_lost';
            const zone = (zoneMeta[peer.proximityZone] ?? zoneMeta.signal_lost);
            const lastSeenRel = formatRelativeSeen(peer.lastSeenMs, nowMs, strings);
            const gateOrLandmark = peer.lastSeenLandmark || peer.lastGateId || strings.familyUnknownSpot;

            return (
              <View
                key={peer.memberId}
                style={[styles.memberCard, isCloseFamily && styles.memberCardFamily]}
              >
                <View style={[styles.topMemberRow, rtl && styles.rowReverse]}>
                  {(peer as { avatarUri?: string }).avatarUri ? (
                    <Image source={{ uri: (peer as { avatarUri?: string }).avatarUri }} style={styles.avatar} />
                  ) : (
                    <View style={styles.avatarFallback}>
                      <Text style={styles.avatarInitial}>
                        {peer.displayName.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}

                  <View style={{ flex: 1 }}>
                    <Text style={styles.memberName}>{peer.displayName}</Text>
                    <View style={[styles.zoneBadge, { backgroundColor: zone.bg }]}>
                      <Text style={[styles.zoneBadgeTxt, { color: zone.color }]}>
                        {zone.label}
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    style={styles.starBtn}
                    onPress={() => toggleTrustedMember(peer.memberId)}
                    accessibilityRole="button"
                    accessibilityLabel={strings.familyStarToggle}
                    accessibilityState={{ selected: isCloseFamily }}
                  >
                    <Ionicons
                      name={isCloseFamily ? 'star' : 'star-outline'}
                      size={28}
                      color={isCloseFamily ? PlatinumTheme.colors.gold: PlatinumTheme.colors.textMuted}
                    />
                  </TouchableOpacity>
                </View>

                {!inRange ? (
                  <View style={styles.outOfRangeBox}>
                    <Ionicons name="radio-outline" size={18} color={X.dangerText} />
                    <Text style={styles.outOfRangeTxt}>
                      {strings.familyOutOfRangePrefix} {lastSeenRel} • {gateOrLandmark}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.detailLine}>
                    {strings.familyLastGate}: {gateOrLandmark} • {lastSeenRel}
                  </Text>
                )}

                {typeof peer.batteryPct === 'number' ? (
                  <View style={[styles.batteryRow, rtl && styles.rowReverse]}>
                    <Ionicons
                      name={peer.batteryPct <= 20 ? 'battery-dead' : 'battery-half'}
                      size={18}
                      color={peer.batteryPct <= 20 ? X.dangerText : PlatinumTheme.colors.emerald}
                    />
                    <Text style={styles.batteryTxt}>
                      {strings.familyBattery}: {Math.round(peer.batteryPct)}%
                    </Text>
                  </View>
                ) : null}

                {peer.lastSeenCoord ? (
                  <TouchableOpacity
                    style={styles.takeMeBtn}
                    onPress={() => handleTakeMeToMember(peer)}
                    accessibilityRole="button"
                    accessibilityLabel={`${strings.familyTakeMeBtn} ${peer.displayName}`}
                  >
                    <Ionicons name="navigate" size={22} color={PlatinumTheme.colors.inkOnGold} />
                    <Text style={styles.takeMeTxt}>{strings.familyTakeMeBtn}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: PlatinumTheme.colors.surfaceElevated,
  },
  rowReverse: { flexDirection: 'row-reverse' },
  backBtn: {
    minWidth: 52,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1, borderColor: PlatinumTheme.colors.border,
  },
  headerTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700' },
  headerSpacer: { width: 52 },
  scroll: { padding: 16, gap: 14, paddingBottom: 36 },
  subBanner: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 15,
    fontWeight: '700',
    backgroundColor: PlatinumTheme.colors.surface,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1, borderColor: PlatinumTheme.colors.border,
  },
  emptyCard: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.surfaceElevated,
  },
  emptyTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  emptySub: { color: PlatinumTheme.colors.textMuted, fontSize: 15, textAlign: 'center' },
  memberCard: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 20,
    padding: 16,
    gap: 10,
    borderWidth: 2,
    borderColor: PlatinumTheme.colors.surfaceElevated,
  },
  memberCardFamily: {
    borderColor: PlatinumTheme.colors.gold,
  },
  topMemberRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  avatarFallback: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: { color: '#FFF', fontSize: 24, fontWeight: '700' },
  memberName: { color: PlatinumTheme.colors.textStrong, fontSize: 22, fontWeight: '700' },
  zoneBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginTop: 4,
  },
  zoneBadgeTxt: { fontSize: 14, fontWeight: '700' },
  starBtn: {
    minWidth: 52,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outOfRangeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.dangerSoft,
    padding: 12,
    borderRadius: 14,
  },
  outOfRangeTxt: { flex: 1, color: X.dangerText, fontSize: 15, fontWeight: '700' },
  detailLine: { color: PlatinumTheme.colors.textPrimary, fontSize: 16, fontWeight: '700' },
  batteryRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  batteryTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 15, fontWeight: '700' },
  takeMeBtn: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.emerald,
    marginTop: 4,
  },
  takeMeTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 17, fontWeight: '700' },
});
