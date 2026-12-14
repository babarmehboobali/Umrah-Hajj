import { ld } from '@/theme/lightAware';
import React, { useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Alert, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { batteryGuideCopy } from '@/features/settings/batteryGuideCopy';

export default function PermissionsGuideModal() {
  const language = useAppStore((s) => s.language);
  const tr = t(language);
  const rtl = isRtlLanguage(language);
  const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  // B3.4 UI2: Android vendor battery steps show on Android only.
  const guide = batteryGuideCopy(Platform.OS, tr);

  const items = useMemo(
    () => [
      { id: 'bluetooth', title: tr.permBluetoothTitle, desc: tr.permBluetoothDesc },
      { id: 'location', title: tr.permLocationTitle, desc: tr.permLocationDesc },
      { id: 'sensors', title: tr.permSensorsTitle, desc: tr.permSensorsDesc },
      { id: 'micCamera', title: tr.permMicCameraTitle, desc: tr.permMicCameraDesc },
    ],
    [tr]
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.row, rtl && styles.rowReverse]}>
          <Text allowFontScaling style={[styles.title, textAlignStyle]}>
            {tr.permissionsGuideTitle}
          </Text>
          <TouchableOpacity
            onPress={() => router.back()}
            style={[styles.doneBtn, rtl && styles.doneBtnRtl]}
            accessibilityRole="button"
            accessibilityLabel={tr.done}
          >
            <Text allowFontScaling style={styles.close}>
              {tr.done}
            </Text>
          </TouchableOpacity>
        </View>
        <Text allowFontScaling style={[styles.sub, textAlignStyle]}>
          {tr.permissionsGuidePrivacyBanner}
        </Text>

        {guide.showOemBox ? (
        <View style={styles.oemBox}>
          <Text allowFontScaling style={[styles.cardTitle, textAlignStyle]}>
            {tr.oemBatteryDefenseTitle}
          </Text>
          <Text allowFontScaling style={[styles.cardDesc, textAlignStyle]}>
            {tr.oemBatteryDefenseDesc}
          </Text>
          <View style={[styles.oemBtnRow, rtl && styles.rowReverse]}>
            <TouchableOpacity
              style={styles.oemBtn}
              onPress={() => void UmrahP2PBridge.openBatteryOptimizationSettings()}
              accessibilityRole="button"
              accessibilityLabel={tr.disableBatteryLimitBtn}
            >
              <Text allowFontScaling style={styles.oemTxt}>
                {tr.disableBatteryLimitBtn}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.oemBtn}
              accessibilityRole="button"
              accessibilityLabel={tr.oemAutoStartBtn}
              onPress={async () => {
                const ok = await UmrahP2PBridge.openOemAutoStartSettings();
                if (!ok) Alert.alert(tr.oemAutoStartAlertTitle, tr.oemAutoStartAlertBody);
              }}
            >
              <Text allowFontScaling style={styles.oemTxt}>
                {tr.oemAutoStartBtn}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        ) : null}

        {items.map((item) => (
          <View key={item.id} style={styles.card}>
            <Text allowFontScaling style={[styles.cardTitle, textAlignStyle]}>
              {item.title}
            </Text>
            <Text allowFontScaling style={[styles.cardDesc, textAlignStyle]}>
              {item.desc}
            </Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { padding: 18, gap: 16, paddingBottom: 32 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowReverse: { flexDirection: 'row-reverse' },
  title: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  doneBtn: { minHeight: 48, minWidth: 56, alignItems: 'flex-end', justifyContent: 'center' },
  doneBtnRtl: { alignItems: 'flex-start' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  sub: { color: PlatinumTheme.colors.emerald, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  oemBox: {
    backgroundColor: ld('#132730', '#E5F0F5'),
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
    gap: 6,
  },
  oemBtnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  oemBtn: {
    flex: 1,
    minWidth: 130,
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.gold,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  oemTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 12, lineHeight: 17, fontWeight: '700', textAlign: 'center' },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 4,
  },
  cardTitle: { color: PlatinumTheme.colors.gold, fontSize: 14, lineHeight: 20, fontWeight: '700' },
  cardDesc: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
});
