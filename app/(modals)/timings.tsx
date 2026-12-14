import { ld } from '@/theme/lightAware';
import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  TextInput,
  Alert,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useTimingsStore } from '@/store/useTimingsStore';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { computeOfflinePrayerTimes } from '@/engines/HaramGeoEngine';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import { resolvePrayerOptions } from '@/features/worship/prayerSettings';
import { PrayerSettingsCard } from '@/features/worship/PrayerSettingsCard';
import {
  getNextPrayerFromSchedule,
  formatCountdownSeconds,
  scheduleNextPrayerPreAlert,
  cancelScheduledNotificationIds,
  NusukPermitType,
  PrayerKey,
} from '@/engines/TimingsEngine';
import {
  CROWD_LOCATIONS,
  CrowdBand,
  CrowdLocationId,
  getTypicalCrowdBand,
} from '@/data/crowdPatterns';
import { isRtlLanguage, t } from '@/i18n/translations';
import { appLocale } from '@/i18n/appLocale';

const NUSUK_URL = 'https://www.nusuk.sa';

function parseDateTimeInput(dateStr: string, timeStr: string): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) return null;

  const year = parseInt(dateMatch[1] ?? '0', 10);
  const month = parseInt(dateMatch[2] ?? '1', 10) - 1;
  const day = parseInt(dateMatch[3] ?? '1', 10);
  const hour = parseInt(timeMatch[1] ?? '0', 10);
  const minute = parseInt(timeMatch[2] ?? '0', 10);

  if (month < 0 || month > 11 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }
  const dt = new Date(year, month, day, hour, minute, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

export default function TimingsModalScreen() {
  const { language, quietMode } = useAppStore();
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const liveLoc = useLiveLocation();

  const {
    adhanReminderEnabled,
    adhanLeadMinutes,
    scheduledAdhanNotifId,
    permits,
    setAdhanReminderEnabled,
    setScheduledAdhanNotifId,
    addPermit,
    removePermit,
  } = useTimingsStore();

  const [city, setCity] = useState<'Makkah' | 'Madinah'>('Makkah');
  const [now, setNow] = useState<Date>(() => new Date());
  const [selectedCrowdLoc, setSelectedCrowdLoc] = useState<CrowdLocationId>('mataf');

  // Nusuk permit form state
  const defaultDate = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  const [permitType, setPermitType] = useState<NusukPermitType>('umrah');
  const [permitLabel, setPermitLabel] = useState('');
  const [permitDate, setPermitDate] = useState(defaultDate);
  const [permitTime, setPermitTime] = useState('21:00');
  const [remind2h, setRemind2h] = useState(true);
  const [remind15m, setRemind15m] = useState(true);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const activeCoord = useMemo(() => {
    if (city === 'Madinah') {
      return { lat: 24.4672, lng: 39.6111 };
    }
    return liveLoc.coord;
  }, [city, liveLoc.coord]);

  // ISL-OD-6: Umm al-Qura with the user's Asr school and Ramadan Isha choice.
  const asrSchool = useWorshipToolsStore((st) => st.asrSchool);
  const ramadanIsha = useWorshipToolsStore((st) => st.ramadanIsha);
  const hijriAdjustDays = useWorshipToolsStore((st) => st.hijriAdjustDays);
  const prayerOpts = resolvePrayerOptions({ asrSchool, ramadanIsha, hijriAdjustDays }, now);
  const schedule = useMemo(
    () => computeOfflinePrayerTimes(activeCoord, city, now, prayerOpts),
    [activeCoord, city, now, prayerOpts.asr, prayerOpts.ramadan]
  );

  const nextPrayer = useMemo(
    () => getNextPrayerFromSchedule(schedule, now),
    [schedule, now]
  );

  const toggleAdhanReminder = async (enabled: boolean) => {
    setAdhanReminderEnabled(enabled);
    if (scheduledAdhanNotifId) {
      await cancelScheduledNotificationIds([scheduledAdhanNotifId]);
      setScheduledAdhanNotifId(null);
    }
    if (enabled) {
      const id = await scheduleNextPrayerPreAlert(nextPrayer, adhanLeadMinutes, quietMode);
      setScheduledAdhanNotifId(id);
    }
  };

  const prayerLabels: Record<PrayerKey, string> = {
    fajr: strings.timingsFajr,
    dhuhr: strings.timingsDhuhr,
    asr: strings.timingsAsr,
    maghrib: strings.timingsMaghrib,
    isha: strings.timingsIsha,
  };

  const locationLabels: Record<CrowdLocationId, string> = {
    mataf: strings.crowdMataf,
    masa: strings.crowdMasa,
    jamarat_day10: strings.crowdJamarat10,
    jamarat_days11_13: strings.crowdJamarat11_13,
  };

  const bandMeta: Record<CrowdBand, { label: string; color: string; bg: string }> = {
    quieter: {
      label: strings.crowdBandQuieter,
      color: PlatinumTheme.colors.emerald,
      bg: 'rgba(95, 181, 138, 0.16)',
    },
    busy: {
      label: strings.crowdBandBusy,
      color: ld('#FBBF24', '#785702'),
      bg: 'rgba(245, 158, 11, 0.16)',
    },
    very_busy: {
      label: strings.crowdBandVeryBusy,
      color: '#F87171',
      bg: 'rgba(201, 60, 60, 0.18)',
    },
  };

  const currentHour = now.getHours();
  const currentBand = getTypicalCrowdBand(selectedCrowdLoc, currentHour);

  const handleSavePermit = async () => {
    const startMs = parseDateTimeInput(permitDate, permitTime);
    if (!startMs) {
      Alert.alert(strings.timingsNusukTitle, strings.timingsNusukInvalidDate);
      return;
    }
    await addPermit(
      {
        type: permitType,
        label: permitLabel || `${permitType.toUpperCase()} window`,
        windowStartMs: startMs,
        remind2h,
        remind15m,
      },
      quietMode
    );
    setPermitLabel('');
    Alert.alert(strings.timingsNusukTitle, strings.timingsNusukSaved);
  };

  const openNusukExternal = async () => {
    try {
      const supported = await Linking.canOpenURL(NUSUK_URL);
      if (supported) {
        await Linking.openURL(NUSUK_URL);
      } else {
        Alert.alert('Nusuk', NUSUK_URL);
      }
    } catch {
      Alert.alert('Nusuk', NUSUK_URL);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <View style={[styles.header, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={strings.commonBack}
        >
          <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={PlatinumTheme.colors.textStrong} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{strings.timingsScreenTitle}</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* 1. ADHAN COUNTDOWN */}
        <View style={styles.card}>
          <View style={[styles.cardHeaderRow, rtl && styles.rowReverse]}>
            <View style={[styles.titleRow, rtl && styles.rowReverse]}>
              <Ionicons name="time-outline" size={20} color={PlatinumTheme.colors.gold} />
              <Text style={styles.cardTitle}>{strings.timingsAdhanTitle}</Text>
            </View>
            <View style={[styles.citySwitch, rtl && styles.rowReverse]}>
              {(['Makkah', 'Madinah'] as const).map((c) => (
                <TouchableOpacity
                  key={c}
                  style={[styles.cityChip, city === c && styles.cityChipActive]}
                  onPress={() => setCity(c)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: city === c }}
                >
                  <Text style={[styles.cityChipTxt, city === c && styles.cityChipTxtActive]}>
                    {c}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={styles.disclaimerBox}>
            <Ionicons name="information-circle-outline" size={16} color={ld('#FBBF24', '#785702')} />
            <Text style={styles.disclaimerTxt}>{strings.timingsAdhanDisclaimer}</Text>
          </View>

          <PrayerSettingsCard language={language} date={now} />

          <View style={styles.countdownHero}>
            <Text style={styles.nextLabel}>
              {strings.timingsNextPrayer}: {prayerLabels[nextPrayer.prayer]} ({nextPrayer.timeLabel})
            </Text>
            <Text style={styles.countdownDigits}>
              {formatCountdownSeconds(nextPrayer.countdownSeconds)}
            </Text>
          </View>

          <View style={styles.table}>
            {(
              [
                ['fajr', schedule.fajr],
                ['sunrise', schedule.sunrise],
                ['dhuhr', schedule.dhuhr],
                ['asr', schedule.asr],
                ['maghrib', schedule.maghrib],
                ['isha', schedule.isha],
              ] as const
            ).map(([key, val]) => {
              const isNext = key === nextPrayer.prayer;
              const label =
                key === 'sunrise' ? strings.timingsSunrise : prayerLabels[key as PrayerKey];
              return (
                <View
                  key={key}
                  style={[
                    styles.tableRow,
                    rtl && styles.rowReverse,
                    isNext && styles.tableRowHighlight,
                  ]}
                >
                  <Text style={[styles.tableCellLabel, isNext && styles.tableCellHighlight]}>
                    {label}
                  </Text>
                  <Text style={[styles.tableCellTime, isNext && styles.tableCellHighlight]}>
                    {val}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={[styles.toggleRow, rtl && styles.rowReverse]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.toggleTitle}>
                {strings.timingsPreAlertToggle} ({adhanLeadMinutes} min)
              </Text>
              <Text style={styles.toggleSub}>
                {quietMode ? strings.timingsQuietHonored : strings.timingsPreAlertSub}
              </Text>
            </View>
            <Switch
              value={adhanReminderEnabled}
              onValueChange={(v) => void toggleAdhanReminder(v)}
              trackColor={{ false: PlatinumTheme.colors.border, true: PlatinumTheme.colors.emerald }}
              accessibilityLabel={strings.timingsPreAlertToggle}
            />
          </View>
        </View>

        {/* 2. CROWD BY HOUR (TYPICAL PATTERN) */}
        <View style={styles.card}>
          <View style={[styles.titleRow, rtl && styles.rowReverse]}>
            <Ionicons name="people-outline" size={20} color={PlatinumTheme.colors.cyan} />
            <Text style={styles.cardTitle}>{strings.timingsCrowdTitle}</Text>
          </View>

          <View style={styles.disclaimerBox}>
            <Ionicons name="alert-circle-outline" size={16} color={ld('#FBBF24', '#785702')} />
            <Text style={styles.disclaimerTxt}>{strings.timingsCrowdDisclaimer}</Text>
          </View>

          <View style={[styles.chipWrap, rtl && styles.rowReverse]}>
            {CROWD_LOCATIONS.map((loc) => {
              const selected = loc.id === selectedCrowdLoc;
              return (
                <TouchableOpacity
                  key={loc.id}
                  style={[styles.locChip, selected && styles.locChipActive]}
                  onPress={() => setSelectedCrowdLoc(loc.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.locChipTxt, selected && styles.locChipTxtActive]}>
                    {locationLabels[loc.id]}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View
            style={[
              styles.nowBandBox,
              { backgroundColor: bandMeta[currentBand].bg, borderColor: bandMeta[currentBand].color },
            ]}
          >
            <Text style={styles.nowBandLabel}>
              {strings.timingsTypicalNow} ({String(currentHour).padStart(2, '0')}:00):
            </Text>
            <Text style={[styles.nowBandValue, { color: bandMeta[currentBand].color }]}>
              {bandMeta[currentBand].label}
            </Text>
          </View>

          <View style={styles.hoursGrid}>
            {Array.from({ length: 24 }, (_, hour) => {
              const band = getTypicalCrowdBand(selectedCrowdLoc, hour);
              const meta = bandMeta[band];
              const isCurrent = hour === currentHour;
              return (
                <View
                  key={hour}
                  style={[
                    styles.hourCell,
                    { backgroundColor: meta.bg },
                    isCurrent && styles.hourCellCurrent,
                  ]}
                >
                  <Text style={styles.hourTxt}>{String(hour).padStart(2, '0')}</Text>
                  <View style={[styles.bandDot, { backgroundColor: meta.color }]} />
                  <Text style={[styles.hourBandTxt, { color: meta.color }]} numberOfLines={1}>
                    {meta.label}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* 3. NUSUK PERMIT REMINDERS */}
        <View style={styles.card}>
          <View style={[styles.cardHeaderRow, rtl && styles.rowReverse]}>
            <View style={[styles.titleRow, rtl && styles.rowReverse]}>
              <Ionicons name="calendar-outline" size={20} color={PlatinumTheme.colors.emerald} />
              <Text style={styles.cardTitle}>{strings.timingsNusukTitle}</Text>
            </View>
            <TouchableOpacity
              style={styles.externalLinkBtn}
              onPress={() => void openNusukExternal()}
              accessibilityRole="link"
              accessibilityLabel={strings.timingsOpenNusuk}
            >
              <Ionicons name="open-outline" size={14} color={PlatinumTheme.colors.cyan} />
              <Text style={styles.externalLinkTxt}>{strings.timingsOpenNusuk}</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.nusukNote}>{strings.timingsNusukOfflineNote}</Text>

          <View style={[styles.chipWrap, rtl && styles.rowReverse]}>
            {(
              [
                ['umrah', strings.timingsPermitUmrah],
                ['rawdah', strings.timingsPermitRawdah],
                ['other', strings.timingsPermitOther],
              ] as const
            ).map(([typeKey, label]) => {
              const active = permitType === typeKey;
              return (
                <TouchableOpacity
                  key={typeKey}
                  style={[styles.locChip, active && styles.locChipActive]}
                  onPress={() => setPermitType(typeKey)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.locChipTxt, active && styles.locChipTxtActive]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TextInput
            style={styles.input}
            value={permitLabel}
            onChangeText={setPermitLabel}
            placeholder={strings.timingsPermitNotePlaceholder}
            placeholderTextColor={PlatinumTheme.colors.textMuted}
          />

          <View style={[styles.dateTimeRow, rtl && styles.rowReverse]}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={permitDate}
              onChangeText={setPermitDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={PlatinumTheme.colors.textMuted}
              accessibilityLabel="Permit date YYYY-MM-DD"
            />
            <TextInput
              style={[styles.input, { width: 100 }]}
              value={permitTime}
              onChangeText={setPermitTime}
              placeholder="HH:MM"
              placeholderTextColor={PlatinumTheme.colors.textMuted}
              accessibilityLabel="Permit time HH:MM"
            />
          </View>

          <View style={[styles.reminderCheckRow, rtl && styles.rowReverse]}>
            <TouchableOpacity
              style={[styles.checkChip, remind2h && styles.checkChipActive]}
              onPress={() => setRemind2h(!remind2h)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: remind2h }}
            >
              <Ionicons
                name={remind2h ? 'checkbox' : 'square-outline'}
                size={18}
                color={remind2h ? '#052E16' : '#CFC8BA'}
              />
              <Text style={[styles.checkChipTxt, remind2h && styles.checkChipTxtActive]}>
                {strings.timingsRemind2h}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.checkChip, remind15m && styles.checkChipActive]}
              onPress={() => setRemind15m(!remind15m)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: remind15m }}
            >
              <Ionicons
                name={remind15m ? 'checkbox' : 'square-outline'}
                size={18}
                color={remind15m ? '#052E16' : '#CFC8BA'}
              />
              <Text style={[styles.checkChipTxt, remind15m && styles.checkChipTxtActive]}>
                {strings.timingsRemind15m}
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => void handleSavePermit()}
            accessibilityRole="button"
          >
            <Ionicons name="notifications-outline" size={18} color="#052E16" />
            <Text style={styles.primaryBtnTxt}>{strings.timingsAddPermitBtn}</Text>
          </TouchableOpacity>

          {permits.length === 0 ? (
            <Text style={styles.emptyTxt}>{strings.timingsNoPermits}</Text>
          ) : (
            <View style={styles.permitList}>
              {permits.map((p) => {
                const dt = new Date(p.windowStartMs);
                return (
                  <View key={p.id} style={[styles.permitItem, rtl && styles.rowReverse]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.permitTitle}>
                        {p.type.toUpperCase()} • {p.label}
                      </Text>
                      <Text style={styles.permitSub}>{dt.toLocaleString(appLocale())}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.deleteBtn}
                      onPress={() => void removePermit(p.id)}
                      accessibilityRole="button"
                      accessibilityLabel={strings.commonDelete}
                    >
                      <Ionicons name="trash-outline" size={18} color={ld('#FCA5A5', '#800404')} />
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
      </KeyboardSafeView>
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
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  headerTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 18, fontWeight: '700' },
  headerSpacer: { width: 48 },
  scroll: { padding: 16, gap: 14, paddingBottom: 36 },
  card: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.surfaceElevated,
    gap: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 16, fontWeight: '700' },
  citySwitch: { flexDirection: 'row', gap: 6 },
  cityChip: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    justifyContent: 'center',
  },
  cityChipActive: { backgroundColor: PlatinumTheme.colors.gold },
  cityChipTxt: { color: PlatinumTheme.colors.textSecondary, fontWeight: '700', fontSize: 13 },
  cityChipTxtActive: { color: PlatinumTheme.colors.bg },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  disclaimerTxt: { flex: 1, color: ld('#FDE68A', '#6E5902'), fontSize: 12, fontWeight: '600' },
  countdownHero: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
  },
  nextLabel: { color: PlatinumTheme.colors.gold, fontSize: 14, fontWeight: '700' },
  countdownDigits: { color: PlatinumTheme.colors.textStrong, fontSize: 34, fontWeight: '700', marginTop: 4 },
  table: { gap: 4 },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  tableRowHighlight: {
    backgroundColor: 'rgba(217, 195, 160, 0.18)',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.gold,
  },
  tableCellLabel: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, fontWeight: '700' },
  tableCellTime: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  tableCellHighlight: { color: PlatinumTheme.colors.gold },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 6,
  },
  toggleTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  toggleSub: { color: PlatinumTheme.colors.textMuted, fontSize: 12, marginTop: 2 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  locChip: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    justifyContent: 'center',
  },
  locChipActive: { backgroundColor: PlatinumTheme.colors.cyan },
  locChipTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, fontWeight: '700' },
  locChipTxtActive: { color: PlatinumTheme.colors.bg },
  nowBandBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  nowBandLabel: { color: PlatinumTheme.colors.textStrong, fontSize: 13, fontWeight: '700' },
  nowBandValue: { fontSize: 14, fontWeight: '700' },
  hoursGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  hourCell: {
    width: '23%',
    borderRadius: 10,
    padding: 6,
    alignItems: 'center',
    gap: 2,
  },
  hourCellCurrent: {
    borderWidth: 2,
    borderColor: '#FFF',
  },
  hourTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 12, fontWeight: '700' },
  bandDot: { width: 8, height: 8, borderRadius: 4 },
  hourBandTxt: { fontSize: 11, fontWeight: '700' },
  externalLinkBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
  },
  externalLinkTxt: { color: PlatinumTheme.colors.cyan, fontSize: 12, fontWeight: '700' },
  nusukNote: { color: PlatinumTheme.colors.textMuted, fontSize: 12 },
  input: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 12,
    color: PlatinumTheme.colors.textStrong,
    fontSize: 14,
  },
  dateTimeRow: { flexDirection: 'row', gap: 8 },
  reminderCheckRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  checkChip: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
  },
  checkChipActive: { backgroundColor: PlatinumTheme.colors.emerald },
  checkChipTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, fontWeight: '700' },
  checkChipTxtActive: { color: '#052E16' },
  primaryBtn: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.emerald,
  },
  primaryBtnTxt: { color: '#052E16', fontSize: 15, fontWeight: '700' },
  emptyTxt: { color: PlatinumTheme.colors.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: 8 },
  permitList: { gap: 8, marginTop: 4 },
  permitItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: PlatinumTheme.colors.surface,
    padding: 12,
    borderRadius: 12,
    gap: 8,
  },
  permitTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  permitSub: { color: PlatinumTheme.colors.textMuted, fontSize: 12, marginTop: 2 },
  deleteBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: 'rgba(201, 60, 60, 0.16)',
  },
});
