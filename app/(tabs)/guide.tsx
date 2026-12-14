import { ld } from '@/theme/lightAware';
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TextInput, TouchableOpacity, StyleSheet, PixelRatio } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { tabBarOccupiedHeight, tabBarScrollPadding } from '@/theme/tabBarLayout';
import { accessibleLineHeight } from '@/theme/scale';
import { StatusBanner } from '@/components/StatusBanner';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { fiqhEngine } from '@/engines/FiqhEngine';
import { reviewedFiqhViews } from '@/content/reviewedFiqh';
import { getContentChannel } from '@/content/contentChannel';
import { computeOfflinePrayerTimes, computeQiblaBearing, haversineMeters } from '@/engines/HaramGeoEngine';
import { useQiblaCompass } from '@/hooks/useQiblaCompass';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import { resolvePrayerOptions, prayerSettingsSummary } from '@/features/worship/prayerSettings';
import { qiblaStatusText } from '@/features/worship/qiblaSensorState';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { HARAM_LANDMARKS, KAABA_COORD, MASJID_NABAWI_COORD } from '@/data/haramGates';
import type { FiqhRuling, Madhhab } from '@/types';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { ReviewNotice } from '@/features/worship/ReviewNotice';
import { fiqhGuideSubtitle } from '@/features/guides/toolCardCopy';
import { SchoolSelector } from '@/features/worship/SchoolSelector';

