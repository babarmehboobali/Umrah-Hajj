import { ld } from '@/theme/lightAware';
import React, { useState } from 'react';
import { MAX_SAVED_PLACES } from '@/billing/entitlements';
import { View, Text, ScrollView, TouchableOpacity, TextInput, Image, StyleSheet, Alert, Linking, PixelRatio } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from '@/utils/haptics';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { tabBarOccupiedHeight, tabBarScrollPadding } from '@/theme/tabBarLayout';
import { StatusBanner } from '@/components/StatusBanner';
import { HaramVectorMap } from '@/components/HaramVectorMap';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { useCompassHeading } from '@/hooks/useCompassHeading';
import { bearingDegrees, estimateWalkingMinutes, haversineMeters } from '@/engines/HaramGeoEngine';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { t, isRtlLanguage } from '@/i18n/translations';
import { floorLabel } from '@/features/status/floorLabel';
import type { HaramFloor, PinnedAnchor } from '@/types';

export default function WayfinderZiyarahScreen() {
  const { appMode, currentFloor, setCurrentFloor, localPressureHpa, profile, language } = useAppStore();
  const { anchors, activeWayfinderPinId, setActiveWayfinderPin, removeAnchor } = useMeshStore();
  const [customLabel, setCustomLabel] = useState('');
  const liveLoc = useLiveLocation();
  const headingDeg = useCompassHeading();
  const s = t(language);
  const tabInsets = useSafeAreaInsets();
  const fontScale = PixelRatio.getFontScale();
  const tabBarHeight = tabBarOccupiedHeight(tabInsets.bottom, fontScale);
  const listBottomPad = tabBarScrollPadding(tabInsets.bottom, fontScale);
  const rtl = isRtlLanguage(language);
  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  const presetPins: Array<{ kind: PinnedAnchor['kind']; label: string }> = [
    { kind: 'hotel', label: s.ziyarahPresetHotel },
    { kind: 'shoe_rack', label: s.ziyarahPresetShoeRack },
    { kind: 'parked_car', label: s.ziyarahPresetParkedCar },
    { kind: 'mina_tent', label: s.ziyarahPresetMinaTent },
    { kind: 'airport_gate', label: s.ziyarahPresetAirportGate },
  ];

  const activePin = anchors.find((a) => a.id === activeWayfinderPinId) ?? anchors[0];
  const activeBearing = activePin ? bearingDegrees(liveLoc.coord, activePin.coord) : 0;
  const activeRelDeg = (activeBearing - headingDeg + 360) % 360;
  const activeDistM = activePin ? Math.round(haversineMeters(liveLoc.coord, activePin.coord)) : 0;
  const activeWalkMin = estimateWalkingMinutes(activeDistM);

  const savePin = async (kind: PinnedAnchor['kind'], label: string, withPhoto: boolean) => {
    if (anchors.length >= MAX_SAVED_PLACES) {
      Alert.alert(
        s.ziyarahSavedFullTitle,
        s.ziyarahSavedFullMsg.replace('{max}', String(MAX_SAVED_PLACES))
      );
      return;
    }
    let photoUri: string | undefined;
    if (withPhoto) {
      try {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (perm.granted) {
          const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.4 });
          if (!shot.canceled && shot.assets?.[0]) photoUri = shot.assets[0].uri;
        } else {
          Alert.alert(
            s.ziyarahCameraOffTitle,
            perm.canAskAgain ? s.ziyarahCameraOffAskAgainMsg : s.ziyarahCameraOffSettingsMsg,
            perm.canAskAgain
              ? [{ text: s.okBtn }]
              : [
                  { text: s.ziyarahNotNowBtn, style: 'cancel' },
                  { text: s.ziyarahOpenSettingsBtn, onPress: () => void Linking.openSettings() },
                ]
          );
        }
      } catch {
        Alert.alert(s.ziyarahCameraErrorTitle, s.ziyarahCameraErrorMsg);
      }
    }
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await p2pMeshController.broadcastAnchor({
      id: `pin-${Date.now()}`,
      kind,
      label: label.trim() || s.ziyarahSavedPinDefaultLabel.replace('{floor}', floorLabel(currentFloor, s)),
      gateId: liveLoc.nearestGate.gateNumber,
      floor: currentFloor,
      pressureOffsetHpa: localPressureHpa,
      coord: liveLoc.coord,
      photoUri,
      pinnedBy: profile.displayName,
      timestampMs: Date.now(),
    });
    setCustomLabel('');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardSafeView bottomInsetApplied={false} bottomChromeHeight={tabBarHeight}>
      <StatusBanner />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: listBottomPad }]}>
        <Text style={[styles.heading, textAlignStyle]} allowFontScaling>
          {s.ziyarahHeading
            .replace('{count}', String(anchors.length))
            .replace('{max}', String(MAX_SAVED_PLACES))}
        </Text>
        <Text style={[styles.sub, textAlignStyle]} allowFontScaling>
          {appMode === 'pilgrimage' ? s.ziyarahSubPilgrimage : s.ziyarahSubTravel}
        </Text>

        {appMode === 'pilgrimage' && (
          <HaramVectorMap
            floor={currentFloor}
            onFloorChange={setCurrentFloor}
            anchors={anchors}
            onQuickPinGate={(gateId, label, floor: HaramFloor, lat, lng) => {
              void p2pMeshController.broadcastAnchor({
                id: `gate-${gateId}-${Date.now()}`,
                kind: 'gate',
                label,
                gateId,
                floor,
                coord: { lat, lng },
                pinnedBy: profile.displayName,
                timestampMs: Date.now(),
              });
            }}
          />
        )}

        {activePin && (
          <View style={[styles.compassHero, rtl && styles.rowReverse]}>
            <View style={[styles.arrowDisc, { transform: [{ rotate: `${activeRelDeg}deg` }] }]}>
              <Ionicons name="navigate" size={34} color={PlatinumTheme.colors.gold} />
            </View>
            <View style={styles.flexCol}>
              <Text style={[styles.heroTag, textAlignStyle]} allowFontScaling>
                {s.ziyarahWalkingTo}
              </Text>
              <Text style={[styles.heroTitle, textAlignStyle]} allowFontScaling>
                {activePin.label}
              </Text>
              <Text style={[styles.heroMeta, textAlignStyle]} allowFontScaling>
                {s.ziyarahHeroMeta
                  .replace('{dist}', String(activeDistM))
                  .replace('{min}', String(activeWalkMin))
                  .replace('{floor}', floorLabel(String(activePin.floor), s))
                  .replace('{deg}', String(Math.round(activeRelDeg)))}
              </Text>
            </View>
            {activePin.photoUri && (
              <Image
                source={{ uri: activePin.photoUri }}
                style={styles.heroThumb}
                accessibilityLabel={activePin.label}
              />
            )}
          </View>
        )}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.presetRow, rtl && styles.rowReverse]}
        >
          {presetPins.map((p) => (
            <TouchableOpacity
              key={p.kind}
              style={[styles.presetChip, rtl && styles.rowReverse]}
              onPress={() => void savePin(p.kind, p.label, false)}
              accessibilityRole="button"
              accessibilityLabel={`+ ${p.label}`}
            >
              <Ionicons name="pin" size={13} color={PlatinumTheme.colors.gold} />
              <Text style={styles.presetTxt} allowFontScaling>
                + {p.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.addCol}>
          <Text style={[styles.fieldLabel, textAlignStyle]} allowFontScaling>
            {s.placeNameLabel}
          </Text>
          <TextInput
            style={[styles.input, textAlignStyle]}
            placeholder={s.placeNamePlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
            value={customLabel}
            onChangeText={setCustomLabel}
            accessibilityLabel={s.placeNameLabel}
            allowFontScaling
          />
          <TouchableOpacity
            style={[styles.camBtn, rtl && styles.rowReverse]}
            onPress={() => void savePin('custom', customLabel || s.ziyarahPhotoAnchorDefault, true)}
            accessibilityRole="button"
            accessibilityLabel={s.addPhotoLabel}
          >
            <Ionicons name="camera" size={18} color={PlatinumTheme.colors.inkOnGold} />
            <Text style={styles.camTxt} allowFontScaling>{s.addPhotoLabel}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.addBtn}
            onPress={() => void savePin('custom', customLabel || s.ziyarahMeetingPointDefault, false)}
            accessibilityRole="button"
            accessibilityLabel={liveLoc.nearestGateMeters <= 30 ? s.saveSelectedGate : s.saveCurrentLocation}
          >
            <Text style={styles.addTxt} allowFontScaling>
              {liveLoc.nearestGateMeters <= 30 ? s.saveSelectedGate : s.saveCurrentLocation}
            </Text>
          </TouchableOpacity>
        </View>

        {anchors.map((pin) => {
          const distM = Math.round(haversineMeters(liveLoc.coord, pin.coord));
          const walkMin = estimateWalkingMinutes(distM);
          const floorDelta = pin.pressureOffsetHpa ? Math.round(-(pin.pressureOffsetHpa - localPressureHpa) / 0.52) : 0;
          const floorBadge =
            floorDelta === 0
              ? s.ziyarahFloorLabel.replace('{floor}', floorLabel(String(pin.floor), s))
              : floorDelta > 0
                ? `↑${floorDelta}F`
                : `↓${Math.abs(floorDelta)}F`;
          const isSelected = activePin?.id === pin.id;

          return (
            <TouchableOpacity
              key={pin.id}
              style={[styles.pinRow, rtl && styles.rowReverse, isSelected && styles.pinSelected]}
              onPress={() => setActiveWayfinderPin(pin.id)}
              accessibilityRole="button"
              accessibilityLabel={pin.label}
            >
              {pin.photoUri ? (
                <Image source={{ uri: pin.photoUri }} style={styles.pinThumb} accessibilityLabel={pin.label} />
              ) : (
                <View style={styles.pinIcon}>
                  <Ionicons name="location" size={20} color={PlatinumTheme.colors.gold} />
                </View>
              )}
              <View style={styles.flexCol}>
                <Text style={[styles.pinTitle, textAlignStyle]} allowFontScaling>
                  {pin.label}
                </Text>
                <Text style={[styles.pinMeta, textAlignStyle]} allowFontScaling>
                  {s.ziyarahPinMeta
                    .replace('{dist}', String(distM))
                    .replace('{min}', String(walkMin))
                    .replace('{floorBadge}', floorBadge)
                    .replace('{user}', pin.pinnedBy)}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() =>
                  Alert.alert(
                    s.ziyarahRemovePinTitle,
                    s.ziyarahRemovePinMsg.replace('{label}', pin.label),
                    [
                      { text: s.cancel, style: 'cancel' },
                      { text: s.deleteBtn, style: 'destructive', onPress: () => removeAnchor(pin.id) },
                    ]
                  )
                }
                accessibilityRole="button"
                accessibilityLabel={s.ziyarahRemovePinA11y.replace('{label}', pin.label)}
              >
                <Ionicons name="trash-outline" size={18} color={PlatinumTheme.colors.textMuted} />
              </TouchableOpacity>
            </TouchableOpacity>
          );
        })}


      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 16, gap: 11, paddingBottom: 32 },
  rowReverse: { flexDirection: 'row-reverse' },
  flexCol: { flex: 1, flexShrink: 1 },
  heading: { color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700', lineHeight: 24 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, lineHeight: 16 },
  compassHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: ld('#0A2422', '#E4F6F5'),
    borderRadius: 16,
    padding: 14,
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.emerald,
  },
  arrowDisc: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: PlatinumTheme.colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: PlatinumTheme.colors.gold,
  },
  heroTag: { color: PlatinumTheme.colors.emerald, fontSize: 11, fontWeight: '700' },
  heroTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '700', marginTop: 2, lineHeight: 20 },
  heroMeta: { color: PlatinumTheme.colors.cyan, fontSize: 12, fontWeight: '700', marginTop: 2, lineHeight: 17 },
  heroThumb: { width: 54, height: 54, borderRadius: 10, borderWidth: 1, borderColor: PlatinumTheme.colors.gold },
  presetRow: { gap: 8, alignItems: 'center' },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: PlatinumTheme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
  },
  presetTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 11, fontWeight: '700' },
  addCol: { gap: 8 },
  fieldLabel: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, fontWeight: '600' },
  input: {
    minHeight: 56,
    backgroundColor: PlatinumTheme.colors.surface,
    color: PlatinumTheme.colors.textStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#8FB8B0',
    fontSize: 16,
  },
  camBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    backgroundColor: PlatinumTheme.colors.cyan,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  camTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 15 },
  addBtn: {
    minHeight: 56,
    width: '100%',
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  addTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 16, textAlign: 'center' },
  pinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 11,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  pinSelected: { borderColor: PlatinumTheme.colors.gold },
  pinIcon: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinThumb: { width: 42, height: 42, borderRadius: 10 },
  pinTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 13, fontWeight: '700', lineHeight: 18 },
  pinMeta: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, marginTop: 2, lineHeight: 16 },
  deleteBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
