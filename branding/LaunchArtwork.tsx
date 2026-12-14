import React from 'react';
import { ActivityIndicator, Image, StyleSheet, View, useWindowDimensions } from 'react-native';
// Static assets resolved by Metro. This component does not control splash-screen timing.
const HERO = require('../assets/launch-branding/launch-hero.png');
const MARK = require('../assets/launch-branding/splash-icon.png');
const HERO_RATIO = 878 / 1024;
const SCENE_RATIO = 0 / 1024;
const BG = '#031B40';
export type LaunchArtworkProps = {
  /** Localized accessibility label supplied by the app. */
  label: string;
  /** True only while the app's real existing startup work is pending. */
  busy?: boolean;
  /** Opt in to the English artwork; otherwise use the language-independent emblem. */
  showEnglishArtwork?: boolean;
};

export function LaunchArtwork({ label, busy = false, showEnglishArtwork = false }: LaunchArtworkProps) {
  const { width, height } = useWindowDimensions();
  const ratio = showEnglishArtwork ? HERO_RATIO + SCENE_RATIO : 1;
  const artWidth = Math.max(1, Math.min(width - 24, (height - (busy ? 112 : 64)) / ratio, 680));
  return (
    <View style={styles.root}>
      <Image source={showEnglishArtwork ? HERO : MARK} resizeMode="contain"
        accessibilityLabel={label} accessible={true}
        style={{ width: artWidth, height: artWidth * (showEnglishArtwork ? HERO_RATIO : 1) }} />
      {busy ? <ActivityIndicator accessibilityLabel={label} color="#00D6A4" size="small" style={styles.activity} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: BG },
  activity: { marginTop: 16 },
});
