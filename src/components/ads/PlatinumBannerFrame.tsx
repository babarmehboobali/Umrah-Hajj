import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PType, usePlatinum } from '@/theme/usePlatinum';
import { t } from '@/i18n/translations';
import { useAppStore } from '@/store/useAppStore';

/**
 * Hairline frame around an anchored banner: a quiet "Ad" eyebrow and a reserved slot so the screen never jumps when the ad
 * loads. Purely presentational; ad loading, consent, suppression and ad-free logic stay in BannerAdSlot / adsGate.
 */
export function PlatinumBannerFrame({ children }: { children: React.ReactNode }) {
  const { x, c, row } = usePlatinum();
  const language = useAppStore((s) => s.language);
  const label = t(language).i18nAdLabel;
  return (
    <View style={[styles.frame, { backgroundColor: x.adFrameBg, borderColor: x.adFrameBorder }]} accessible={false}>
      <View style={[styles.eyebrowRow, { flexDirection: row }]}>
        <Text maxFontSizeMultiplier={1.2} style={[PType.micro, { color: c.textMuted }]}>
          {label}
        </Text>
      </View>
      <View style={styles.slot}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', borderTopWidth: 1, borderBottomWidth: 1, paddingTop: 2, paddingBottom: 4, alignItems: 'center' },
  eyebrowRow: { alignSelf: 'stretch', paddingHorizontal: 14, paddingBottom: 2 },
  slot: { alignItems: 'center', justifyContent: 'center', width: '100%' },
});
