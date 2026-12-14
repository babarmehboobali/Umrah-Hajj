import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import {
  HARAM_LANDMARKS,
  type ExtendedHaramLandmark,
} from '@/data/haramGates';
import { haversineMeters, estimateWalkingMinutes } from '@/engines/HaramGeoEngine';
import { searchHaramLandmarks } from '@/engines/TakeMeBackEngine';
import { isRtlLanguage, t } from '@/i18n/translations';
import type { SupportedLanguage } from '@/types';
import type { GeoCoord } from '@/types';
import { PlatinumTheme } from '@/theme/platinumTheme';

export interface HaramLandmarkDirectoryProps {
  language: SupportedLanguage;
  currentCoord: GeoCoord | null;
  hasGpsLock: boolean;
  selectedLandmarkId?: number | null;
  onNavigateLandmark: (landmark: ExtendedHaramLandmark) => void;
  onSavePinLandmark?: (landmark: ExtendedHaramLandmark) => void;
}

type CityFilter = 'Makkah' | 'Madinah' | 'Mashair' | 'all';
type KindFilter = 'all' | 'gate' | 'ritual' | 'zamzam' | 'ramp' | 'meeting_point' | 'ziyarah';

export function HaramLandmarkDirectory({
  language,
  currentCoord,
  hasGpsLock,
  selectedLandmarkId,
  onNavigateLandmark,
  onSavePinLandmark,
}: HaramLandmarkDirectoryProps) {
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const [query, setQuery] = useState('');
  const [city, setCity] = useState<CityFilter>('Makkah');
  const [kind, setKind] = useState<KindFilter>('all');

  const results = useMemo(
    () => searchHaramLandmarks(query, { city, kind: kind as 'all' | 'gate' | 'zamzam' | 'ramp' | 'ziyarah' | 'ritual' | 'mashair' | 'meeting_point' }, HARAM_LANDMARKS),
    [query, city, kind]
  );

  const cityTabs: { key: CityFilter; label: string }[] = [
    { key: 'Makkah', label: strings.tmbCityMakkah },
    { key: 'Madinah', label: strings.tmbCityMadinah },
    { key: 'Mashair', label: strings.tmbCityMashair },
    { key: 'all', label: strings.tmbFilterAll },
  ];

  const kindTabs: { key: KindFilter; label: string }[] = [
    { key: 'all', label: strings.tmbFilterAll },
    { key: 'gate', label: strings.tmbKindGate },
    { key: 'ritual', label: strings.tmbKindRitual },
    { key: 'zamzam', label: strings.tmbKindZamzam },
    { key: 'ramp', label: strings.tmbKindRamp },
    { key: 'meeting_point', label: strings.tmbKindMeeting },
  ];

  const renderItem = ({ item }: { item: ExtendedHaramLandmark }) => {
    const isSelected = item.id === selectedLandmarkId;
    const meters =
      hasGpsLock && currentCoord
        ? Math.round(haversineMeters(currentCoord, item.coord))
        : null;
    const mins = meters != null ? estimateWalkingMinutes(meters) : null;

    return (
      <View
        style={[
          styles.card,
          isSelected && styles.cardSelected,
          rtl && styles.rowReverse,
        ]}
      >
        <View style={styles.cardBody}>
          <View style={[styles.badgeRow, rtl && styles.rowReverse]}>
            {item.gateNumber != null && (
              <View style={styles.gateBadge}>
                <Text style={styles.gateBadgeText}>#{item.gateNumber}</Text>
              </View>
            )}
            <View style={styles.floorBadge}>
              <Text style={styles.floorBadgeText}>{item.floor}</Text>
            </View>
            {item.approx && (
              <View style={styles.approxBadge}>
                <Text style={styles.approxBadgeText}>{strings.tmbApproxBadge}</Text>
              </View>
            )}
            {item.crowded && (
              <View style={styles.crowdedBadge}>
                <Text style={styles.crowdedBadgeText}>{strings.tmbCrowdedBadge}</Text>
              </View>
            )}
          </View>

          <Text style={[styles.titleEn, rtl && styles.textRight]}>
            {rtl ? item.nameAr : item.nameEn}
          </Text>
          <Text style={[styles.titleSub, rtl && styles.textRight]}>
            {rtl ? item.nameEn : item.nameAr}
          </Text>
          <Text style={[styles.desc, rtl && styles.textRight]}>
            {item.description}
          </Text>

          {meters != null && mins != null && (
            <Text style={[styles.distanceMeta, rtl && styles.textRight]}>
              {meters >= 1000
                ? `${(meters / 1000).toFixed(1)} km`
                : `${meters} m`}{' '}
              • ~{mins} min
            </Text>
          )}

          <View style={[styles.actionRow, rtl && styles.rowReverse]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${strings.tmbNavigateHere}: ${item.nameEn}`}
              style={styles.primaryBtn}
              onPress={() => onNavigateLandmark(item)}
            >
              <Ionicons name="compass-outline" size={20} color={PlatinumTheme.colors.bg} />
              <Text style={styles.primaryBtnText}>{strings.tmbNavigateHere}</Text>
            </Pressable>

            {onSavePinLandmark && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${strings.tmbSavePin}: ${item.nameEn}`}
                style={styles.secondaryBtn}
                onPress={() => onSavePinLandmark(item)}
              >
                <Ionicons name="bookmark-outline" size={20} color={PlatinumTheme.colors.textPrimary} />
                <Text style={styles.secondaryBtnText}>{strings.tmbSavePin}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.searchBox, rtl && styles.rowReverse]}>
        <Ionicons name="search" size={20} color={PlatinumTheme.colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={strings.tmbSearchPlaceholder}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          style={[styles.searchInput, rtl && styles.textRight]}
          accessibilityLabel={strings.tmbSearchPlaceholder}
          returnKeyType="search"
        />
        {query.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.tmbClearSearch}
            style={styles.clearBtn}
            onPress={() => setQuery('')}
          >
            <Ionicons name="close-circle" size={20} color={PlatinumTheme.colors.textMuted} />
          </Pressable>
        )}
      </View>

      <View style={[styles.chipRow, rtl && styles.rowReverse]}>
        {cityTabs.map((tab) => {
          const active = city === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setCity(tab.key)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.chipRow, rtl && styles.rowReverse]}>
        {kindTabs.map((tab) => {
          const active = kind === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setKind(tab.key)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={results}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>{strings.tmbNoLandmarksMatch}</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 14,
    minHeight: 52,
    marginBottom: 10,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 16,
    paddingVertical: 10,
  },
  clearBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  chip: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  chipText: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  chipTextActive: {
    color: PlatinumTheme.colors.bg,
    fontWeight: '700',
  },
  listContent: {
    paddingBottom: 32,
    gap: 12,
  },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#243041',
    padding: 16,
  },
  cardSelected: {
    borderColor: PlatinumTheme.colors.gold,
    borderWidth: 2,
  },
  cardBody: {
    flex: 1,
    gap: 6,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 2,
  },
  gateBadge: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  gateBadgeText: {
    color: PlatinumTheme.colors.bg,
    fontWeight: '700',
    fontSize: 13,
  },
  floorBadge: {
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  floorBadgeText: {
    color: PlatinumTheme.colors.textPrimary,
    fontWeight: '700',
    fontSize: 12,
  },
  approxBadge: {
    backgroundColor: '#3B2F14',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  approxBadgeText: {
    color: '#FCD34D',
    fontWeight: '700',
    fontSize: 12,
  },
  crowdedBadge: {
    backgroundColor: '#3F1D24',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  crowdedBadgeText: {
    color: '#FDA4AF',
    fontWeight: '700',
    fontSize: 12,
  },
  titleEn: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 18,
    fontWeight: '700',
  },
  titleSub: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 15,
  },
  desc: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  distanceMeta: {
    color: PlatinumTheme.colors.gold,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 2,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 12,
    minHeight: 48,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    color: PlatinumTheme.colors.bg,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 12,
    minHeight: 48,
    paddingHorizontal: 16,
  },
  secondaryBtnText: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
  },
  emptyBox: {
    padding: 24,
    alignItems: 'center',
  },
  emptyText: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 16,
    textAlign: 'center',
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  textRight: {
    textAlign: 'right',
  },
});
