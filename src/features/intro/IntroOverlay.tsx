/**
 * v11.3.0 animated intro (≈1.2 s, tap to skip): Makkah → Madinah crossfade, one faint geometric star, and the
 * SmartPath Apps wordmark. Runs once per cold start on top of the app (the app is already mounted underneath,
 * so nothing waits on it). Photos: see CREDITS.md and Settings › About › Image credits.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { INTRO, shouldShowIntro } from './introTimeline';

let shownThisProcess = false;
const SAND = '#E8D6B0';

export function IntroOverlay({ launchedForSos = false }: { launchedForSos?: boolean }) {
  const [visible, setVisible] = useState(() => shouldShowIntro({ reduceMotion: false, alreadyShown: shownThisProcess, launchedForSos }));
  const madinah = useRef(new Animated.Value(0)).current;
  const whole = useRef(new Animated.Value(1)).current;
  const lift = useRef(new Animated.Value(8)).current;

  useEffect(() => {
    if (!visible) return;
    shownThisProcess = true;
    let cancelled = false;
    let anim: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return;
        if (reduce) {
          setVisible(false);
          return;
        }
        anim = Animated.parallel([
          Animated.timing(lift, { toValue: 0, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.sequence([
            Animated.delay(INTRO.crossfadeStart),
            Animated.timing(madinah, { toValue: 1, duration: INTRO.crossfadeMs, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
            Animated.delay(INTRO.fadeOutStart - INTRO.crossfadeStart - INTRO.crossfadeMs),
            Animated.timing(whole, { toValue: 0, duration: INTRO.fadeOutMs, easing: Easing.in(Easing.quad), useNativeDriver: true }),
          ]),
        ]);
        anim.start(({ finished }) => {
          if (finished && !cancelled) setVisible(false);
        });
      });
    return () => {
      cancelled = true;
      anim?.stop();
    };
  }, [visible, madinah, whole, lift]);

  const language = useAppStore((st) => st.language);
  const skipLabel = t(language).introSkip;
  if (!visible) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { opacity: whole }]} pointerEvents="box-only">
      <Pressable style={StyleSheet.absoluteFill} onPress={() => setVisible(false)} accessibilityRole="button" accessibilityLabel={skipLabel}>
        <Image source={require('../../../assets/intro/intro-makkah.webp')} style={styles.photo} resizeMode="cover" fadeDuration={0} />
        <Animated.Image
          source={require('../../../assets/intro/intro-madinah.webp')}
          style={[styles.photo, { opacity: madinah }]}
          resizeMode="cover"
          fadeDuration={0}
        />
        <View style={styles.scrim} />
        <Animated.View style={[styles.brand, { transform: [{ translateY: lift }] }]}>
          <Image source={require('../../../assets/launch-branding/splash-icon.png')}
            resizeMode="contain" style={{ width: 72, height: 72 }} accessible={false} />
          <Text style={styles.title} maxFontSizeMultiplier={1.4}>
            Hajj & Umrah{'\n'}Offline Chat
          </Text>
          <View style={styles.rule} />
          <View style={styles.wordmarkRow}>
            <Image source={require('../../../assets/brand/smartpath-mark-sand.png')} style={styles.mark} />
            <Text style={styles.wordmark} maxFontSizeMultiplier={1.4}>SmartPath Apps</Text>
          </View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 1000, elevation: 1000, backgroundColor: '#0F1A16' },
  photo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
  // Solid, partial scrim (no gradient) — keeps the photo visible and the type readable.
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '42%', backgroundColor: 'rgba(10, 18, 15, 0.72)' },
  brand: { position: 'absolute', left: 28, right: 28, bottom: 56, alignItems: 'flex-start', gap: 12 },
  title: { color: '#F7F2E8', fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.3 },
  rule: { width: 40, height: 2, backgroundColor: SAND, opacity: 0.8 },
  wordmarkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mark: { width: 18, height: 18 },
  wordmark: { color: SAND, fontSize: 14, fontWeight: '600', letterSpacing: 0.4 },
});
