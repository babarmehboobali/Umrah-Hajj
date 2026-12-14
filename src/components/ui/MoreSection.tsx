/**
 * v11.2.0 declutter: secondary actions live under one calm "More" row so each screen shows ~5 primary actions.
 * Nothing is removed — everything stays one tap away. Open state is remembered per screen for the session.
 */
import React, { useState } from 'react';
import { LayoutAnimation, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';

const openBySection = new Map<string, boolean>();

export interface MoreSectionProps {
  /** Stable id (e.g. 'radar') so the open state survives tab switches. */
  id: string;
  moreLabel: string;
  lessLabel: string;
  rtl?: boolean;
  children: React.ReactNode;
}

export function MoreSection({ id, moreLabel, lessLabel, rtl = false, children }: MoreSectionProps) {
  const [open, setOpen] = useState(() => openBySection.get(id) ?? true); // v11.4.1: expanded by default so no feature hides behind "More" (user t259u). Collapse still available.
  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    const next = !open;
    openBySection.set(id, next);
    setOpen(next);
  };
  return (
    <View style={styles.wrap}>
      <TouchableOpacity
        style={[styles.row, rtl && styles.rowReverse]}
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={open ? lessLabel : moreLabel}
      >
        <Text style={styles.label} allowFontScaling maxFontSizeMultiplier={1.8}>
          {open ? lessLabel : moreLabel}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={PlatinumTheme.colors.textSecondary} />
      </TouchableOpacity>
      {open ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: PlatinumTheme.colors.border,
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
  },
  rowReverse: { flexDirection: 'row-reverse' },
  label: {
    color: PlatinumTheme.colors.textSecondary,
    fontSize: 16,
    fontWeight: '600',
  },
  body: { gap: 16, paddingTop: 8 },
});