export default function GuideScreen() {
  useSacredScreen();
  const { madhhab, setMadhhab, language } = useAppStore();
  const strings = t(language);
  const tabInsets = useSafeAreaInsets();
  const fontScale = PixelRatio.getFontScale();
  const tabBarHeight = tabBarOccupiedHeight(tabInsets.bottom, fontScale);
  const listBottomPad = tabBarScrollPadding(tabInsets.bottom, fontScale);
  const rtl = isRtlLanguage(language);
  const textDirStyle = useMemo(
    () => ({
      textAlign: rtl ? ('right' as const) : ('left' as const),
      writingDirection: rtl ? ('rtl' as const) : ('ltr' as const),
    }),
    [rtl]
  );

  const [query, setQuery] = useState('');
  const [rawResults, setRawResults] = useState<Array<{ ruling: FiqhRuling; answer: string }>>([]);
  const [city, setCity] = useState<'Makkah' | 'Madinah'>('Makkah');
  const liveLoc = useLiveLocation();
  // ISL-OD-6: sensor/calibration state with a stated uncertainty (was a raw magnetometer heading).
  const compass = useQiblaCompass();
  const headingDeg = compass.headingDeg;
  const pt = pilgrimToolsStrings(language);
  const qiblaStatus = qiblaStatusText(compass.sensor, language);

  const madhhabs: Array<{ key: Madhhab; label: string }> = useMemo(
    () => [
      { key: 'hanafi', label: strings.guide_madhhab_hanafi },
      { key: 'shafii', label: strings.guide_madhhab_shafii },
      { key: 'maliki', label: strings.guide_madhhab_maliki },
      { key: 'hanbali', label: strings.guide_madhhab_hanbali },
    ],
    [strings]
  );

  const localizedRulingsMap = useMemo(() => {
    const map = new Map<string, FiqhRuling>();
    // ISL fix r8 (R7-5): the one per-language reviewed projection (own approved text, else labelled approved English).
    for (const item of reviewedFiqhViews(language)) {
      map.set(item.id, item);
    }
    return map;
  }, [language]);

  useEffect(() => {
    void fiqhEngine.search(query, madhhab, getContentChannel(), language).then(setRawResults);
  }, [query, madhhab, language]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return Array.from(localizedRulingsMap.values()).map((ruling) => ({
        ruling,
        answer: ruling.rulings[madhhab],
      }));
    }
    const matchedIds = new Set(rawResults.map((r) => r.ruling.id));
    const merged: Array<{ ruling: FiqhRuling; answer: string }> = [];
    for (const localized of localizedRulingsMap.values()) {
      const hay = `${localized.urgentPill ?? ''} ${localized.question} ${localized.rulings[madhhab]} ${localized.reference} ${localized.keywords.join(' ')}`.toLowerCase();
      if (matchedIds.has(localized.id) || hay.includes(q)) {
        merged.push({ ruling: localized, answer: localized.rulings[madhhab] });
      }
    }
    return merged;
  }, [query, rawResults, localizedRulingsMap, madhhab]);

  const urgentPills = useMemo(() => {
    // ISL fix r8: only projected rows (no fallback to an engine row).
    return fiqhEngine.getUrgentPills(getContentChannel(), language).filter((p) => localizedRulingsMap.has(p.id));
  }, [localizedRulingsMap, language]);

  const asrSchool = useWorshipToolsStore((st) => st.asrSchool);
  const ramadanIsha = useWorshipToolsStore((st) => st.ramadanIsha);
  const hijriAdjustDays = useWorshipToolsStore((st) => st.hijriAdjustDays);
  const today = new Date();
  const prayerOpts = resolvePrayerOptions({ asrSchool, ramadanIsha, hijriAdjustDays }, today);
  const prayerCoord = city === 'Makkah' ? KAABA_COORD : MASJID_NABAWI_COORD;
  const prayers = computeOfflinePrayerTimes(prayerCoord, city, today, prayerOpts);
  const qiblaOrigin = liveLoc.hasGpsLock ? liveLoc.coord : MASJID_NABAWI_COORD;
  const distToKaabaM = Math.round(haversineMeters(qiblaOrigin, KAABA_COORD));
  const qiblaDeg = computeQiblaBearing(qiblaOrigin);
  const relativeQiblaDeg = (qiblaDeg - headingDeg + 360) % 360;
  const ziyarahSites = HARAM_LANDMARKS.filter((l) => l.kind === 'ziyarah');

  const madhhabLabel = madhhabs.find((m) => m.key === madhhab)?.label ?? madhhab.toUpperCase();
  const displayCity = city === 'Makkah' ? strings.guide_city_makkah : strings.guide_city_madinah;
  const targetCity = city === 'Makkah' ? strings.guide_city_madinah : strings.guide_city_makkah;
  const distanceLabel =
    distToKaabaM < 150
      ? strings.guide_inside_haram
      : strings.guide_distance_km.replace('{km}', (distToKaabaM / 1000).toFixed(1));

  const prayerEntries: Array<{ key: string; name: string; time: string }> = [
    { key: 'fajr', name: strings.guide_prayer_fajr, time: prayers.fajr },
    { key: 'dhuhr', name: strings.guide_prayer_dhuhr, time: prayers.dhuhr },
    { key: 'asr', name: strings.guide_prayer_asr, time: prayers.asr },
    { key: 'maghrib', name: strings.guide_prayer_maghrib, time: prayers.maghrib },
    { key: 'isha', name: strings.guide_prayer_isha, time: prayers.isha },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardSafeView bottomInsetApplied={false} bottomChromeHeight={tabBarHeight}>
      <StatusBanner />
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: listBottomPad }]}>
        <Text style={[styles.heading, textDirStyle]} allowFontScaling>
          {strings.guide_fiqh_heading}
        </Text>
        {/* ISL fix r6: "Answers by madhhab" only when rulings are shown (toolCardCopy.ts). */}
        {fiqhGuideSubtitle(language) ? (
          <Text style={[styles.sub, textDirStyle]} allowFontScaling>
            {fiqhGuideSubtitle(language)}
          </Text>
        ) : null}

        {/* Owner decision §6: Ja'fari is a separate, disabled placeholder until sourced and reviewed. */}
        <SchoolSelector language={language} />

        <View style={[styles.madhhabRow, rtl && styles.rowReverse]}>
          {madhhabs.map((m) => {
            const active = madhhab === m.key;
            return (
              <TouchableOpacity
                key={m.key}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setMadhhab(m.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={m.label}
              >
                <Text style={[styles.chipTxt, active && styles.chipTxtActive]} allowFontScaling>
                  {m.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TextInput
          style={[styles.search, textDirStyle]}
          placeholder={strings.guide_search_placeholder}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          value={query}
          onChangeText={setQuery}
          accessibilityLabel={strings.guide_search_a11y}
          allowFontScaling
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.pillsRow, rtl && styles.rowReverse]}
        >
          {urgentPills.map((p) => (
            <TouchableOpacity
              key={p.id}
              style={styles.pill}
              onPress={() => setQuery(p.urgentPill ?? p.question)}
              accessibilityRole="button"
              accessibilityLabel={p.urgentPill ?? p.question}
            >
              <Text style={styles.pillTxt} allowFontScaling>
                {p.urgentPill}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* ISL-OD-1: unreviewed rulings are hidden in public builds; the internal review build labels them. */}
        <ReviewNotice kind={localizedRulingsMap.size === 0 ? 'fiqh-hidden' : 'awaiting'} language={language} />

        {results.map(({ ruling, answer }) => (
          <View key={ruling.id} style={styles.rulingCard}>
            <Text style={[styles.rulingQ, textDirStyle]} allowFontScaling>
              {ruling.question}
            </Text>
            <Text style={[styles.rulingSchool, textDirStyle]} allowFontScaling>
              {strings.guide_ruling_badge.replace('{madhhab}', madhhabLabel.toUpperCase())}
            </Text>
            <Text style={[styles.rulingAns, textDirStyle]} allowFontScaling>
              {answer}
            </Text>
            <Text style={[styles.rulingRef, textDirStyle]} allowFontScaling>
              {strings.guide_source_label.replace('{reference}', ruling.reference)}
            </Text>
          </View>
        ))}

        <View style={styles.prayerCard}>
          <View style={[styles.prayerHeader, rtl && styles.rowReverse]}>
            <View style={styles.prayerHeaderText}>
              <Text style={[styles.heading, textDirStyle]} allowFontScaling>
                {strings.guide_qibla_prayer_heading}
              </Text>
              <Text style={[styles.sub, textDirStyle]} allowFontScaling>
                {strings.guide_qibla_subtitle
                  .replace('{city}', displayCity)
                  .replace('{deg}', String(qiblaDeg))
                  .replace('{distance}', distanceLabel)}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.cityBtn}
              onPress={() => setCity(city === 'Makkah' ? 'Madinah' : 'Makkah')}
              accessibilityRole="button"
              accessibilityLabel={strings.guide_switch_city.replace('{city}', targetCity)}
            >
              <Text style={styles.cityBtnTxt} allowFontScaling>
                {strings.guide_switch_city.replace('{city}', targetCity)}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={[styles.qiblaRow, rtl && styles.rowReverse]}>
            <View
              style={[styles.qiblaDial, { transform: [{ rotate: `${relativeQiblaDeg}deg` }] }]}
              accessibilityLabel={strings.guide_qibla_compass_a11y.replace('{deg}', String(Math.round(relativeQiblaDeg)))}
            >
              <Ionicons name="navigate" size={28} color={PlatinumTheme.colors.gold} />
            </View>
            <View style={styles.qiblaInfo}>
              <Text style={[styles.qiblaLabel, textDirStyle]} allowFontScaling>
                {strings.guide_qibla_direction_label}
              </Text>
              <Text style={[styles.rulingAns, textDirStyle]} allowFontScaling>
                {strings.guide_qibla_heading_turn
                  .replace('{heading}', String(headingDeg))
                  .replace('{turn}', String(Math.round(relativeQiblaDeg)))}
              </Text>
            </View>
          </View>
          {/* ISL-OD-6 Qibla limitations, sensor state and uncertainty */}
          <View style={styles.qiblaStatus} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${qiblaStatus.state} ${qiblaStatus.uncertainty}`}>
            {!liveLoc.hasGpsLock ? (
              <Text style={[styles.qiblaWarn, textDirStyle]} allowFontScaling>{pt.qiblaNoLocation}</Text>
            ) : distToKaabaM < 150 ? (
              <Text style={[styles.qiblaWarn, textDirStyle]} allowFontScaling>{pt.qiblaFaceKaaba}</Text>
            ) : null}
            <Text style={[styles.qiblaStateTxt, textDirStyle]} allowFontScaling>{qiblaStatus.state}</Text>
            <Text style={[styles.qiblaStateTxt, textDirStyle]} allowFontScaling>{qiblaStatus.uncertainty}</Text>
            {/* ISL fix r2: the platform says whether the heading is true or magnetic; the note says which. */}
            <Text style={[styles.sub, textDirStyle]} allowFontScaling>{compass.trueHeading ? pt.qiblaLimitTrueNorth : pt.qiblaLimitMagnetic}</Text>
            {compass.sensor.state !== 'ok' && compass.sensor.state !== 'unavailable' ? (
              <TouchableOpacity
                style={styles.calibrateBtn}
                onPress={compass.startCalibration}
                accessibilityRole="button"
                accessibilityLabel={pt.qiblaCalibrateBtn}
              >
                <Text style={styles.cityBtnTxt} allowFontScaling>{pt.qiblaCalibrateBtn}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {prayerSettingsSummary(prayerOpts, language).map((line) => (
            <Text key={line} style={[styles.sub, textDirStyle]} allowFontScaling>{line}</Text>
          ))}
          <Text style={[styles.sub, textDirStyle]} allowFontScaling>{pt.prayerCalculatedNote}</Text>
          <View style={[styles.prayerGrid, rtl && styles.rowReverse]}>
            {prayerEntries.map((item) => (
              <View key={item.key} style={styles.prayerCell}>
                <Text style={styles.prayerName} allowFontScaling>
                  {item.name}
                </Text>
                <Text style={styles.prayerTime} allowFontScaling>
                  {item.time}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <Text style={[styles.heading, textDirStyle]} allowFontScaling>
          {strings.guide_ziyarah_heading}
        </Text>
        {ziyarahSites.map((site) => {
          const siteCityLabel =
            site.city === 'Makkah'
              ? strings.guide_city_makkah
              : site.city === 'Madinah'
                ? strings.guide_city_madinah
                : site.city;
          return (
            <View key={site.id} style={styles.ziyarahCard}>
              <View style={[styles.ziyarahHeader, rtl && styles.rowReverse]}>
                <Text style={[styles.ziyarahName, textDirStyle]} allowFontScaling>
                  {site.nameEn}
                </Text>
                <Text style={styles.ziyarahCity} allowFontScaling>
                  {siteCityLabel}
                </Text>
              </View>
              <Text style={styles.ziyarahAr} allowFontScaling>
                {site.nameAr}
              </Text>
              <Text style={[styles.rulingAns, textDirStyle]} allowFontScaling>
                {site.description}
              </Text>
            </View>
          );
        })}
      </ScrollView>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  qiblaStatus: { gap: 4 },
  qiblaWarn: { color: PlatinumTheme.colors.amber, fontSize: 13, lineHeight: accessibleLineHeight(13), fontWeight: '700' },
  qiblaStateTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: accessibleLineHeight(13) },
  calibrateBtn: {
    minHeight: 48,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.gold,
  },
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 16, gap: 16, paddingBottom: 32 },
  rowReverse: { flexDirection: 'row-reverse' },
  heading: {
    color: PlatinumTheme.colors.textStrong,
    fontSize: 17,
    lineHeight: accessibleLineHeight(17),
    fontWeight: '700',
  },
  sub: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
  },
  madhhabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flex: 1,
    minWidth: 72,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: PlatinumTheme.colors.gold, borderColor: PlatinumTheme.colors.gold },
  chipTxt: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 12,
    lineHeight: accessibleLineHeight(12),
    fontWeight: '700',
    textAlign: 'center',
  },
  chipTxtActive: { color: PlatinumTheme.colors.inkOnGold },
  search: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    color: PlatinumTheme.colors.textStrong,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 14,
  },
  pillsRow: { gap: 8, alignItems: 'center' },
  pill: {
    minHeight: 48,
    backgroundColor: ld('#1A2D38', '#E7EFF4'),
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.cyan,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pillTxt: {
    color: PlatinumTheme.colors.cyan,
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
    fontWeight: '700',
  },
  rulingCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 6,
  },
  rulingQ: {
    color: PlatinumTheme.colors.textStrong,
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    fontWeight: '700',
  },
  rulingSchool: {
    color: PlatinumTheme.colors.gold,
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
    fontWeight: '700',
  },
  rulingAns: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 13,
    lineHeight: accessibleLineHeight(13, 1.45),
  },
  rulingRef: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
  },
  prayerCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
    gap: 10,
  },
  prayerHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  prayerHeaderText: { flex: 1, minWidth: 170 },
  cityBtn: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cityBtnTxt: {
    color: PlatinumTheme.colors.gold,
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
    fontWeight: '700',
  },
  qiblaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  qiblaDial: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: PlatinumTheme.colors.gold,
  },
  qiblaInfo: { flex: 1 },
  qiblaLabel: {
    color: PlatinumTheme.colors.gold,
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
    fontWeight: '700',
  },
  prayerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  prayerCell: {
    minWidth: '30%',
    flexGrow: 1,
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prayerName: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
    fontWeight: '700',
    textAlign: 'center',
  },
  prayerTime: {
    color: PlatinumTheme.colors.textStrong,
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    fontWeight: '700',
    marginTop: 2,
    textAlign: 'center',
  },
  ziyarahCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 5,
  },
  ziyarahHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  ziyarahName: {
    color: PlatinumTheme.colors.textStrong,
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    fontWeight: '700',
    flexShrink: 1,
  },
  ziyarahCity: {
    color: PlatinumTheme.colors.emerald,
    fontSize: 11,
    lineHeight: accessibleLineHeight(11),
    fontWeight: '700',
  },
  ziyarahAr: {
    color: PlatinumTheme.colors.gold,
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
});

