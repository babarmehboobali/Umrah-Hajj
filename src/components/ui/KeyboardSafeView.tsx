import React, { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useKeyboardInset } from '@/hooks/useKeyboardInset';

export interface KeyboardSafeViewProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** True when an ancestor SafeAreaView already applies bottom safe-area inset (default true). */
  bottomInsetApplied?: boolean;
  /** Fixed bottom chrome below this view, e.g. bottom tab bar height (default 0). */
  bottomChromeHeight?: number;
  /** Disable keyboard avoidance (default false). */
  disabled?: boolean;
  /** Fired whenever keyboard visibility or resolved bottom inset changes. */
  onKeyboardChange?: (visible: boolean, inset: number) => void;
}

/**
 * Edge-to-edge-safe keyboard avoidance container for Android 15+ (targetSdk 35+,
 * where windowSoftInputMode="adjustResize" no longer resizes the window),
 * older Android (adjustResize shrink-guarded), and iOS (stack and modal).
 */
export function KeyboardSafeView({
  children,
  style,
  bottomInsetApplied = true,
  bottomChromeHeight = 0,
  disabled = false,
  onKeyboardChange,
}: KeyboardSafeViewProps) {
  const { keyboardInset, keyboardVisible, onContainerLayout } = useKeyboardInset({
    bottomInsetApplied,
    bottomChromeHeight,
    disabled,
  });

  useEffect(() => {
    onKeyboardChange?.(keyboardVisible, keyboardInset);
  }, [keyboardVisible, keyboardInset, onKeyboardChange]);

  return (
    <View
      style={[styles.flex, style, keyboardInset > 0 ? { paddingBottom: keyboardInset } : null]}
      onLayout={onContainerLayout}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
