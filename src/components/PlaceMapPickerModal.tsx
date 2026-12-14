import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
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
import { PlatinumTheme } from '@/theme/platinumTheme';
import { HARAM_LANDMARKS, KAABA_COORD } from '@/data/haramGates';
import {
  buildOfflineStyle,
  ensureCityPmtiles,
  mapCenter,
  type MapCity,
} from '@/engines/OfflineMapBootstrap';
import {
  formatCoordLabel,
  parseManualLatLng,
  validateCoordPair,
} from '@/engines/ProfileLocation';
import { haversineMeters } from '@/engines/HaramGeoEngine';
import { formatDistanceMeters as formatDistance } from '@/engines/HeatSafetyEngine';
import { isRtlLanguage, t } from '@/i18n/translations';
import type { GeoCoord, SupportedLanguage } from '@/types';

export interface PlaceMapPickerModalProps {
  visible: boolean;
  initialCoord?: GeoCoord | null;
  onSelectCoord: (coord: GeoCoord, label?: string) => void;
  onClose: () => void;
  language: SupportedLanguage;
}

type MapLibreModule = {
  Map?: React.ComponentType<Record<string, unknown>>;
  Camera?: React.ComponentType<Record<string, unknown>>;
  Marker?: React.ComponentType<Record<string, unknown>>;
};

let MapLibreGL: MapLibreModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  MapLibreGL = require('@maplibre/maplibre-react-native') as MapLibreModule;
} catch {
  MapLibreGL = null;
}

const NUDGE_STEP_DEG = 0.0005; // ~55 meters

function inferCityFromCoord(coord?: GeoCoord | null): MapCity {
  if (!coord) return 'Makkah';
  // Madinah latitude is around ~24.46, Makkah is ~21.42
  return coord.lat > 23.0 ? 'Madinah' : 'Makkah';
}

