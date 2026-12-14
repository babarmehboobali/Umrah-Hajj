/**
 * ISL-OD-6: prayer calculation and Hijri settings. Method (Umm al-Qura, named), Asr school (standard or Hanafi),
 * Ramadan Isha (auto from the Umm al-Qura month, on, off), Hijri date with a ±1 day adjustment and its limitation,
 * and "calculated times — follow the adhan". 48 dp targets, radio roles and states, font scaling, RTL.
 */
import React, { memo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { isRtlLanguage } from '@/i18n/translations';
import { fill, pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { useWorshipToolsStore, type RamadanIshaMode } from '@/store/useWorshipToolsStore';
import { hijriLabel } from '@/engines/hijriCalendar';
import { prayerDayHijri, prayerSettingsSummary, resolvePrayerOptions } from './prayerSettings';

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={[styles.chip, selected && styles.chipOn]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={label}
    >
      <Text style={[styles.chipTxt, selected && styles.chipTxtOn]} allowFontScaling>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function PrayerSettingsCardImpl({ language, date }: { language: string; date: Date }) {
  const s = pilgrimToolsStrings(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const), writingDirection: rtl ? ('rtl' as const) : ('ltr' as const) };
  const row = rtl ? styles.rowReverse : undefined;
  const { asrSchool, ramadanIsha, hijriAdjustDays, setAsrSchool, setRamadanIsha, setHijriAdjustDays } = useWorshipToolsStore();
  const opts = resolvePrayerOptions({ asrSchool, ramadanIsha, hijriAdjustDays }, date);
  // ISL fix r3 (F-R3-F1): the Hijri date of the Saudi day, the same day as the prayer times and the Ramadan decision.
  const hijri = prayerDayHijri(date, hijriAdjustDays);
  const ramadanModes: Array<{ id: RamadanIshaMode; label: string }> = [
    { id: 'auto', label: s.prayerRamadanAuto },
    { id: 'on', label: s.prayerRamadanOn },
    { id: 'off', label: s.prayerRamadanOff },
  ];
  return (
    <View style={styles.card}>
      <Text style={[styles.summary, align]} allowFontScaling>
        {prayerSettingsSummary(opts, language).join(' · ')}
      </Text>
      <Text style={[styles.note, align]} allowFontScaling>
        {s.prayerCalculatedNote}
      </Text>
      <View style={[styles.row, row]} accessibilityRole="radiogroup">
        <Choice label={s.prayerAsrStandard} selected={asrSchool === 'standard'} onPress={() => setAsrSchool('standard')} />
        <Choice label={s.prayerAsrHanafi} selected={asrSchool === 'hanafi'} onPress={() => setAsrSchool('hanafi')} />
      </View>
      <Text style={[styles.label, align]} allowFontScaling>
        {s.prayerRamadanIsha}
      </Text>
      <View style={[styles.row, row]} accessibilityRole="radiogroup">
        {ramadanModes.map((m) => (
          <Choice key={m.id} label={m.label} selected={ramadanIsha === m.id} onPress={() => setRamadanIsha(m.id)} />
        ))}
      </View>
      <Text style={[styles.label, align]} allowFontScaling>
        {hijri ? hijriLabel(hijri, language) : fill(s.hijriApproxLabel, { date: '—' })}
      </Text>
      <View style={[styles.row, row]}>
        <TouchableOpacity
          style={styles.stepBtn}
          onPress={() => setHijriAdjustDays(hijriAdjustDays - 1)}
          disabled={hijriAdjustDays <= -1}
          accessibilityRole="button"
          accessibilityLabel={s.hijriAdjustMinus}
          accessibilityState={{ disabled: hijriAdjustDays <= -1 }}
        >
          <Text style={styles.stepTxt}>−1</Text>
        </TouchableOpacity>
        <Text style={[styles.adjust, align]} allowFontScaling accessibilityLiveRegion="polite">
          {fill(s.hijriAdjust, { offset: hijriAdjustDays > 0 ? `+${hijriAdjustDays}` : String(hijriAdjustDays) })}
        </Text>
        <TouchableOpacity
          style={styles.stepBtn}
          onPress={() => setHijriAdjustDays(hijriAdjustDays + 1)}
          disabled={hijriAdjustDays >= 1}
          accessibilityRole="button"
          accessibilityLabel={s.hijriAdjustPlus}
          accessibilityState={{ disabled: hijriAdjustDays >= 1 }}
        >
          <Text style={styles.stepTxt}>+1</Text>
        </TouchableOpacity>
      </View>
      <Text style={[styles.note, align]} allowFontScaling>
        {s.hijriLimitation}
      </Text>
    </View>
  );
}

export const PrayerSettingsCard = memo(PrayerSettingsCardImpl);

const styles = StyleSheet.create({
  card: { gap: 8, borderWidth: 1, borderColor: PlatinumTheme.colors.border, borderRadius: 14, padding: 12, backgroundColor: PlatinumTheme.colors.surface },
  rowReverse: { flexDirection: 'row-reverse' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  summary: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', lineHeight: 21 },
  label: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, lineHeight: 21 },
  note: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
  chip: { minHeight: 48, minWidth: 48, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: PlatinumTheme.colors.border, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: PlatinumTheme.colors.gold, borderColor: PlatinumTheme.colors.gold },
  chipTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 14, fontWeight: '600' },
  chipTxtOn: { color: PlatinumTheme.colors.inkOnGold },
  stepBtn: { minHeight: 48, minWidth: 48, borderRadius: 12, borderWidth: 1, borderColor: PlatinumTheme.colors.gold, alignItems: 'center', justifyContent: 'center' },
  stepTxt: { color: PlatinumTheme.colors.gold, fontSize: 16, fontWeight: '700' },
  adjust: { flex: 1, minWidth: 120, color: PlatinumTheme.colors.textPrimary, fontSize: 14 },
});
