/**
 * v11.2.0 / v11.3.0 Call button. With `memberId` it is ALWAYS shown and opens the call flow
 * (in-app call first, phone call second, walkie / voice note when only Bluetooth reaches them).
 * Without `memberId` it is the old tel:-only button (hidden when there is no valid number).
 */
import React, { memo, useCallback } from 'react';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { callNumber, isValidE164 } from '@/engines/PhoneCall';
import { startCallFlow } from '@/features/call/callActions';
import { PlatinumTheme } from '@/theme/platinumTheme';

interface Props {
  memberId?: number;
  phone?: string | null;
  name: string;
  /** 'lg' = elderly / full width, 'md' = list rows, 'icon' = round 48dp (headers). */
  size?: 'md' | 'lg' | 'icon';
  label?: string;
}

function CallButtonImpl({ memberId, phone, name, size = 'md', label }: Props) {
  const language = useAppStore((s) => s.language);
  const tr = t(language);
  const validPhone = phone && isValidE164(phone) ? phone : null;
  const onPress = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    if (memberId !== undefined) {
      void startCallFlow(memberId, name, validPhone);
      return;
    }
    if (!validPhone) return;
    void callNumber(validPhone).then((ok) => {
      if (!ok) Alert.alert(tr.callLabel, tr.callFailed);
    });
  }, [memberId, name, validPhone, tr]);
  if (memberId === undefined && !validPhone) return null;
  if (size === 'icon') {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={tr.callMemberA11y.replace('{name}', name)}
      >
        <Ionicons name="call-outline" size={22} color={PlatinumTheme.colors.textPrimary} />
      </Pressable>
    );
  }
  const lg = size === 'lg';
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.btn, lg && styles.lg, pressed && styles.pressed]}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={tr.callMemberA11y.replace('{name}', name)}
      accessibilityHint={validPhone ?? undefined}
    >
      <Ionicons name="call" size={lg ? 28 : 20} color={PlatinumTheme.colors.inkOnGold} />
      <Text style={[styles.txt, lg && styles.lgTxt]} numberOfLines={1} maxFontSizeMultiplier={1.6}>
        {label ?? tr.callLabel}
      </Text>
    </Pressable>
  );
}

export const CallButton = memo(CallButtonImpl);

const styles = StyleSheet.create({
  btn: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: PlatinumTheme.colors.emerald,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  icon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  lg: { minHeight: 64, borderRadius: 32, paddingHorizontal: 24 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.97 }] },
  txt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 16 },
  lgTxt: { fontSize: 22 },
});
