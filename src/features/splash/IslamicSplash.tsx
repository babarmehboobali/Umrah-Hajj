/**
 * v11.4.1 (user t260u): a calm Islamic splash shown on every cold start and on resume after a quiet gap.
 * Kaaba mark + 8-point star over a deep emerald field; tap anywhere to skip; auto-dismisses in ~1.2–1.8 s.
 * It is mounted *inside* AppRuntime, so an SOS overlay (rendered above it) is never blocked — and the
 * controller never raises it while an SOS is pending (see splashPolicy + useIslamicSplash).
 */
import React, { useEffect, useRef } from 'react';
import { Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { GeometricStar } from '@/features/intro/GeometricStar';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { clampSplashMs } from './splashPolicy';

export function IslamicSplash({
  title,
  subtitle,
  dwellMs = 1500,
  onDone,
}: {
  title: string;
  subtitle?: string;
  dwellMs?: number;
  onDone: () => void;
}) {
  const fade = useRef(new Animated.Value(0)).current;
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => onDone());
  };
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 260, useNativeDriver: true }).start();
    const t = setTimeout(finish, clampSplashMs(dwellMs));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.wrap, { opacity: fade }]} pointerEvents="auto">
      <Pressable style={StyleSheet.absoluteFill} onPress={finish} accessibilityRole="button" accessibilityLabel={title} />
      <View style={styles.starBack} pointerEvents="none">
        <GeometricStar size={260} color={PlatinumTheme.colors.gold} opacity={0.08} strokeWidth={1.2} />
      </View>
      <View style={styles.center} pointerEvents="none">
        <Image source={require('../../../assets/launch-branding/splash-icon.png')}
          resizeMode="contain" style={{ width: 96, height: 96 }} accessible={false} />
        <Text style={styles.title} allowFontScaling maxFontSizeMultiplier={1.4}>{title}</Text>
        {subtitle ? <Text style={styles.sub} allowFontScaling maxFontSizeMultiplier={1.4}>{subtitle}</Text> : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: '#031B40', alignItems: 'center', justifyContent: 'center', zIndex: 50 },
  starBack: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', gap: 14 },
  title: { color: '#FFFFFF', fontSize: 22, fontWeight: '700', letterSpacing: 0.3 },
  sub: { color: PlatinumTheme.colors.gold, fontSize: 14, fontWeight: '600', opacity: 0.9 },
});
