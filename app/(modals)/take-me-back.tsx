import { ld } from '@/theme/lightAware';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Vibration } from '@/utils/haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { HaramLandmarkDirectory } from '@/components/HaramLandmarkDirectory';
import { type ExtendedHaramLandmark } from '@/data/haramGates';
import {
  computeCompassGuidance,
  resolveTakeMeBackDestination,
  type GroupPeerSnapshot,
  type TakeMeBackMode,
} from '@/engines/TakeMeBackEngine';
import { useCompassHeading } from '@/hooks/useCompassHeading';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { isRtlLanguage, t } from '@/i18n/translations';
import { useMeshStore } from '@/store/useMeshStore';
import { useAppStore } from '@/store/useAppStore';
import type { GeoCoord, PinnedAnchor } from '@/types';
import { PlatinumTheme } from '@/theme/platinumTheme';

interface MeshStoreSlice {
  language?: string;
  anchors?: PinnedAnchor[];
  activeWayfinderPinId?: string | null;
  hotel?: { name?: string; coord?: GeoCoord | null } | null;
  peers?: Record<string, GroupPeerSnapshot> | GroupPeerSnapshot[];
  addAnchor?: (anchor: Omit<PinnedAnchor, 'id' | 'createdAt'>) => string | void;
  setActiveWayfinderPin?: (id: string) => void;
}

