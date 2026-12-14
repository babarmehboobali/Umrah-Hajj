import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { HARAM_LANDMARKS, KAABA_COORD } from '@/data/haramGates';
import { buildOfflineStyle, ensureCityPmtiles, mapCenter, type MapCity } from '@/engines/OfflineMapBootstrap';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { floorLabel } from '@/features/status/floorLabel';
import type { HaramFloor, PinnedAnchor } from '@/types';

interface Props {
  floor: HaramFloor;
  onFloorChange: (floor: HaramFloor) => void;
  anchors: PinnedAnchor[];
  onQuickPinGate: (gateId: number, label: string, floor: HaramFloor, lat: number, lng: number) => void;
}

const FLOORS: HaramFloor[] = ['G', '1F', '2F', 'ROOF'];
type MapLibreModule = { Map?: React.ComponentType<Record<string, unknown>>; Camera?: React.ComponentType<Record<string, unknown>> };
let MapLibreGL: MapLibreModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  MapLibreGL = require('@maplibre/maplibre-react-native') as MapLibreModule;
} catch {
  MapLibreGL = null;
}

export const HaramVectorMap: React.FC<Props> = ({ floor, onFloorChange, anchors, onQuickPinGate }) => {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const textAlign = rtl ? 'right' : 'left';
  const rowDirection = rtl ? 'row-reverse' : 'row';

  const [city, setCity] = useState<MapCity>('Makkah');
  const [style, setStyle] = useState<Record<string, unknown> | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setStyle(null);
    void ensureCityPmtiles(city).then((uri) => {
      if (alive) setStyle(uri ? buildOfflineStyle(uri) : null);
    });
    return () => {
      alive = false;
    };
  }, [city, loadAttempt]);

  const makkahGates = HARAM_LANDMARKS.filter(
    (l) => l.city === city && (l.kind === 'gate' || l.kind === 'zamzam' || l.kind === 'ramp')
  );
  const canRenderMapLibre = Boolean(MapLibreGL?.Map && MapLibreGL?.Camera && style && !mapFailed);
  const center = city === 'Makkah' ? [KAABA_COORD.lng, KAABA_COORD.lat] : mapCenter('Madinah');

  const getCityLabel = (c: MapCity): string =>
    c === 'Makkah' ? strings.haramMapCityMakkah : strings.haramMapCityMadinah;

  const getFloorLabel = (f: HaramFloor): string => floorLabel(f, strings);

  const mosqueHeader =
    city === 'Makkah' ? strings.haramMapTitleMakkah : strings.haramMapTitleMadinah;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text allowFontScaling style={[styles.title, { textAlign }]}>
            {mosqueHeader}
          </Text>
          <Text allowFontScaling style={[styles.sub, { textAlign }]}>
            {canRenderMapLibre ? strings.haramMapSubOffline : strings.haramMapSubSchematic}
          </Text>
        </View>
        <View style={[styles.floorRow, { flexDirection: rowDirection }]}>
          {(['Makkah', 'Madinah'] as MapCity[]).map((c) => {
            const label = getCityLabel(c);
            return (
              <TouchableOpacity
                key={c}
                onPress={() => {
                  setMapFailed(false);
                  if (c === city) setLoadAttempt((attempt) => attempt + 1);
                  else setCity(c);
                }}
                style={[styles.floorChip, city === c && styles.floorChipActive]}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: city === c }}
              >
                <Text allowFontScaling style={[styles.floorTxt, city === c && styles.floorTxtActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={[styles.floorRow, { flexDirection: rowDirection }]}>
          {FLOORS.map((f) => {
            const label = getFloorLabel(f);
            return (
              <TouchableOpacity
                key={f}
                onPress={() => onFloorChange(f)}
                style={[styles.floorChip, floor === f && styles.floorChipActive]}
                accessibilityRole="button"
                accessibilityLabel={strings.haramMapFloorA11y.replace('{floor}', label)}
                accessibilityState={{ selected: floor === f }}
              >
                <Text allowFontScaling style={[styles.floorTxt, floor === f && styles.floorTxtActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {canRenderMapLibre && MapLibreGL?.Map && MapLibreGL?.Camera ? (
        <View style={styles.mapFrame}>
          <MapLibreGL.Map
            key={city}
            style={StyleSheet.absoluteFill}
            mapStyle={style}
            logo={false}
            attribution
            onDidFailLoadingMap={() => setMapFailed(true)}
          >
            <MapLibreGL.Camera initialViewState={{ center, zoom: 15 }} maxZoom={18} minZoom={11} />
          </MapLibreGL.Map>
          <View style={[styles.floorBadge, rtl ? styles.floorBadgeLeft : styles.floorBadgeRight]}>
            <Text allowFontScaling style={styles.floorBadgeTxt}>
              {strings.haramMapLevelBadge.replace('{floor}', getFloorLabel(floor))}
            </Text>
          </View>
        </View>
      ) : (
        <View style={styles.blueprint}>
          <View style={styles.kaabaBox}>
            <Text allowFontScaling style={styles.kaabaText}>{city === 'Makkah' ? strings.haramMapKaaba : mosqueHeader}</Text>
            <Text allowFontScaling style={styles.kaabaFloor}>
              {strings.haramMapKaabaLevel.replace('{floor}', getFloorLabel(floor))}
            </Text>
          </View>
          <Text allowFontScaling style={styles.blueprintNote}>
            {strings.haramMapBlueprintNote}
          </Text>
        </View>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.gateStrip}>
        {makkahGates.map((g) => {
          const isPinned = anchors.some((a) => a.gateId === g.gateNumber);
          const localizedGateFloor = getFloorLabel(g.floor);
          const pinStatusLabel = isPinned ? strings.haramMapPinned : strings.haramMapTapToPin;
          return (
            <TouchableOpacity
              key={g.id}
              style={[styles.gateCard, isPinned && styles.gateCardPinned]}
              onPress={() => onQuickPinGate(g.gateNumber ?? g.id, g.nameEn, floor, g.coord.lat, g.coord.lng)}
              accessibilityRole="button"
              accessibilityLabel={`${g.nameEn}, ${localizedGateFloor}, ${pinStatusLabel}`}
            >
              <View style={[styles.gateTop, { flexDirection: rowDirection }]}>
                <Ionicons
                  name={g.kind === 'zamzam' ? 'water' : g.kind === 'ramp' ? 'accessibility' : 'location'}
                  size={16}
                  color={isPinned ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.gold}
                />
                <Text allowFontScaling style={styles.gateFloor}>{localizedGateFloor}</Text>
              </View>
              <Text allowFontScaling style={[styles.gateName, { textAlign }]} numberOfLines={2}>
                {g.nameEn}
              </Text>
              <Text allowFontScaling style={[styles.gateAr, { textAlign }]} numberOfLines={1}>
                {g.nameAr}
              </Text>
              <Text allowFontScaling style={[styles.pinAction, { textAlign }]}>
                {pinStatusLabel}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: PlatinumTheme.radius.lg, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border, padding: 14 },
  header: { gap: 10 },
  title: { color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '700', lineHeight: 21 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, marginTop: 2, lineHeight: 16 },
  floorRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  floorChip: { minHeight: 48, minWidth: 48, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: PlatinumTheme.colors.bg, borderWidth: 1, borderColor: PlatinumTheme.colors.border, justifyContent: 'center', alignItems: 'center' },
  floorChipActive: { backgroundColor: PlatinumTheme.colors.gold, borderColor: PlatinumTheme.colors.gold },
  floorTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, fontWeight: '700', lineHeight: 18 },
  floorTxtActive: { color: PlatinumTheme.colors.inkOnGold },
  mapFrame: { marginTop: 12, height: 220, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: PlatinumTheme.colors.goldDim },
  // QA 2026-12-01: palette glass surface under the gold label (was a fixed dark fill: Daylight's dark-green gold on it was unreadable).
  floorBadge: { position: 'absolute', top: 10, backgroundColor: X.surfaceGlass, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: PlatinumTheme.colors.gold },
  floorBadgeRight: { right: 10 },
  floorBadgeLeft: { left: 10 },
  floorBadgeTxt: { color: PlatinumTheme.colors.gold, fontSize: 11, fontWeight: '700', lineHeight: 16 },
  blueprint: { marginTop: 12, backgroundColor: '#071820', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(217,195,160,0.35)', padding: 16, alignItems: 'center', gap: 8 },
  kaabaBox: { minWidth: 78, minHeight: 78, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: '#111111', borderWidth: 2, borderColor: PlatinumTheme.colors.gold, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  kaabaText: { color: PlatinumTheme.colors.gold, fontWeight: '700', fontSize: 12, letterSpacing: 1, lineHeight: 17 },
  kaabaFloor: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, marginTop: 2, lineHeight: 15 },
  blueprintNote: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, textAlign: 'center', lineHeight: 16 },
  gateStrip: { gap: 10, paddingTop: 12 },
  gateCard: { width: 158, minHeight: 48, backgroundColor: PlatinumTheme.colors.surfaceElevated, borderRadius: 16, padding: 10, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border, gap: 4 },
  gateCardPinned: { borderColor: PlatinumTheme.colors.emerald },
  gateTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  gateFloor: { color: PlatinumTheme.colors.cyan, fontSize: 11, fontWeight: '700', lineHeight: 16 },
  gateName: { color: PlatinumTheme.colors.textPrimary, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  gateAr: { color: PlatinumTheme.colors.gold, fontSize: 12, fontWeight: '600', lineHeight: 17 },
  pinAction: { color: PlatinumTheme.colors.emerald, fontSize: 11, fontWeight: '700', marginTop: 4, lineHeight: 15 },
});
