import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePressScale } from '@/theme/motion';
import { PType, usePlatinum } from '@/theme/usePlatinum';
import { RADIUS } from '@/theme/platinumTokens';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'platinum';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface PlatinumButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: React.ReactNode;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Platinum button: 48 dp minimum (56 in elderly mode), spring press feedback, labels wrap with system text size. */
export function PlatinumButton({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  disabled = false,
  loading = false,
  fullWidth = false,
  accessibilityLabel,
  accessibilityHint,
  style,
}: PlatinumButtonProps) {
  const { c, x, row, minTap } = usePlatinum();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.975);
  const off = disabled || loading;
  const minHeight = Math.max(size === 'lg' ? 56 : size === 'sm' ? 48 : 52, minTap);
  const pal = {
    primary: { bg: c.gold, border: c.gold, text: c.inkOnGold },
    platinum: { bg: x.platinum, border: x.platinum, text: c.bg },
    secondary: { bg: c.surfaceElevated, border: x.borderStrong, text: c.textPrimary },
    ghost: { bg: 'transparent', border: 'transparent', text: c.gold },
    danger: { bg: c.danger, border: c.danger, text: c.inkOnDanger },
  }[variant];
  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy: loading }}
      style={[
        styles.base,
        {
          minHeight,
          borderRadius: size === 'sm' ? RADIUS.sm : RADIUS.md,
          backgroundColor: off ? c.surfaceElevated : pal.bg,
          borderColor: off ? x.borderSubtle : pal.border,
          alignSelf: fullWidth ? 'stretch' : 'auto',
        },
        animatedStyle,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={off ? c.textMuted : pal.text} />
      ) : (
        <View style={[styles.inner, { flexDirection: row }]}>
          {icon ? <View style={styles.iconSlot}>{icon}</View> : null}
          <Text
            allowFontScaling
            style={[size === 'sm' ? PType.label : PType.title, { color: off ? c.textMuted : pal.text, textAlign: 'center', flexShrink: 1 }]}
          >
            {label}
          </Text>
        </View>
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: { borderWidth: 1, paddingHorizontal: 18, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  inner: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  iconSlot: { alignItems: 'center', justifyContent: 'center' },
});