export const PlaceMapPickerModal: React.FC<PlaceMapPickerModalProps> = ({
  visible,
  initialCoord,
  onSelectCoord,
  onClose,
  language,
}) => {
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const [city, setCity] = useState<MapCity>(() => inferCityFromCoord(initialCoord));
  const [selectedCoord, setSelectedCoord] = useState<GeoCoord>(() =>
    initialCoord ?? { lat: KAABA_COORD.lat, lng: KAABA_COORD.lng }
  );
  const [selectedLabel, setSelectedLabel] = useState<string | undefined>(undefined);
  const [latInput, setLatInput] = useState<string>(() =>
    String((initialCoord ?? KAABA_COORD).lat)
  );
  const [lngInput, setLngInput] = useState<string>(() =>
    String((initialCoord ?? KAABA_COORD).lng)
  );
  const [inputError, setInputError] = useState<string | null>(null);
  const [landmarkQuery, setLandmarkQuery] = useState<string>('');
  const [style, setStyle] = useState<Record<string, unknown> | null>(null);
  const [mapFailed, setMapFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const base = initialCoord ?? { lat: KAABA_COORD.lat, lng: KAABA_COORD.lng };
    setCity(inferCityFromCoord(base));
    setSelectedCoord(base);
    setSelectedLabel(undefined);
    setLatInput(base.lat.toFixed(6));
    setLngInput(base.lng.toFixed(6));
    setInputError(null);
    setLandmarkQuery('');
    setMapFailed(false);
  }, [visible, initialCoord]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setStyle(null);
    void ensureCityPmtiles(city).then((uri) => {
      if (alive) {
        setStyle(uri ? buildOfflineStyle(uri) : null);
      }
    });
    return () => {
      alive = false;
    };
  }, [visible, city]);

  const applyCoordinate = (coord: GeoCoord, label?: string) => {
    const validated = validateCoordPair(coord.lat, coord.lng);
    if (!validated.valid || !validated.coord) {
      setInputError(validated.error ?? strings.profileCoordInvalid);
      return;
    }
    setSelectedCoord(validated.coord);
    setSelectedLabel(label);
    setLatInput(validated.coord.lat.toFixed(6));
    setLngInput(validated.coord.lng.toFixed(6));
    setInputError(null);
  };

  const handleCitySwitch = (nextCity: MapCity) => {
    setMapFailed(false);
    setCity(nextCity);
    const [centerLng, centerLat] = mapCenter(nextCity);
    applyCoordinate(
      { lat: centerLat, lng: centerLng },
      nextCity === 'Makkah' ? strings.makkah : strings.madinah
    );
  };

  const handleNudge = (dLat: number, dLng: number) => {
    applyCoordinate(
      {
        lat: selectedCoord.lat + dLat,
        lng: selectedCoord.lng + dLng,
      },
      undefined
    );
  };

  const handleManualApply = () => {
    const parsed = parseManualLatLng(latInput, lngInput);
    if (!parsed.valid || !parsed.coord) {
      setInputError(parsed.error ?? strings.profileCoordInvalid);
      return;
    }
    applyCoordinate(parsed.coord, undefined);
  };

  const handleMapPress = (event: unknown) => {
    const evt = event as {
      nativeEvent?: { lngLat?: [number, number] };
      lngLat?: [number, number];
      geometry?: { coordinates?: [number, number] };
      features?: Array<{ geometry?: { coordinates?: [number, number] } }>;
    };
    const coords =
      evt?.nativeEvent?.lngLat ??
      evt?.lngLat ??
      evt?.geometry?.coordinates ??
      evt?.features?.[0]?.geometry?.coordinates;
    if (Array.isArray(coords) && coords.length >= 2) {
      const [lng, lat] = coords;
      if (typeof lat === 'number' && typeof lng === 'number') {
        applyCoordinate({ lat, lng }, undefined);
      }
    }
  };

  const filteredLandmarks = useMemo(() => {
    const q = landmarkQuery.trim().toLowerCase();
    return HARAM_LANDMARKS.filter((lm) => {
      if (lm.city !== city) return false;
      if (!q) return true;
      return (
        lm.nameEn.toLowerCase().includes(q) ||
        lm.nameAr.includes(q) ||
        (lm.gateNumber !== undefined && String(lm.gateNumber).includes(q))
      );
    });
  }, [city, landmarkQuery]);

  const distanceToKaabaMeters = useMemo(
    () => haversineMeters(selectedCoord, KAABA_COORD),
    [selectedCoord]
  );

  const canRenderMapLibre = Boolean(
    MapLibreGL?.Map && MapLibreGL?.Camera && style && !mapFailed
  );

  const cityDisplayName = city === 'Makkah' ? strings.makkah : strings.madinah;

  const handleConfirm = () => {
    onSelectCoord(selectedCoord, selectedLabel);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <KeyboardSafeView bottomInsetApplied>
        {/* Header */}
        <View style={[styles.header, rtl && styles.rowReverse]}>
          <View style={styles.headerTitleWrap}>
            <Text
              style={[styles.title, rtl && styles.textRtl]}
              allowFontScaling
            >
              {strings.pickOnMapTitle}
            </Text>
            <Text
              style={[styles.subtitle, rtl && styles.textRtl]}
              allowFontScaling
            >
              {formatCoordLabel(selectedCoord)} • {formatDistance(distanceToKaabaMeters)} {strings.fromKaaba}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.close}
          >
            <Ionicons
              name="close"
              size={22}
              color={PlatinumTheme.colors.textPrimary}
            />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* City Switcher */}
          <View style={[styles.cityRow, rtl && styles.rowReverse]}>
            {(['Makkah', 'Madinah'] as MapCity[]).map((c) => {
              const active = city === c;
              const cLabel = c === 'Makkah' ? strings.makkah : strings.madinah;
              return (
                <TouchableOpacity
                  key={c}
                  onPress={() => handleCitySwitch(c)}
                  style={[styles.cityChip, active && styles.cityChipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={cLabel}
                >
                  <Ionicons
                    name="compass-outline"
                    size={16}
                    color={active ? '#0F1A16' : PlatinumTheme.colors.gold}
                  />
                  <Text
                    style={[
                      styles.cityChipText,
                      active && styles.cityChipTextActive,
                    ]}
                    allowFontScaling
                  >
                    {cLabel}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Interactive Offline MapLibre Surface or Schematic Fallback */}
          {canRenderMapLibre && MapLibreGL?.Map && MapLibreGL?.Camera ? (
            <View style={styles.mapFrame}>
              <MapLibreGL.Map
                key={city}
                style={StyleSheet.absoluteFill}
                mapStyle={style}
                logo={false}
                attribution
                onPress={handleMapPress}
                onDidFailLoadingMap={() => setMapFailed(true)}
              >
                <MapLibreGL.Camera
                  initialViewState={{
                    center: [selectedCoord.lng, selectedCoord.lat],
                    zoom: 15,
                  }}
                  center={[selectedCoord.lng, selectedCoord.lat]}
                  zoom={15}
                  maxZoom={18}
                  minZoom={11}
                />
                {MapLibreGL.Marker ? (
                  <MapLibreGL.Marker
                    id="selected-place-pin"
                    lngLat={[selectedCoord.lng, selectedCoord.lat]}
                  >
                    <View style={styles.pinMarker}>
                      <Ionicons
                        name="location"
                        size={28}
                        color={PlatinumTheme.colors.gold}
                      />
                    </View>
                  </MapLibreGL.Marker>
                ) : null}
              </MapLibreGL.Map>
              <View style={styles.mapHintBadge}>
                <Text style={styles.mapHintText} allowFontScaling>
                  {strings.tapMapToDropPin}
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.fallbackCard}>
              <Ionicons
                name="map-outline"
                size={24}
                color={PlatinumTheme.colors.gold}
              />
              <Text style={styles.fallbackTitle} allowFontScaling>
                {city === 'Makkah' ? 'Masjid al-Haram' : 'Masjid an-Nabawi'} •{' '}
                {formatDistance(distanceToKaabaMeters)} {strings.fromKaaba}
              </Text>
              <Text style={styles.fallbackSub} allowFontScaling>
                {strings.mapFallbackHint}
              </Text>
            </View>
          )}

          {/* Fine Coordinate Nudge Pad & Live Kaaba Distance Preview */}
          <View style={styles.nudgeCard}>
            <View style={[styles.nudgeHeader, rtl && styles.rowReverse]}>
              <Text style={styles.sectionLabel} allowFontScaling>
                {strings.fineTunePinLabel}
              </Text>
              <View style={styles.kaabaPill}>
                <Ionicons
                  name="navigate"
                  size={13}
                  color={PlatinumTheme.colors.emerald}
                />
                <Text style={styles.kaabaPillText} allowFontScaling>
                  {strings.kaabaDistanceLabel.replace(
                    '{dist}',
                    formatDistance(distanceToKaabaMeters)
                  )}
                </Text>
              </View>
            </View>

            <View style={styles.nudgeControls}>
              <TouchableOpacity
                style={styles.nudgeBtn}
                onPress={() => handleNudge(NUDGE_STEP_DEG, 0)}
                accessibilityRole="button"
                accessibilityLabel={strings.nudgeNorthA11y}
              >
                <Ionicons
                  name="arrow-up"
                  size={18}
                  color={PlatinumTheme.colors.textPrimary}
                />
                <Text style={styles.nudgeBtnText} allowFontScaling>
                  N
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.nudgeBtn}
                onPress={() => handleNudge(-NUDGE_STEP_DEG, 0)}
                accessibilityRole="button"
                accessibilityLabel={strings.nudgeSouthA11y}
              >
                <Ionicons
                  name="arrow-down"
                  size={18}
                  color={PlatinumTheme.colors.textPrimary}
                />
                <Text style={styles.nudgeBtnText} allowFontScaling>
                  S
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.nudgeBtn}
                onPress={() => handleNudge(0, -NUDGE_STEP_DEG)}
                accessibilityRole="button"
                accessibilityLabel={strings.nudgeWestA11y}
              >
                <Ionicons
                  name="arrow-back"
                  size={18}
                  color={PlatinumTheme.colors.textPrimary}
                />
                <Text style={styles.nudgeBtnText} allowFontScaling>
                  W
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.nudgeBtn}
                onPress={() => handleNudge(0, NUDGE_STEP_DEG)}
                accessibilityRole="button"
                accessibilityLabel={strings.nudgeEastA11y}
              >
                <Ionicons
                  name="arrow-forward"
                  size={18}
                  color={PlatinumTheme.colors.textPrimary}
                />
                <Text style={styles.nudgeBtnText} allowFontScaling>
                  E
                </Text>
              </TouchableOpacity>
            </View>

            {/* Manual Lat/Lng Entry */}
            <View style={[styles.manualRow, rtl && styles.rowReverse]}>
              <TextInput
                value={latInput}
                onChangeText={setLatInput}
                placeholder={strings.profileLatitudeLabel}
                placeholderTextColor={PlatinumTheme.colors.textSecondary}
                keyboardType="numbers-and-punctuation"
                style={[styles.coordInput, rtl && styles.textRtl]}
                accessibilityLabel={strings.profileLatitudeLabel}
                allowFontScaling
              />
              <TextInput
                value={lngInput}
                onChangeText={setLngInput}
                placeholder={strings.profileLongitudeLabel}
                placeholderTextColor={PlatinumTheme.colors.textSecondary}
                keyboardType="numbers-and-punctuation"
                style={[styles.coordInput, rtl && styles.textRtl]}
                accessibilityLabel={strings.profileLongitudeLabel}
                allowFontScaling
              />
              <TouchableOpacity
                onPress={handleManualApply}
                style={styles.applyBtn}
                accessibilityRole="button"
                accessibilityLabel={strings.applySetBtn}
              >
                <Text style={styles.applyBtnText} allowFontScaling>
                  {strings.applySetBtn}
                </Text>
              </TouchableOpacity>
            </View>
            {inputError ? (
              <Text style={styles.errorText} allowFontScaling>
                {inputError}
              </Text>
            ) : null}
          </View>

          {/* Landmarks Selector */}
          <View style={styles.landmarksSection}>
            <Text
              style={[styles.sectionLabel, rtl && styles.textRtl]}
              allowFontScaling
            >
              {strings.landmarksHeader
                .replace('{city}', cityDisplayName)
                .replace('{count}', String(filteredLandmarks.length))}
            </Text>
            <TextInput
              value={landmarkQuery}
              onChangeText={setLandmarkQuery}
              placeholder={strings.searchLandmarksPlaceholder.replace(
                '{city}',
                cityDisplayName
              )}
              placeholderTextColor={PlatinumTheme.colors.textSecondary}
              style={[styles.searchInput, rtl && styles.textRtl]}
              allowFontScaling
            />

            <View style={styles.landmarkList}>
              {filteredLandmarks.map((lm) => {
                const isSelected =
                  Math.abs(lm.coord.lat - selectedCoord.lat) < 0.0001 &&
                  Math.abs(lm.coord.lng - selectedCoord.lng) < 0.0001;
                const distFromKaaba = haversineMeters(lm.coord, KAABA_COORD);
                return (
                  <TouchableOpacity
                    key={lm.id}
                    style={[
                      styles.landmarkRow,
                      isSelected && styles.landmarkRowSelected,
                      rtl && styles.rowReverse,
                    ]}
                    onPress={() => applyCoordinate(lm.coord, lm.nameEn)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <View style={styles.landmarkInfo}>
                      <Text
                        style={[styles.landmarkName, rtl && styles.textRtl]}
                        allowFontScaling
                      >
                        {lm.gateNumber ? `#${lm.gateNumber} ` : ''}
                        {lm.nameEn}
                      </Text>
                      <Text
                        style={[styles.landmarkAr, rtl && styles.textRtl]}
                        allowFontScaling
                      >
                        {lm.nameAr} • {lm.floor} •{' '}
                        {formatDistance(distFromKaaba)} {strings.fromKaaba}
                      </Text>
                    </View>
                    <Ionicons
                      name={
                        isSelected
                          ? 'checkmark-circle'
                          : 'radio-button-off-outline'
                      }
                      size={22}
                      color={
                        isSelected
                          ? PlatinumTheme.colors.emerald
                          : PlatinumTheme.colors.textSecondary
                      }
                    />
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </ScrollView>

        {/* Bottom Confirm Bar */}
        <View style={styles.footer}>
          <TouchableOpacity
            onPress={handleConfirm}
            style={styles.confirmBtn}
            accessibilityRole="button"
          >
            <Ionicons name="checkmark-circle" size={20} color={PlatinumTheme.colors.inkOnGold} />
            <Text style={styles.confirmBtnText} allowFontScaling>
              {selectedLabel
                ? strings.useSelectedPlaceBtn.replace('{label}', selectedLabel)
                : strings.usePinCoordsBtn
                    .replace('{lat}', selectedCoord.lat.toFixed(4))
                    .replace('{lng}', selectedCoord.lng.toFixed(4))}
            </Text>
          </TouchableOpacity>
        </View>
        </KeyboardSafeView>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: PlatinumTheme.colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 12 : 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.surface,
    gap: 12,
  },
  headerTitleWrap: {
    flex: 1,
  },
  title: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 24,
  },
  subtitle: {
    color: PlatinumTheme.colors.gold,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
    lineHeight: 17,
  },
  closeBtn: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  cityRow: {
    flexDirection: 'row',
    gap: 10,
  },
  cityChip: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 12,
  },
  cityChipActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  cityChipText: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  cityChipTextActive: {
    color: PlatinumTheme.colors.inkOnGold,
  },
  mapFrame: {
    height: 230,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
    backgroundColor: '#071820',
  },
  pinMarker: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapHintBadge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    backgroundColor: 'rgba(15, 26, 22, 0.86)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  mapHintText: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  fallbackCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    padding: 16,
    alignItems: 'center',
    gap: 6,
  },
  fallbackTitle: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  fallbackSub: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
  },
  nudgeCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    padding: 14,
    gap: 10,
  },
  nudgeHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  sectionLabel: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  kaabaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(95, 181, 138, 0.14)',
    borderColor: PlatinumTheme.colors.emerald,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  kaabaPillText: {
    color: PlatinumTheme.colors.emerald,
    fontSize: 12,
    fontWeight: '700',
  },
  nudgeControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  nudgeBtn: {
    flex: 1,
    minWidth: 64,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  nudgeBtnText: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  manualRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
  },
  coordInput: {
    flex: 1,
    minWidth: 105,
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 12,
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  applyBtn: {
    minWidth: 64,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    color: PlatinumTheme.colors.gold,
    fontSize: 14,
    fontWeight: '700',
  },
  errorText: {
    color: PlatinumTheme.colors.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  landmarksSection: {
    gap: 10,
  },
  searchInput: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 14,
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 14,
  },
  landmarkList: {
    gap: 8,
  },
  landmarkRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  landmarkRowSelected: {
    borderColor: PlatinumTheme.colors.emerald,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
  },
  landmarkInfo: {
    flex: 1,
    gap: 3,
  },
  landmarkName: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  landmarkAr: {
    color: PlatinumTheme.colors.gold,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  confirmBtn: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  confirmBtnText: {
    color: PlatinumTheme.colors.inkOnGold,
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  textRtl: {
    textAlign: 'right',
  },
});
