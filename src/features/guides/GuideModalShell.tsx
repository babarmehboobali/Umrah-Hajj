import React from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { FLOATING_BACK_EDGE, FLOATING_BACK_SIZE, FloatingBackContext } from '@/components/statusBannerLayout';

/**
 * Floating back control for tab screens presented as a modal. It lines up with the StatusBanner chip (top inset + 4),
 * and FloatingBackContext makes the banner keep that corner free so the button never covers the chip text.
 */
export function GuideModalShell({
  children,
  testID,
}: {
  children: React.ReactNode;
  testID?: string;
}) {
  const insets = useSafeAreaInsets();
  const language = useAppStore((s) => s.language);
  const rtl = isRtlLanguage(language);
  const strings = t(language);
  return (
    <View style={styles.fill} testID={testID}>
      <TouchableOpacity
        onPress={() => router.back()}
        style={[styles.back, { top: insets.top + 4, [rtl ? 'right' : 'left']: FLOATING_BACK_EDGE }]}
        testID="guide-route-back"
        accessibilityRole="button"
        accessibilityLabel={strings.duasBack}
        hitSlop={8}
      >
        <Ionicons name={rtl ? 'arrow-forward' : 'arrow-back'} size={22} color={PlatinumTheme.colors.textStrong} />
      </TouchableOpacity>
      <FloatingBackContext.Provider value>
        <View style={styles.fill}>{children}</View>
      </FloatingBackContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  back: {
    position: 'absolute',
    zIndex: 80,
    width: FLOATING_BACK_SIZE,
    height: FLOATING_BACK_SIZE,
    borderRadius: FLOATING_BACK_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: PlatinumTheme.colors.border,
  },
});
