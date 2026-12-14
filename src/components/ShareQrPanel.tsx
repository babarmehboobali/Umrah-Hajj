/**
 * §99 step 3, A24 (U069): Hajj port of the RoamMesh ShareQrPanel. A QR code a friend standing next to you can scan,
 * shown ON SCREEN (sharing a link alone is useless when the other phone has no internet or no app yet): the Google
 * Play link to this app, so a friend without it can install it with the phone camera. One QR plate at a time; the
 * window brightness is raised only while the hosting screen is in view (useQrBrightnessBoost).
 */
import React from 'react';
import { useIsFocused } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useQrBrightnessBoost } from '@/hooks/useQrBrightnessBoost';
import { useAppStore } from '@/store/useAppStore';
import { step3Strings } from '@/i18n/step3Strings';
import { PLAY_WEB_URL } from '@/features/review/reviewGate';

/** True while the screen that hosts this panel is focused (true when there is no navigator, e.g. in a preview). */
function useScreenInView(): boolean {
  try {
    return useIsFocused();
  } catch {
    return true;
  }
}

export function ShareQrPanel() {
  const language = useAppStore((s) => s.language);
  const s3 = step3Strings(language);
  useQrBrightnessBoost(useScreenInView());
  return (
    <View style={styles.wrap} testID="share-qr-panel">
      <View style={styles.box}>
        <View style={styles.plate} accessible accessibilityRole="image" accessibilityLabel={s3.qrInstallHint} testID="qr-plate-store">
          <QRCode value={PLAY_WEB_URL} size={190} backgroundColor="#FFFFFF" color="#000000" ecl="M" />
        </View>
        <Text style={styles.hint} allowFontScaling maxFontSizeMultiplier={1.7}>{s3.qrInstallHint}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, alignSelf: 'stretch' },
  box: { alignItems: 'center', gap: 8, padding: 16, borderRadius: 22, backgroundColor: PlatinumTheme.colors.surface, borderWidth: 1, borderColor: PlatinumTheme.colors.border, overflow: 'hidden' },
  // A white quiet zone around the code: camera apps need it, and it reads well on the dark platinum surface.
  plate: { padding: 14, backgroundColor: '#FFFFFF', borderRadius: 16 },
  hint: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
