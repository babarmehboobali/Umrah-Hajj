import React from 'react';
import { PixelRatio, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { usePlatinum } from '@/theme/usePlatinum';
import { hajjRedesignCopy } from '@/components/redesignHajj/strings';
import { tabBarScrollPadding } from '@/theme/tabBarLayout';
import { StatusBanner } from '@/components/StatusBanner';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage } from '@/i18n/translations';
import { tree140 } from '@/i18n/settingsTree140';
import { SettingsHub } from '@/settings/SettingsHub';

/**
 * Settings tab (t615u). The 12-section Settings tree from the UX spec; every toggle (relay, courier, bridge, visibility,
 * battery, walkie, ads) lives here and nowhere else.
 */
export default function SettingsTab() {
  usePlatinum();
  const styles = makeStyles();
  const language = useAppStore((s) => s.language);
  const tr = tree140(language);
  const copy = hajjRedesignCopy(language);
  const rtl = isRtlLanguage(language);
  const insets = useSafeAreaInsets();
  const pad = tabBarScrollPadding(insets.bottom, PixelRatio.getFontScale());
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBanner />
      <View style={styles.header}>
        <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} accessibilityRole="header" allowFontScaling>
          {tr.settingsTab}
        </Text>
        <Text style={[styles.subtitle, { textAlign: rtl ? 'right' : 'left' }]}>{copy.settingsSubtitle}</Text>
      </View>
      <View style={styles.body}>
        <SettingsHub bottomPad={pad} />
      </View>
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  body: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  header: { minHeight: 88, paddingHorizontal: 20, paddingVertical: 14, gap: 4, justifyContent: 'center', backgroundColor: PlatinumTheme.colors.bg },
  title: { color: PlatinumTheme.colors.textPrimary, fontSize: 28, lineHeight: 36, fontWeight: '700' },
  subtitle: { color: PlatinumTheme.colors.textSecondary, fontSize: 14, lineHeight: 21 },
});
