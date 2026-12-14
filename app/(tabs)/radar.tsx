import React, { useEffect, useState } from 'react';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { CallButton } from '@/components/CallButton';
import { JoinBadge } from '@/components/JoinBadge';
import { memberPhone } from '@/engines/PhoneCall';
import { PixelRatio, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import * as Haptics from '@/utils/haptics';
import { useNameResolver } from '@/features/profile/useNameResolver';
import { startCallFlow } from '@/features/call/callActions';
import { BridgeIndicator } from '@/features/bridge/BridgeIndicator';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { usePlatinum } from '@/theme/usePlatinum';
import { hajjRedesignCopy } from '@/components/redesignHajj/strings';
import { tabBarScrollPadding } from '@/theme/tabBarLayout';
import { AppIcons } from '@/theme/icons';
import { Badge, Card, IconButton, ListRow, MoreSection, SectionTitle } from '@/components/ui';
import { StatusBanner } from '@/components/StatusBanner';
import { RadarCanvas } from '@/components/RadarCanvas';
import { ViralShareCard } from '@/components/ViralShareCard';
import { RadarControlCard } from '@/components/RadarControlCard';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { useCompassHeading } from '@/hooks/useCompassHeading';
import { bearingDegrees, haversineMeters } from '@/engines/HaramGeoEngine';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { UmrahP2PBridge, type PocketGuardHealth } from '@modules/umrah-p2p-bridge';
import { t, isRtlLanguage } from '@/i18n/translations';
import type { CrowdDensityProfile, PinnedAnchor } from '@/types';
import { Avatar } from '@/components/chat/Avatar';
import { openMemberProfile } from '@/features/profile/useMemberSheetStore';
import { liveRadarPeers, presenceOf } from '@/mesh/radarPresence';

const CROWD_KEYS: Array<{
  key: CrowdDensityProfile;
  labelKey: 'crowdOpen' | 'crowdNormal' | 'crowdPeak';
}> = [
  { key: 'open_courtyard', labelKey: 'crowdOpen' },
  { key: 'normal_haram', labelKey: 'crowdNormal' },
  { key: 'peak_tawaf', labelKey: 'crowdPeak' },
];

const EVERYDAY_PIN_KEYS: Array<{
  kind: PinnedAnchor['kind'];
  labelKey:
    | 'pinParkedCar'
    | 'pinHotelAirbnb'
    | 'pinAirportGate'
    | 'pinChildCrowdGuard'
    | 'pinConvoyWalkie';
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { kind: 'parked_car', labelKey: 'pinParkedCar', icon: 'car' },
  { kind: 'hotel', labelKey: 'pinHotelAirbnb', icon: 'bed' },
  { kind: 'airport_gate', labelKey: 'pinAirportGate', icon: 'airplane' },
  { kind: 'meeting_point', labelKey: 'pinChildCrowdGuard', icon: 'shield-checkmark' },
  { kind: 'custom', labelKey: 'pinConvoyWalkie', icon: 'radio' },
];

export default function RadarScreen() {
  usePlatinum();
  const styles = makeStyles();
  const nameOf = useNameResolver();
  const linkMembers = useMeshLinkStore((s) => s.members);
  const {
    appMode,
    setAppMode,
    crowdProfile,
    setCrowdProfile,
    currentFloor,
    profile,
    language,
    radarArmed,
  } = useAppStore();
  const { peers, anchors, activeWayfinderPinId, setActiveWayfinderPin, group, groups } = useMeshStore();
  const [pocketHealth, setPocketHealth] = useState<PocketGuardHealth | null>(null);
  const liveLoc = useLiveLocation();
  const headingDeg = useCompassHeading();
  const strings = t(language);
  const copy = hajjRedesignCopy(language);
  const rtl = isRtlLanguage(language);
  const tabInsets = useSafeAreaInsets();
  const listBottomPad = tabBarScrollPadding(tabInsets.bottom, PixelRatio.getFontScale());
  const peerList = Object.values(peers);
  // v11.5.0 / v1.1.0: "in range" = heard in the last 60 s. The list keeps fading peers (≤ 3 min) and lost members whose
  // last-seen point you can still walk to; everyone else drops off (they stay in Friends and chat history).
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);
  const inRangeCount = liveRadarPeers(peerList, nowTick).length;
  const listPeers = peerList.filter(
    (p) => presenceOf(p.lastSeenMs, nowTick) !== 'gone' || (p.proximityZone === 'signal_lost' && Boolean(p.lastSeenCoord)),
  );

  useEffect(() => {
    void UmrahP2PBridge.getPocketGuardHealth().then(setPocketHealth);
  }, []);

  const activePin = anchors.find((a) => a.id === activeWayfinderPinId) ?? anchors[0];
  const pinBearing = activePin ? bearingDegrees(liveLoc.coord, activePin.coord) : 0;
  const relPinDeg = (pinBearing - headingDeg + 360) % 360;
  const pinDistM = activePin
    ? Math.round(haversineMeters(liveLoc.coord, activePin.coord))
    : liveLoc.nearestGateMeters;

  const handleQuickEverydayPin = async (kind: PinnedAnchor['kind'], label: string) => {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await p2pMeshController.broadcastAnchor({
      id: `ev-${kind}-${Date.now()}`,
      kind,
      label: `${label} (${currentFloor})`,
      floor: currentFloor,
      coord: liveLoc.coord,
      pinnedBy: profile.displayName || strings.meFallback,
      timestampMs: Date.now(),
    });
  };

  const zoneLabel = (zone: string, landmark?: string) => {
    if (zone === 'with_you') return strings.zoneWithYou;
    if (zone === 'nearby') return strings.zoneNearby;
    if (zone === 'drifting') return strings.zoneDrifting;
    return `${strings.zoneLost}${landmark ? ` • ${landmark}` : ''}`;
  };

  const pocketHealthy = pocketHealth?.batteryOptimizationIgnored ?? true;
  const radarOn = radarArmed && p2pMeshController.isRunning();
  const rowDirection = rtl ? styles.rowReverse : undefined;
  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBanner />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: listBottomPad }]}>
        <View style={styles.pageHeader}>
          <Text style={[styles.pageTitle, textAlignStyle]} accessibilityRole="header">{strings.sosAction}</Text>
          <Text style={[styles.pageSubtitle, textAlignStyle]}>{copy.safetySubtitle}</Text>
        </View>
        {/* Mode and profile actions retain their existing behaviour. */}
        <View style={[styles.topBar, rowDirection]}>
          <View style={[styles.modeSwitch, rowDirection]} accessibilityRole="tablist">
            <TouchableOpacity
              style={[styles.modeTab, rowDirection, appMode === 'pilgrimage' && styles.modeTabGold]}
              onPress={() => {
                void Haptics.selectionAsync();
                setAppMode('pilgrimage');
              }}
              hitSlop={PlatinumTheme.hitSlop}
              accessibilityRole="tab"
              accessibilityState={{ selected: appMode === 'pilgrimage' }}
              accessibilityLabel={strings.pilgrimageMode}
            >
              <Ionicons
                name={AppIcons.pilgrimage}
                size={15}
                color={
                  appMode === 'pilgrimage'
                    ? PlatinumTheme.colors.inkOnGold
                    : PlatinumTheme.colors.textSecondary
                }
              />
              <Text
                allowFontScaling
                style={[styles.modeTxt, appMode === 'pilgrimage' && styles.modeTxtActive]}
                maxFontSizeMultiplier={2.0}
              >
                {strings.pilgrimageMode}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeTab, rowDirection, appMode === 'everyday' && styles.modeTabCyan]}
              onPress={() => {
                void Haptics.selectionAsync();
                setAppMode('everyday');
              }}
              hitSlop={PlatinumTheme.hitSlop}
              accessibilityRole="tab"
              accessibilityState={{ selected: appMode === 'everyday' }}
              accessibilityLabel={strings.everydayMode}
            >
              <Ionicons
                name={AppIcons.everyday}
                size={15}
                color={
                  appMode === 'everyday'
                    ? PlatinumTheme.colors.inkOnGold
                    : PlatinumTheme.colors.textSecondary
                }
              />
              <Text
                allowFontScaling
                style={[styles.modeTxt, appMode === 'everyday' && styles.modeTxtActive]}
                maxFontSizeMultiplier={2.0}
              >
                {strings.everydayMode}
              </Text>
            </TouchableOpacity>
          </View>
          <IconButton
            icon={AppIcons.profile}
            accessibilityLabel={strings.profileAction}
            onPress={() => router.push('/(modals)/profile-setup')}
          />
        </View>

        {/* The full-width emergency action grows with translated and large text. It opens the existing SOS flow. */}
        <View style={styles.sosWrap}>
          <TouchableOpacity
            testID="sosBigButton"
            style={styles.sosCircle}
            onPress={() => router.push('/(modals)/sos-lost-card')}
            hitSlop={PlatinumTheme.hitSlop}
            accessibilityRole="button"
            accessibilityLabel={strings.sosAction}
          >
            <Ionicons name={AppIcons.sos} size={44} color={PlatinumTheme.colors.inkOnDanger} />
            <Text allowFontScaling style={styles.sosCircleTxt}>
              {strings.sosAction}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Live status strip: Radar state, group, active-radio badge, peers in range */}
        <Card style={styles.statusStrip}>
          <View style={[styles.statusRow, rowDirection]}>
            <Badge
              label={radarOn ? strings.radarStatusOn : strings.radarStatusOff}
              tone={radarOn ? 'emerald' : 'neutral'}
            />
            <View style={[styles.statusGroupWrap, rowDirection]}>
              <Text
                allowFontScaling
                style={[styles.statusGroup, textAlignStyle]}
                maxFontSizeMultiplier={2.0}
              >
                {group?.groupName ?? strings.noGroupYet}
              </Text>
              {groups.length > 1 && group ? (
                <Badge label={strings.activeGroupTag} tone="gold" />
              ) : null}
            </View>
            <Text allowFontScaling style={styles.statusCount} maxFontSizeMultiplier={2.0}>
              {inRangeCount} {strings.inRangeLabel}
            </Text>
          </View>
        </Card>
        <Text
          allowFontScaling
          style={[styles.rangeNote, textAlignStyle]}
          maxFontSizeMultiplier={1.6}
        >
          {strings.honestRangeNote}
        </Text>

        <BridgeIndicator />
        <RadarControlCard />

        {/* Above-the-fold primary actions: SOS, Take me back (Wayfinder), Walkie / Voice */}
        <View style={[styles.primaryRow, rowDirection]}>
          <TouchableOpacity
            style={styles.returnBtn}
            onPress={() => router.push('/(modals)/take-me-back')}
            hitSlop={PlatinumTheme.hitSlop}
            accessibilityRole="button"
            accessibilityLabel={`${strings.takeMeBackAction} ${activePin?.label ?? liveLoc.nearestGate.nameEn}`}
          >
            <View style={{ transform: [{ rotate: `${relPinDeg}deg` }] }}>
              <Ionicons
                name={AppIcons.returnArrow}
                size={24}
                color={PlatinumTheme.colors.gold}
              />
            </View>
            <Text allowFontScaling style={styles.returnTitle} maxFontSizeMultiplier={2.0}>
              {strings.takeMeBackAction}
            </Text>
            <Text allowFontScaling style={styles.returnSub} maxFontSizeMultiplier={2.0}>
              ~{pinDistM}{strings.metersUnitShort} • {activePin?.floor ?? currentFloor}
            </Text>
          </TouchableOpacity>

        </View>

        <TouchableOpacity
          onPress={() => router.push('/(modals)/walkie')}
          style={styles.walkieLink}
          accessibilityRole="button"
          accessibilityLabel={strings.walkieOpenFull}
        >
          <Ionicons name="radio-outline" size={18} color={PlatinumTheme.colors.gold} />
          <Text allowFontScaling style={styles.walkieLinkTxt} maxFontSizeMultiplier={1.8}>{strings.walkieOpenFull}</Text>
          <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={16} color={PlatinumTheme.colors.textMuted} />
        </TouchableOpacity>

        <RadarCanvas peers={peerList} appMode={appMode} />

        <SectionTitle title={`${strings.groupProximityZonesTitle} (${listPeers.length})`} />
        {listPeers.map((peer) => {
          const isDanger =
            peer.alarmState === 'separated' ||
            peer.alarmState === 'signal_lost' ||
            peer.isSos;
          const floorText =
            peer.floorDelta === 0
              ? strings.sameFloorLabel
              : peer.floorDelta > 0
                ? `↑${peer.floorDelta}${strings.floorUnitShort}`
                : `↓${Math.abs(peer.floorDelta)}${strings.floorUnitShort}`;
          const canWalkToLast = peer.proximityZone === 'signal_lost' && Boolean(peer.lastSeenCoord);

          return (
            <ListRow
              key={peer.memberId}
              title={nameOf(peer.memberId, peer.displayName)}
              subtitle={`${zoneLabel(peer.proximityZone, peer.lastSeenLandmark)} • ${floorText} • ${peer.batteryPct}%`}
              danger={isDanger}
              onPress={() => openMemberProfile(peer.memberId)}
              onLongPress={() => void startCallFlow(peer.memberId, nameOf(peer.memberId, peer.displayName))}
              accessibilityLabel={strings.profileOpenA11y.replace('{name}', nameOf(peer.memberId, peer.displayName))}
              leading={
                <View style={{ alignItems: 'center' }}>
                  <Avatar memberId={peer.memberId} name={nameOf(peer.memberId, peer.displayName)} size={40} />
                  <JoinBadge method={linkMembers[peer.memberId]?.jm} />
                </View>
              }
              trailing={
                <View style={styles.trailRow}>
                <CallButton memberId={peer.memberId} phone={memberPhone(linkMembers[peer.memberId])} name={nameOf(peer.memberId, peer.displayName)} />
                {canWalkToLast ? (
                  <TouchableOpacity
                    style={styles.walkBtn}
                    onPress={() => {
                      const pinId = `last-${peer.memberId}`;
                      void p2pMeshController.broadcastAnchor({
                        id: pinId,
                        kind: 'custom',
                        label: `${strings.lastSeenPrefix}: ${nameOf(peer.memberId, peer.displayName)}`,
                        floor: currentFloor,
                        coord: peer.lastSeenCoord!,
                        pinnedBy: strings.radarSourceLabel,
                        timestampMs: Date.now(),
                      });
                      setActiveWayfinderPin(pinId);
                      router.push('/(modals)/wayfinder');
                    }}
                    hitSlop={PlatinumTheme.hitSlop}
                    accessibilityRole="button"
                    accessibilityLabel={`${strings.walkToLastSeen} ${nameOf(peer.memberId, peer.displayName)}`}
                  >
                    <Text allowFontScaling style={styles.walkTxt} maxFontSizeMultiplier={2.0}>
                      {strings.walkToLastSeen}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View style={styles.zonePill}>
                    <Text
                      allowFontScaling
                      style={[
                        styles.zonePillTxt,
                        isDanger && { color: PlatinumTheme.colors.danger },
                      ]}
                      maxFontSizeMultiplier={2.0}
                    >
                      {peer.distanceMeters}
                      {strings.metersUnitShort}
                    </Text>
                  </View>
                )}
                </View>
              }
            />
          );
        })}

        {/* v11.2.0 declutter: secondary tools one tap away under More (nothing removed) */}
        {!pocketHealthy ? (
          <TouchableOpacity
            style={[styles.healthPill, rowDirection, styles.healthWarn]}
            onPress={() => router.push('/(modals)/radio-diagnostics')}
            accessibilityRole="button"
            accessibilityLabel={strings.pocketGuardWarn}
          >
            <Ionicons name={AppIcons.healthWarn} size={16} color={PlatinumTheme.colors.warning} />
            <Text allowFontScaling style={[styles.healthTxt, textAlignStyle]} maxFontSizeMultiplier={2.0}>
              {strings.pocketGuardWarn}
            </Text>
          </TouchableOpacity>
        ) : null}
        <MoreSection id="radar" moreLabel={strings.moreTools} lessLabel={strings.lessTools} rtl={rtl}>
        {/* Pocket Guard + Pair shortcut */}
          <View style={[styles.subActionsRow, rowDirection]}>
            <TouchableOpacity
              style={[styles.healthPill, rowDirection, !pocketHealthy && styles.healthWarn]}
              onPress={() => router.push('/(modals)/radio-diagnostics')}
              hitSlop={PlatinumTheme.hitSlop}
              accessibilityRole="button"
              accessibilityLabel={
                pocketHealthy ? strings.pocketGuardHealthy : strings.pocketGuardWarn
              }
            >
              <Ionicons
                name={pocketHealthy ? AppIcons.healthOk : AppIcons.healthWarn}
                size={16}
                color={pocketHealthy ? PlatinumTheme.colors.success : PlatinumTheme.colors.warning}
              />
              <Text allowFontScaling style={[styles.healthTxt, textAlignStyle]} maxFontSizeMultiplier={2.0}>
                {pocketHealthy ? strings.pocketGuardHealthy : strings.pocketGuardWarn}
              </Text>
            </TouchableOpacity>
  
            <TouchableOpacity
              style={[styles.pairChip, rowDirection]}
              onPress={() => router.push('/(modals)/qr-pairing')}
              hitSlop={PlatinumTheme.hitSlop}
              accessibilityRole="button"
              accessibilityLabel={strings.joinGroup}
            >
              <Ionicons name={AppIcons.qr} size={18} color={PlatinumTheme.colors.gold} />
              <Text allowFontScaling style={styles.pairTxt} maxFontSizeMultiplier={2.0}>
                {strings.joinGroup}
              </Text>
            </TouchableOpacity>
          </View>
  
          {appMode === 'everyday' ? (
            <View style={styles.everydayBox}>
              <SectionTitle title={strings.everydayPinsTitle} />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.chipScroll, rowDirection]}
              >
                {EVERYDAY_PIN_KEYS.map((ep) => {
                  const label = strings[ep.labelKey];
                  return (
                    <TouchableOpacity
                      key={ep.kind}
                      style={[styles.evChip, rowDirection]}
                      onPress={() => void handleQuickEverydayPin(ep.kind, label)}
                      hitSlop={PlatinumTheme.hitSlop}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                    >
                      <Ionicons name={ep.icon} size={16} color={PlatinumTheme.colors.cyan} />
                      <Text allowFontScaling style={styles.evChipTxt} maxFontSizeMultiplier={2.0}>
                        {label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
  
          <View style={[styles.crowdRow, rowDirection]}>
            <Text allowFontScaling style={[styles.crowdLabel, textAlignStyle]} maxFontSizeMultiplier={2.0}>
              {strings.crowdGuardLabel}
            </Text>
            <View style={[styles.crowdChipsWrap, rowDirection]}>
              {CROWD_KEYS.map((c) => {
                const selected = crowdProfile === c.key;
                const label = strings[c.labelKey];
                return (
                  <TouchableOpacity
                    key={c.key}
                    style={[styles.crowdChip, selected && styles.crowdActive]}
                    onPress={() => setCrowdProfile(c.key)}
                    hitSlop={PlatinumTheme.hitSlop}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={label}
                  >
                    <Text
                      allowFontScaling
                      style={[styles.crowdTxt, selected && styles.crowdTxtActive]}
                      maxFontSizeMultiplier={2.0}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <ViralShareCard />
        </MoreSection>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  pageHeader: { gap: 4 },
  pageTitle: { color: PlatinumTheme.colors.textPrimary, fontSize: 28, lineHeight: 36, fontWeight: '700' },
  pageSubtitle: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 22 },
  trailRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  safe: {
    flex: 1,
    backgroundColor: PlatinumTheme.colors.bg,
  },
  body: {
    padding: PlatinumTheme.space[16],
    gap: PlatinumTheme.space[16],
    paddingBottom: PlatinumTheme.space[32],
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: PlatinumTheme.space[8],
  },
  modeSwitch: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: PlatinumTheme.radius.md,
    padding: PlatinumTheme.space[4],
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: PlatinumTheme.space[4],
  },
  modeTab: {
    flex: 1,
    minHeight: PlatinumTheme.minTap,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: PlatinumTheme.space[4],
    paddingHorizontal: PlatinumTheme.space[8],
    paddingVertical: PlatinumTheme.space[4],
    borderRadius: PlatinumTheme.radius.sm,
  },
  modeTabGold: {
    backgroundColor: PlatinumTheme.colors.gold,
  },
  modeTabCyan: {
    backgroundColor: PlatinumTheme.colors.cyan,
  },
  modeTxt: {
    ...PlatinumTheme.typography.caption,
    color: PlatinumTheme.colors.textSecondary,
    flexShrink: 1,
    textAlign: 'center',
  },
  modeTxtActive: {
    color: PlatinumTheme.colors.inkOnGold,
  },
  statusStrip: {
    padding: PlatinumTheme.space[12],
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: PlatinumTheme.space[8],
  },
  statusGroupWrap: {
    flex: 1,
    minWidth: 110,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: PlatinumTheme.space[8],
  },
  statusGroup: {
    ...PlatinumTheme.typography.body,
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
    flexShrink: 1,
  },
  statusCount: {
    ...PlatinumTheme.typography.caption,
    color: PlatinumTheme.colors.cyan,
    flexShrink: 1,
  },
  rangeNote: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 21, marginHorizontal: 4 },
  primaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: PlatinumTheme.space[8],
  },
  sosWrap: { alignItems: 'stretch', paddingVertical: 4 },
  sosCircle: {
    width: '100%',
    minHeight: 176,
    padding: 24,
    borderRadius: 28,
    backgroundColor: PlatinumTheme.colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.danger,
    elevation: 2,
    shadowColor: '#DC2626',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  sosCircleTxt: { color: PlatinumTheme.colors.inkOnDanger, fontSize: 30, lineHeight: 40, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  sosBtn: {
    minWidth: 96,
    minHeight: PlatinumTheme.elderlyMinTap + 6,
    backgroundColor: PlatinumTheme.colors.danger,
    borderRadius: PlatinumTheme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: PlatinumTheme.space[8],
    paddingVertical: PlatinumTheme.space[8],
    gap: PlatinumTheme.space[4],
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.textPrimary,
  },
  sosTxt: {
    ...PlatinumTheme.typography.caption,
    fontWeight: '700',
    color: PlatinumTheme.colors.inkOnDanger,
    textAlign: 'center',
    flexShrink: 1,
  },
  returnBtn: {
    flex: 1,
    minWidth: 130,
    minHeight: PlatinumTheme.elderlyMinTap + 6,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: PlatinumTheme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: PlatinumTheme.space[8],
    paddingVertical: PlatinumTheme.space[8],
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.gold,
    gap: 2,
  },
  returnTitle: {
    ...PlatinumTheme.typography.caption,
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
    textAlign: 'center',
    flexShrink: 1,
  },
  returnSub: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: PlatinumTheme.colors.cyan,
    textAlign: 'center',
    flexShrink: 1,
  },


  subActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: PlatinumTheme.space[8],
  },
  healthPill: {
    flex: 1,
    minWidth: 160,
    minHeight: PlatinumTheme.minTap,
    flexDirection: 'row',
    alignItems: 'center',
    gap: PlatinumTheme.space[8],
    backgroundColor: PlatinumTheme.colors.emeraldSoft,
    borderRadius: PlatinumTheme.radius.sm,
    paddingHorizontal: PlatinumTheme.space[12],
    paddingVertical: PlatinumTheme.space[8],
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.emerald,
  },
  healthWarn: {
    backgroundColor: PlatinumTheme.colors.dangerSoft,
    borderColor: PlatinumTheme.colors.warning,
  },
  healthTxt: {
    ...PlatinumTheme.typography.caption,
    color: PlatinumTheme.colors.textPrimary,
    flex: 1,
    flexShrink: 1,
  },
  pairChip: {
    minHeight: PlatinumTheme.minTap,
    flexDirection: 'row',
    alignItems: 'center',
    gap: PlatinumTheme.space[4],
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: PlatinumTheme.radius.sm,
    paddingHorizontal: PlatinumTheme.space[12],
    paddingVertical: PlatinumTheme.space[8],
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
  },
  pairTxt: {
    ...PlatinumTheme.typography.caption,
    color: PlatinumTheme.colors.gold,
    flexShrink: 1,
  },
  everydayBox: {
    gap: PlatinumTheme.space[8],
  },
  chipScroll: {
    gap: PlatinumTheme.space[8],
  },
  evChip: {
    minHeight: PlatinumTheme.minTap,
    flexDirection: 'row',
    alignItems: 'center',
    gap: PlatinumTheme.space[8],
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    paddingHorizontal: PlatinumTheme.space[12],
    paddingVertical: PlatinumTheme.space[8],
    borderRadius: PlatinumTheme.radius.full,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.cyan,
  },
  evChipTxt: {
    ...PlatinumTheme.typography.caption,
    color: PlatinumTheme.colors.textPrimary,
    flexShrink: 1,
  },
  crowdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: PlatinumTheme.space[8],
  },
  crowdLabel: {
    ...PlatinumTheme.typography.caption,
    color: PlatinumTheme.colors.textSecondary,
    flexShrink: 1,
  },
  crowdChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: PlatinumTheme.space[8],
    flex: 1,
  },
  crowdChip: {
    minHeight: PlatinumTheme.minTap,
    paddingHorizontal: PlatinumTheme.space[12],
    paddingVertical: PlatinumTheme.space[8],
    justifyContent: 'center',
    borderRadius: PlatinumTheme.radius.full,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  crowdActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  crowdTxt: {
    ...PlatinumTheme.typography.caption,
    color: PlatinumTheme.colors.textSecondary,
    flexShrink: 1,
  },
  crowdTxtActive: {
    color: PlatinumTheme.colors.inkOnGold,
  },
  zonePill: {
    minHeight: 36,
    backgroundColor: PlatinumTheme.colors.bg,
    paddingHorizontal: PlatinumTheme.space[12],
    borderRadius: PlatinumTheme.radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zonePillTxt: {
    ...PlatinumTheme.typography.bodyLarge,
    fontWeight: '700',
    color: PlatinumTheme.colors.emerald,
  },
  walkBtn: {
    minHeight: PlatinumTheme.minTap,
    backgroundColor: PlatinumTheme.colors.gold,
    paddingHorizontal: PlatinumTheme.space[12],
    paddingVertical: PlatinumTheme.space[8],
    borderRadius: PlatinumTheme.radius.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  walkTxt: {
    ...PlatinumTheme.typography.caption,
    fontWeight: '700',
    color: PlatinumTheme.colors.inkOnGold,
    flexShrink: 1,
  },
  walkieLink: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 4 },
  walkieLinkTxt: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '500' },
});
