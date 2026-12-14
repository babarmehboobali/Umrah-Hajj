import React, { useRef } from 'react';
import { Animated, I18nManager, PanResponder, StyleSheet, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { PlatinumTheme } from '@/theme/platinumTheme';

const TRIGGER_PX = 56;

export const SwipeableMessageRow: React.FC<{
  disabled?: boolean;
  onReply: () => void;
  /** 1.4.0: which edge the bubble hugs. The row fills the line so the bubble's % max-width resolves against the full width (was crushed to a few characters wide). */
  side?: 'start' | 'end';
  children: React.ReactNode;
}> = ({ disabled = false, onReply, side, children }) => {
  const translateX = useRef(new Animated.Value(0)).current;
  const triggeredRef = useRef(false);

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) => {
        if (disabled) return false;
        const along = I18nManager.isRTL ? -gesture.dx : gesture.dx;
        return Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6 && along > 0;
      },
      onPanResponderMove: (_evt, gesture) => {
        const along = I18nManager.isRTL ? -gesture.dx : gesture.dx;
        const clamped = Math.max(0, Math.min(82, along));
        translateX.setValue(I18nManager.isRTL ? -clamped : clamped);
        if (clamped >= TRIGGER_PX && !triggeredRef.current) {
          triggeredRef.current = true;
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        } else if (clamped < TRIGGER_PX && triggeredRef.current) {
          triggeredRef.current = false;
        }
      },
      onPanResponderRelease: (_evt, gesture) => {
        const along = I18nManager.isRTL ? -gesture.dx : gesture.dx;
        const shouldTrigger = along >= TRIGGER_PX || triggeredRef.current;
        triggeredRef.current = false;
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
          bounciness: 6,
        }).start();
        if (shouldTrigger) {
          onReply();
        }
      },
      onPanResponderTerminate: () => {
        triggeredRef.current = false;
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const iconOpacity = translateX.interpolate({
    inputRange: [0, 24, TRIGGER_PX],
    outputRange: [0, 0.4, 1],
    extrapolate: 'clamp',
  });

  return (
    <View style={[styles.wrap, side ? styles.fill : null]} {...panResponder.panHandlers}>
      <Animated.View style={[styles.replyBadge, { opacity: iconOpacity }]}>
        <Ionicons name="arrow-undo" size={18} color={PlatinumTheme.colors.cyan} />
      </Animated.View>
      <Animated.View style={[{ transform: [{ translateX }] }, side ? { alignItems: side === 'end' ? 'flex-end' : 'flex-start' } : null]}>{children}</Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  fill: { flex: 1, flexShrink: 1 },
  replyBadge: {
    position: 'absolute',
    left: I18nManager.isRTL ? undefined : 14,
    right: I18nManager.isRTL ? 14 : undefined,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
