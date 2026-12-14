import React, { useEffect } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@/components/ui/Icon';
import { PType, usePlatinum } from '@/theme/usePlatinum';
import { PlatinumDuration, useReducedMotionPref } from '@/theme/motion';
import { contrastRatio } from '@/theme/contrast';

/** direct = BLE / Wi-Fi Direct neighbour, hop = reached through the mesh, linked = another network (via BitChat…), offline = not heard recently. */
export type Presence = 'direct' | 'hop' | 'linked' | 'offline' | 'none';

export interface PresenceAvatarProps {
  name: string;
  size?: number;
  presence?: Presence;
  /** Photo; initials fallback keeps the existing per-member colour. */
  uri?: string;
  /** Background for the initials disc (existing avatarColor()). */
  fallbackColor?: string;
  isGroup?: boolean;
  /** Pulse the ring (direct links only; off when "reduce motion" is on). */
  pulse?: boolean;
  initials: string;
}

/** Avatar with a presence ring: emerald = direct, cyan = multi-hop, violet = linked network, slate = offline. */
/** Initials stay readable on any identity colour (and on Daylight's pale surfaces): white or dark ink, whichever contrasts more. */
function initialsInk(bg: string, fallback: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(bg)) return fallback;
  return contrastRatio('#FFFFFF', bg) >= contrastRatio('#0F172A', bg) ? '#FFFFFF' : '#0F172A';
}

export function PresenceAvatar({ name, size = 44, presence = 'none', uri, fallbackColor, isGroup, pulse = false, initials }: PresenceAvatarProps) {
  const { c, x } = usePlatinum();
  const reduced = useReducedMotionPref();
  const ring = { direct: x.presenceDirect, hop: x.presenceHop, linked: x.presenceLinked, offline: x.presenceOffline, none: 'transparent' }[presence];
  const ringed = presence !== 'none';
  const inner = ringed ? size - 8 : size;
  const p = useSharedValue(0);
  useEffect(() => {
    if (pulse && presence === 'direct' && !reduced) {
      p.value = withRepeat(withTiming(1, { duration: PlatinumDuration.presencePulse, easing: Easing.out(Easing.quad) }), -1, false);
    } else {
      cancelAnimation(p);
      p.value = 0;
    }
    return () => cancelAnimation(p);
  }, [pulse, presence, reduced, p]);
  const pulseStyle = useAnimatedStyle(() => ({ opacity: (1 - p.value) * 0.5, transform: [{ scale: 1 + p.value * 0.28 }] }));
  return (
    <View style={{ width: size, height: size }} accessible accessibilityLabel={name}>
      {pulse && presence === 'direct' && !reduced ? (
        <Animated.View pointerEvents="none" style={[styles.pulse, { width: size, height: size, borderRadius: size / 2, borderColor: ring }, pulseStyle]} />
      ) : null}
      <View style={[styles.ring, { width: size, height: size, borderRadius: size / 2, borderColor: ring, borderWidth: ringed ? 2 : 0 }]}>
        <View style={[styles.core, { width: inner, height: inner, borderRadius: inner / 2, backgroundColor: isGroup ? x.primarySoft : fallbackColor ?? c.surfaceElevated, borderColor: x.borderSubtle }]}>
          {uri && !isGroup ? (
            <Image source={{ uri }} style={{ width: inner, height: inner, borderRadius: inner / 2 }} />
          ) : isGroup ? (
            <Ionicons name="people" size={inner * 0.46} color={c.gold} />
          ) : (
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[size >= 52 ? PType.h2 : PType.title, { color: initialsInk(isGroup ? x.primarySoft : fallbackColor ?? c.surfaceElevated, c.textStrong), fontSize: Math.round(inner * 0.38), lineHeight: Math.round(inner * 0.5) }]}>
              {initials}
            </Text>
          )}
        </View>
      </View>
      {ringed ? <View style={[styles.dot, { backgroundColor: ring, borderColor: c.surface, width: Math.max(10, size * 0.24), height: Math.max(10, size * 0.24), borderRadius: size * 0.12 }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pulse: { position: 'absolute', borderWidth: 2 },
  ring: { alignItems: 'center', justifyContent: 'center' },
  core: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  dot: { position: 'absolute', bottom: 0, end: 0, borderWidth: 2 },
});
