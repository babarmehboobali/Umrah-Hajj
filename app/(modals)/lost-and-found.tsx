import { ld } from '@/theme/lightAware';
import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Linking,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { EmergencyNumbersCard } from '@/features/emergency/EmergencyNumbersCard';
import {
  LOST_AND_FOUND_OFFICES,
  LOST_ITEM_PROTOCOLS,
  type LostAndFoundOffice,
} from '@/data/lostAndFound';

export default function LostAndFoundModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const [cityFilter, setCityFilter] = useState<'all' | 'makkah' | 'madinah'>('all');

  const dict = strings as unknown as Record<string, string>;
  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };

  const openExternalMap = async (office: LostAndFoundOffice) => {
    const label = encodeURIComponent(dict[office.titleKey] || strings.lfMapDefaultLabel);
    const url =
      Platform.OS === 'ios'
        ? `maps://?q=${label}&ll=${office.latitude},${office.longitude}`
        : `geo:${office.latitude},${office.longitude}?q=${office.latitude},${office.longitude}(${label})`;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      }
    } catch {
      // Offline map app may not be installed; ignore silently
    }
  };


  const offices = LOST_AND_FOUND_OFFICES.filter(
    (o) => cityFilter === 'all' || o.city === cityFilter
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.headerRow, rtl && styles.rowRtl]}>
          <Text style={[styles.title, textAlignStyle]} accessibilityRole="header">
            {strings.lfScreenTitle}
          </Text>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={strings.done}
          >
            <Text style={styles.closeTxt}>{strings.done}</Text>
          </TouchableOpacity>
        </View>

        <EmergencyNumbersCard />
        <View style={styles.emergencyCard}>
          <View style={styles.arabicBox}>
            <Text style={styles.arabicPhrase}>مفقودات</Text>
            <Text style={styles.arabicTranslit}>{strings.lfArabicTranslit}</Text>
          </View>
        </View>

        {/* What to do by lost item */}
        <Text style={[styles.sectionTitle, textAlignStyle]}>
          {strings.lfWhatToDoTitle}
        </Text>
        {LOST_ITEM_PROTOCOLS.map((proto) => (
          <View key={proto.id} style={styles.card}>
            <View style={[styles.protoHeader, rtl && styles.rowRtl]}>
              <Ionicons name={proto.icon} size={22} color={PlatinumTheme.colors.gold} />
              <Text style={[styles.cardTitle, textAlignStyle]}>
                {dict[proto.titleKey] || proto.id}
              </Text>
            </View>
            <Text style={[styles.cardBody, textAlignStyle]}>
              {dict[proto.stepsKey] || ''}
            </Text>
          </View>
        ))}

        {/* City Filter */}
        <Text style={[styles.sectionTitle, textAlignStyle]}>
          {strings.lfOfficesTitle}
        </Text>
        <View style={[styles.filterRow, rtl && styles.rowRtl]}>
          {(['all', 'makkah', 'madinah'] as const).map((city) => {
            const active = cityFilter === city;
            const label =
              city === 'all'
                ? strings.lfFilterAll
                : city === 'makkah'
                ? strings.makkah
                : strings.madinah;
            return (
              <TouchableOpacity
                key={city}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setCityFilter(city)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.filterChipTxt, active && styles.filterChipTxtActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {offices.map((office) => {
          const officeTitle = dict[office.titleKey] || office.id;
          return (
            <View key={office.id} style={styles.card}>
              <View style={[styles.officeHeader, rtl && styles.rowRtl]}>
                <Text style={[styles.cardTitle, textAlignStyle]}>{officeTitle}</Text>
                {office.approx && (
                  <View style={styles.approxBadge}>
                    <Text style={styles.approxTxt}>{strings.lfApproxPin}</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.areaTxt, textAlignStyle]}>
                {dict[office.areaKey] || ''}
              </Text>
              <Text style={[styles.cardBody, textAlignStyle]}>
                {dict[office.detailsKey] || ''}
              </Text>
              <Text style={[styles.arabicSmall, textAlignStyle]}>{office.arabicPhrase}</Text>
              <Text style={[styles.coordsTxt, textAlignStyle]}>
                {`${office.latitude.toFixed(4)}° N, ${office.longitude.toFixed(4)}° E`}
              </Text>

              <TouchableOpacity
                style={[styles.mapBtn, rtl && styles.rowRtl]}
                onPress={() => void openExternalMap(office)}
                accessibilityRole="button"
                accessibilityLabel={`${strings.lfOpenMapBtn} ${officeTitle}`}
              >
                <Ionicons name="navigate-outline" size={18} color={PlatinumTheme.colors.gold} />
                <Text style={styles.mapBtnTxt}>{strings.lfOpenMapBtn}</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 14, paddingBottom: 36 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowRtl: { flexDirection: 'row-reverse' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700', flexShrink: 1 },
  closeBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  closeTxt: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700' },
  emergencyCard: {
    backgroundColor: ld('#2A1215', '#F4E6E8'),
    borderRadius: 14,
    padding: 15,
    borderWidth: 1,
    borderColor: '#7F1D1D',
    gap: 12,
  },
  emergencyTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emergencyTitle: { color: ld('#FCA5A5', '#800404'), fontSize: 16, fontWeight: '700' },
  emergencySub: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, lineHeight: 20 },
  callBtn: {
    minHeight: 50,
    minWidth: 96,
    backgroundColor: '#DC2626',
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  callBtnTxt: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  arabicBox: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
    gap: 2,
  },
  arabicPhrase: { color: PlatinumTheme.colors.gold, fontSize: 24, fontWeight: '700' },
  arabicTranslit: { color: PlatinumTheme.colors.textSecondary, fontSize: 13 },
  sectionTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 17, fontWeight: '700', marginTop: 4 },
  filterRow: { flexDirection: 'row', gap: 8 },
  filterChip: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  filterChipTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, fontWeight: '700' },
  filterChipTxtActive: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700' },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 15,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 8,
  },
  protoHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  officeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700', flex: 1 },
  approxBadge: {
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  approxTxt: { color: PlatinumTheme.colors.cyan, fontSize: 11, fontWeight: '700' },
  areaTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700' },
  cardBody: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 21 },
  arabicSmall: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '700' },
  coordsTxt: { color: PlatinumTheme.colors.textMuted, fontSize: 12 },
  mapBtn: {
    minHeight: 48,
    marginTop: 4,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderRadius: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mapBtnTxt: { color: PlatinumTheme.colors.gold, fontSize: 14, fontWeight: '700' },
});
