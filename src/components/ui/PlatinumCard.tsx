import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { platinumShadow, usePlatinum } from '@/theme/usePlatinum';
import { RADIUS } from '@/theme/platinumTokens';

export type CardTone = 'default' | 'elevated' | 'accent' | 'danger' | 'glass';

export interface PlatinumCardProps {
  children: React.ReactNode;
  tone?: CardTone;
  onPress?: () => void;
  accessibilityLabel?: string;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Calm, readable surfaces with a consistent inset and accessible press target. */
export function PlatinumCard({ children, tone = 'default', onPress, accessibilityLabel, padded = true, style }: PlatinumCardProps) {
  const { c, x, minTap } = usePlatinum();
  const bg = tone === 'elevated' ? c.surfaceElevated : tone === 'glass' ? x.surfaceGlass : tone === 'danger' ? c.dangerSoft : tone === 'accent' ? x.primarySoft : c.surface;
  const border = tone === 'danger' ? c.danger : tone === 'accent' ? c.gold : x.borderSubtle;
  const card: ViewStyle = {
    backgroundColor: bg,
    borderColor: border,
    borderRadius: RADIUS.lg,
    padding: padded ? 18 : 0,
    minHeight: onPress ? minTap : undefined,
    ...(tone === 'elevated' ? platinumShadow('card') : null),
  };
  const body = (
    <>
      {children}
    </>
  );
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={({ pressed }) => [styles.card, card, pressed && { backgroundColor: x.surfacePressed }, style]}>
        {body}
      </Pressable>
    );
  }
  return <View style={[styles.card, card, style]}>{body}</View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, overflow: 'hidden', gap: 12 },
  specular: { position: 'absolute', top: 0, start: 16, end: 16, height: StyleSheet.hairlineWidth },
});
