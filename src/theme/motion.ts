import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { Easing, withSpring, withTiming } from 'react-native-reanimated';

export const MotionDuration = {
  fast: 150,
  normal: 220,
  slow: 320,
} as const;

export const MotionEasing = {
  standard: Easing.out(Easing.cubic),
  decelerate: Easing.bezier(0.16, 1, 0.3, 1),
  linear: Easing.linear,
} as const;

export const MotionSpring = {
  gentle: {
    damping: 20,
    stiffness: 220,
    mass: 0.9,
  },
} as const;

export function shouldAnimate(reduceMotion: boolean): boolean {
  return !reduceMotion;
}

export function timedValue(target: number, reduceMotion: boolean, durationMs: number = MotionDuration.normal): number {
  if (reduceMotion) return target;
  return withTiming(target, { duration: durationMs, easing: MotionEasing.standard });
}

export function springValue(target: number, reduceMotion: boolean): number {
  if (reduceMotion) return target;
  return withSpring(target, MotionSpring.gentle);
}

export function useReducedMotionPref(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduced(Boolean(enabled));
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      if (active) setReduced(Boolean(enabled));
    });

    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  return reduced;
}

// ── 1.1.3 Platinum motion tokens (additive; the legacy MotionDuration / MotionSpring above are unchanged) ──
import { useSharedValue, useAnimatedStyle } from 'react-native-reanimated';

export const PlatinumDuration = {
  instant: 90,
  fast: 160,
  normal: 240,
  slow: 360,
  radarSweep: 3400,
  presencePulse: 2200,
} as const;

export const PlatinumSpring = {
  tactile: { damping: 18, stiffness: 320, mass: 0.7 },
  sheet: { damping: 24, stiffness: 260, mass: 0.85 },
  tabPill: { damping: 20, stiffness: 280, mass: 0.75 },
} as const;

/** Press feedback: scale to `scaleTo` in 90 ms, spring back. No movement when "reduce motion" is on. */
export function usePressScale(scaleTo = 0.975) {
  const scale = useSharedValue(1);
  const reduced = useReducedMotionPref();
  const onPressIn = () => {
    if (reduced) return;
    scale.value = withTiming(scaleTo, { duration: PlatinumDuration.instant });
  };
  const onPressOut = () => {
    if (reduced) return;
    scale.value = withSpring(1, PlatinumSpring.tactile);
  };
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return { animatedStyle, onPressIn, onPressOut };
}