export default function TakeMeBackModalScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string; landmarkId?: string }>();
  const store = useMeshStore() as unknown as MeshStoreSlice;
  const language = useAppStore((st) => st.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const initialMode: TakeMeBackMode =
    params.mode === 'group' ||
    params.mode === 'anchor' ||
    params.mode === 'landmark'
      ? params.mode
      : params.landmarkId
      ? 'landmark'
      : 'hotel';

  const [mode, setMode] = useState<TakeMeBackMode>(initialMode);
  const [selectedAnchorId, setSelectedAnchorId] = useState<string | null>(
    store.activeWayfinderPinId ?? null
  );
  const [selectedLandmarkId, setSelectedLandmarkId] = useState<number | null>(
    params.landmarkId ? Number(params.landmarkId) : 79
  );
  const [hapticsEnabled, setHapticsEnabled] = useState(true);
  const [showDirectory, setShowDirectory] = useState(false);

  const location = useLiveLocation();
  const headingDeg = useCompassHeading();

  const anchors = store.anchors ?? [];
  const peerList: GroupPeerSnapshot[] = useMemo(() => {
    if (!store.peers) return [];
    return Array.isArray(store.peers)
      ? store.peers
      : Object.values(store.peers);
  }, [store.peers]);

  const destination = useMemo(
    () =>
      resolveTakeMeBackDestination({
        mode,
        hotelCoord: store.hotel?.coord ?? null,
        hotelName: store.hotel?.name ?? null,
        anchors,
        selectedAnchorId,
        selectedLandmarkId,
        peers: peerList,
      }),
    [mode, store.hotel, anchors, selectedAnchorId, selectedLandmarkId, peerList]
  );

  const guidance = useMemo(
    () =>
      computeCompassGuidance(
        location.hasGpsLock ? location.coord : null,
        destination.coord,
        {
          hasGpsLock: location.hasGpsLock,
          gpsAccuracyMeters: location.accuracyMeters,
          headingDeg,
        }
      ),
    [location.hasGpsLock, location.coord, location.accuracyMeters, destination.coord, headingDeg]
  );

  const wasFacingRef = useRef(false);
  useEffect(() => {
    if (!hapticsEnabled) return;
    if (guidance.isFacingTarget && !wasFacingRef.current && guidance.arrowDegrees != null) {
      if (Platform.OS !== 'web') {
        Vibration.vibrate(45);
      }
    }
    wasFacingRef.current = guidance.isFacingTarget;
  }, [guidance.isFacingTarget, guidance.arrowDegrees, hapticsEnabled]);

  const handleSelectLandmark = (landmark: ExtendedHaramLandmark) => {
    setSelectedLandmarkId(landmark.id);
    setMode('landmark');
    setShowDirectory(false);
  };

  const handleSavePinLandmark = (landmark: ExtendedHaramLandmark) => {
    if (true) {
      useMeshStore.getState().addAnchor({
        id: `lm_${landmark.id}`,
        kind: landmark.kind === 'gate' ? 'gate' : 'meeting_point',
        label: landmark.nameEn,
        coord: landmark.coord,
        note: landmark.description,
        floor: landmark.floor ?? 'G',
        pinnedBy: 'me',
        timestampMs: Date.now(),
      });
    }
  };

  const modeTabs: { key: TakeMeBackMode; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'hotel', label: strings.tmbModeHotel, icon: 'bed-outline' },
    { key: 'group', label: strings.tmbModeGroup, icon: 'people-outline' },
    { key: 'anchor', label: strings.tmbModeSaved, icon: 'bookmark-outline' },
    { key: 'landmark', label: strings.tmbModeGates, icon: 'navigate-outline' },
  ];

  const formatDistance = (meters: number): string => {
    if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
    return `${meters} m`;
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={[styles.header, rtl && styles.rowReverse]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={strings.tmbClose}
          style={styles.closeBtn}
          onPress={() => router.back()}
        >
          <Ionicons name="close" size={26} color={PlatinumTheme.colors.textPrimary} />
        </Pressable>
        <View style={styles.headerTextWrap}>
          <Text style={[styles.headerTitle, rtl && styles.textRight]}>
            {strings.tmbTitle}
          </Text>
          <Text style={[styles.headerSubtitle, rtl && styles.textRight]}>
            {strings.tmbOfflineBadge}
          </Text>
        </View>
      </View>

      <View style={[styles.modeBar, rtl && styles.rowReverse]}>
        {modeTabs.map((tab) => {
          const active = mode === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.modeTab, active && styles.modeTabActive]}
              onPress={() => {
                setMode(tab.key);
                if (tab.key === 'landmark') setShowDirectory(true);
              }}
            >
              <Ionicons
                name={tab.icon}
                size={20}
                color={active ? '#0B1410' : '#CFC8BA'}
              />
              <Text style={[styles.modeTabText, active && styles.modeTabTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {showDirectory ? (
        <View style={styles.directoryWrap}>
          <Pressable
            accessibilityRole="button"
            style={styles.backToCompassBtn}
            onPress={() => setShowDirectory(false)}
          >
            <Ionicons name="compass" size={20} color={PlatinumTheme.colors.bg} />
            <Text style={styles.backToCompassText}>{strings.tmbBackToCompass}</Text>
          </Pressable>
          <HaramLandmarkDirectory
            language={language}
            currentCoord={location.hasGpsLock ? location.coord : null}
            hasGpsLock={location.hasGpsLock}
            selectedLandmarkId={selectedLandmarkId}
            onNavigateLandmark={handleSelectLandmark}
            onSavePinLandmark={handleSavePinLandmark}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {/* Honest straight-line indoor disclaimer */}
          <View style={[styles.disclaimerBanner, rtl && styles.rowReverse]}>
            <Ionicons name="information-circle" size={22} color={ld('#FCD34D', '#785D02')} />
            <Text style={[styles.disclaimerText, rtl && styles.textRight]}>
              {strings.tmbStraightLineDisclaimer}
            </Text>
          </View>

          {/* Saved pins quick selector when in Saved mode */}
          {mode === 'anchor' && anchors.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.anchorScroll}
            >
              {anchors.map((a) => {
                const active = a.id === (selectedAnchorId ?? anchors[0]?.id);
                return (
                  <Pressable
                    key={a.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.anchorPill, active && styles.anchorPillActive]}
                    onPress={() => {
                      setSelectedAnchorId(a.id);
                      store.setActiveWayfinderPin?.(a.id);
                    }}
                  >
                    <Text
                      style={[
                        styles.anchorPillText,
                        active && styles.anchorPillTextActive,
                      ]}
                    >
                      {a.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {/* Landmark browse button when in Gates/Landmarks mode */}
          {mode === 'landmark' && (
            <Pressable
              accessibilityRole="button"
              style={styles.browseGatesBtn}
              onPress={() => setShowDirectory(true)}
            >
              <Ionicons name="search" size={20} color={PlatinumTheme.colors.gold} />
              <Text style={styles.browseGatesText}>{strings.tmbBrowseAllGates}</Text>
            </Pressable>
          )}

          {/* Main Compass Card */}
          <View style={styles.compassCard}>
            {destination.missingReason === 'hotel_not_set' ? (
              <View style={styles.emptyState}>
                <Ionicons name="bed-outline" size={44} color={PlatinumTheme.colors.gold} />
                <Text style={styles.emptyTitle}>{strings.tmbHotelNotSetTitle}</Text>
                <Text style={styles.emptyBody}>{strings.tmbHotelNotSetBody}</Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.ctaBtn}
                  onPress={() => router.push('/(modals)/wayfinder')}
                >
                  <Text style={styles.ctaBtnText}>{strings.tmbSetHotelAction}</Text>
                </Pressable>
              </View>
            ) : destination.missingReason === 'no_group_signal' ? (
              <View style={styles.emptyState}>
                <Ionicons name="people-outline" size={44} color={PlatinumTheme.colors.textMuted} />
                <Text style={styles.emptyTitle}>{strings.tmbNoGroupTitle}</Text>
                <Text style={styles.emptyBody}>{strings.tmbNoGroupBody}</Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.ctaBtn}
                  onPress={() => setMode('landmark')}
                >
                  <Text style={styles.ctaBtnText}>{strings.tmbUseNearestGateAction}</Text>
                </Pressable>
              </View>
            ) : destination.missingReason === 'no_anchor_selected' ? (
              <View style={styles.emptyState}>
                <Ionicons name="bookmark-outline" size={44} color={PlatinumTheme.colors.textMuted} />
                <Text style={styles.emptyTitle}>{strings.tmbNoSavedPinsTitle}</Text>
                <Text style={styles.emptyBody}>{strings.tmbNoSavedPinsBody}</Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.ctaBtn}
                  onPress={() => {
                    setMode('landmark');
                    setShowDirectory(true);
                  }}
                >
                  <Text style={styles.ctaBtnText}>{strings.tmbBrowseAllGates}</Text>
                </Pressable>
              </View>
            ) : !location.hasGpsLock ? (
              <View style={styles.emptyState}>
                <Ionicons name="locate-outline" size={48} color={ld('#FCD34D', '#785D02')} />
                <Text style={styles.emptyTitle}>{strings.tmbWaitingForGps}</Text>
                <Text style={styles.emptyBody}>
                  {strings.tmbTargetLabel}: {destination.label}
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.targetHeader}>
                  <Text style={styles.targetEyebrow}>
                    {destination.fallbackUsed
                      ? strings.walkToLastSeen
                      : strings.tmbHeadingToward}
                  </Text>
                  <Text style={styles.targetName}>{destination.label}</Text>
                  {destination.sublabel ? (
                    <Text style={styles.targetSublabel}>{destination.sublabel}</Text>
                  ) : null}
                  {destination.approx && (
                    <View style={styles.approxPill}>
                      <Text style={styles.approxPillText}>
                        {strings.tmbApproximateWarning}
                      </Text>
                    </View>
                  )}
                  {destination.crowded && (
                    <View style={styles.crowdedPill}>
                      <Text style={styles.crowdedPillText}>
                        {strings.tmbCrowdedWarning}
                      </Text>
                    </View>
                  )}
                </View>

                {/* High-contrast Rotating Arrow */}
                <View
                  style={[
                    styles.dialRing,
                    guidance.isFacingTarget && styles.dialRingAligned,
                  ]}
                  accessibilityLabel={
                    guidance.isFacingTarget
                      ? strings.tmbFacingTarget
                      : `${strings.tmbArrowDirection} ${guidance.arrowDegrees ?? 0}°`
                  }
                >
                  <View
                    style={{
                      transform: [{ rotate: `${guidance.arrowDegrees ?? 0}deg` }],
                    }}
                  >
                    <Ionicons
                      name="arrow-up"
                      size={112}
                      color={guidance.isFacingTarget ? '#5FB58A' : '#D9C3A0'}
                    />
                  </View>
                </View>

                <Text
                  style={[
                    styles.alignmentStatus,
                    guidance.isFacingTarget && styles.alignmentStatusGood,
                  ]}
                >
                  {guidance.isFacingTarget
                    ? strings.tmbFacingTarget
                    : strings.tmbTurnToAlign}
                </Text>

                {/* Big Elderly-Friendly Metrics */}
                <View style={[styles.metricsRow, rtl && styles.rowReverse]}>
                  <View style={styles.metricBox}>
                    <Text style={styles.metricValue}>
                      {guidance.distanceMeters != null
                        ? formatDistance(guidance.distanceMeters)
                        : '--'}
                    </Text>
                    <Text style={styles.metricLabel}>{strings.tmbStraightDistance}</Text>
                  </View>
                  <View style={styles.metricDivider} />
                  <View style={styles.metricBox}>
                    <Text style={styles.metricValue}>
                      {guidance.walkingMinutes != null
                        ? `~${guidance.walkingMinutes} min`
                        : '--'}
                    </Text>
                    <Text style={styles.metricLabel}>{strings.tmbWalkingTime}</Text>
                  </View>
                </View>

                {/* Sensor Honesty Bar */}
                <View style={styles.sensorBar}>
                  <Text style={styles.sensorText}>
                    {location.accuracyMeters != null
                      ? `${strings.tmbGpsAccuracy}: ±${location.accuracyMeters} m`
                      : strings.tmbGpsLocked}
                    {'  •  '}
                    {strings.tmbNearestGateNow}: #{location.nearestGate.gateNumber ?? ''}{' '}
                    {location.nearestGate.nameEn} ({location.nearestGateMeters} m)
                  </Text>
                </View>
              </>
            )}
          </View>

          {/* Haptic Alignment Toggle */}
          <View style={[styles.settingRow, rtl && styles.rowReverse]}>
            <View style={styles.settingTextWrap}>
              <Text style={[styles.settingTitle, rtl && styles.textRight]}>
                {strings.tmbHapticTickLabel}
              </Text>
              <Text style={[styles.settingSub, rtl && styles.textRight]}>
                {strings.tmbHapticTickDesc}
              </Text>
            </View>
            <Switch
              value={hapticsEnabled}
              onValueChange={setHapticsEnabled}
              accessibilityLabel={strings.tmbHapticTickLabel}
            />
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: PlatinumTheme.colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: PlatinumTheme.colors.surfaceElevated,
    gap: 12,
  },
  closeBtn: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
  },
  headerTitle: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 22,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: PlatinumTheme.colors.emerald,
    fontSize: 13,
    fontWeight: '600',
  },
  modeBar: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
  },
  modeTab: {
    flex: 1,
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: '#243041',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 4,
  },
  modeTabActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  modeTabText: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  modeTabTextActive: {
    color: PlatinumTheme.colors.bg,
  },
  directoryWrap: {
    flex: 1,
    padding: 16,
  },
  backToCompassBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 12,
    minHeight: 48,
    marginBottom: 12,
    paddingHorizontal: 16,
  },
  backToCompassText: {
    color: PlatinumTheme.colors.bg,
    fontSize: 16,
    fontWeight: '700',
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 36,
  },
  disclaimerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: ld('#241E11', '#F4F0E7'),
    borderColor: '#6B5218',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  disclaimerText: {
    flex: 1,
    color: ld('#FDE68A', '#6E5902'),
    fontSize: 14,
    lineHeight: 20,
  },
  anchorScroll: {
    gap: 8,
  },
  anchorPill: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    justifyContent: 'center',
  },
  anchorPillActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  anchorPillText: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
  },
  anchorPillTextActive: {
    color: PlatinumTheme.colors.bg,
    fontWeight: '700',
  },
  browseGatesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.gold,
    paddingHorizontal: 16,
  },
  browseGatesText: {
    color: PlatinumTheme.colors.gold,
    fontSize: 16,
    fontWeight: '700',
  },
  compassCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 20,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    padding: 20,
    alignItems: 'center',
    gap: 16,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 20,
    gap: 12,
  },
  emptyTitle: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyBody: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'center',
  },
  ctaBtn: {
    minHeight: 52,
    minWidth: 200,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    marginTop: 6,
  },
  ctaBtnText: {
    color: PlatinumTheme.colors.bg,
    fontSize: 16,
    fontWeight: '700',
  },
  targetHeader: {
    alignItems: 'center',
    gap: 4,
  },
  targetEyebrow: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 14,
    fontWeight: '700',
  },
  targetName: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
  },
  targetSublabel: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 16,
    textAlign: 'center',
  },
  approxPill: {
    backgroundColor: ld('#3B2F14', '#F6F1E4'),
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 4,
  },
  approxPillText: {
    color: ld('#FCD34D', '#785D02'),
    fontSize: 13,
    fontWeight: '700',
  },
  crowdedPill: {
    backgroundColor: ld('#3F1D24', '#F4E7E9'),
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 4,
  },
  crowdedPillText: {
    color: ld('#FDA4AF', '#820313'),
    fontSize: 13,
    fontWeight: '700',
  },
  dialRing: {
    width: 210,
    height: 210,
    borderRadius: 105,
    borderWidth: 6,
    borderColor: PlatinumTheme.colors.gold,
    backgroundColor: PlatinumTheme.colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialRingAligned: {
    borderColor: PlatinumTheme.colors.emerald,
  },
  alignmentStatus: {
    color: PlatinumTheme.colors.gold,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  alignmentStatusGood: {
    color: PlatinumTheme.colors.emerald,
  },
  metricsRow: {
    flexDirection: 'row',
    width: '100%',
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  metricBox: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  metricDivider: {
    width: 1,
    height: 44,
    backgroundColor: PlatinumTheme.colors.border,
  },
  metricValue: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 28,
    fontWeight: '700',
  },
  metricLabel: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  sensorBar: {
    width: '100%',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: PlatinumTheme.colors.surfaceElevated,
  },
  sensorText: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#243041',
    padding: 16,
    gap: 12,
  },
  settingTextWrap: {
    flex: 1,
    gap: 2,
  },
  settingTitle: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  settingSub: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 13,
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  textRight: {
    textAlign: 'right',
  },
});
