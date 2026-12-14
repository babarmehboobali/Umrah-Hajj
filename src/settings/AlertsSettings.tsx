import React from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage, t } from '@/i18n/translations';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { formatMinuteOfDay } from './alertPrefs';

type ToggleKey = 'vibrationEnabled' | 'soundEnabled' | 'presenceAlertsEnabled' | 'messageNotificationsEnabled' | 'quietHoursEnabled';
const STEP_MIN = 30;

/**
 * v11.5.0 Settings → Alerts: persisted switches for everything that can disturb. Every engine reads them through
 * src/settings/alertPrefs.ts (+ src/utils/haptics.ts). SOS has NO off switch: it always vibrates and sounds.
 */
export function AlertsSettings() {
  const app = useAppStore();
  const strings = t(app.language);
  const rtl = isRtlLanguage(app.language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  const toggles: ReadonlyArray<readonly [ToggleKey, string]> = [
    ['vibrationEnabled', strings.settingsVibration],
    ['soundEnabled', strings.alertsSound],
    ['presenceAlertsEnabled', strings.alertsPresence],
    ['messageNotificationsEnabled', strings.alertsMessages],
    ['quietHoursEnabled', strings.alertsQuietHours],
  ];
  const timeRow = (key: 'quietHoursStartMin' | 'quietHoursEndMin', label: string) => (
    <View style={[styles.row, rtl && styles.reverse]} testID={`settings-${key}`}>
      <Text style={[styles.rowTxt, align]} allowFontScaling>{label}</Text>
      <View style={[styles.stepper, rtl && styles.reverse]}>
        <TouchableOpacity
          style={styles.stepBtn}
          onPress={() => app.setAlertPrefs({ [key]: app[key] - STEP_MIN })}
          accessibilityRole="button"
          accessibilityLabel={`${label} −30`}
          hitSlop={PlatinumTheme.hitSlop}
        >
          <Text style={styles.stepTxt}>−</Text>
        </TouchableOpacity>
        <Text style={styles.val} allowFontScaling>{formatMinuteOfDay(app[key])}</Text>
        <TouchableOpacity
          style={styles.stepBtn}
          onPress={() => app.setAlertPrefs({ [key]: app[key] + STEP_MIN })}
          accessibilityRole="button"
          accessibilityLabel={`${label} +30`}
          hitSlop={PlatinumTheme.hitSlop}
        >
          <Text style={styles.stepTxt}>+</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
  return (
    <View testID="settings-alerts" style={styles.wrap}>
      <Text style={[styles.section, align]} allowFontScaling>{strings.alertsTitle}</Text>
      <View style={styles.card}>
        {toggles.map(([key, label]) => (
          <View key={key} style={[styles.row, rtl && styles.reverse]}>
            <Text style={[styles.rowTxt, align]} allowFontScaling>{label}</Text>
            <Switch
              testID={`settings-${key}`}
              accessibilityLabel={label}
              value={app[key] !== false}
              onValueChange={(v) => app.setAlertPrefs({ [key]: v })}
            />
          </View>
        ))}
        {app.quietHoursEnabled ? (
          <>
            {timeRow('quietHoursStartMin', strings.alertsQuietFrom)}
            {timeRow('quietHoursEndMin', strings.alertsQuietTo)}
          </>
        ) : null}
        <Text style={[styles.note, align]} allowFontScaling testID="settings-sos-always">{strings.alertsSosAlways}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  section: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 17, fontWeight: '700', marginTop: 6 },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    paddingHorizontal: 14,
  },
  row: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: PlatinumTheme.colors.border,
  },
  reverse: { flexDirection: 'row-reverse' },
  rowTxt: { color: PlatinumTheme.colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600', flex: 1, minWidth: 0 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    minWidth: 48, minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
  },
  stepTxt: { color: PlatinumTheme.colors.gold, fontSize: 22, fontWeight: '800' },
  val: { color: PlatinumTheme.colors.gold, fontSize: 14, lineHeight: 20, fontWeight: '700', minWidth: 48, textAlign: 'center' },
  note: { color: PlatinumTheme.colors.textMuted, fontSize: 12, lineHeight: 17, paddingVertical: 10 },
});
