import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { PType, usePlatinum } from '@/theme/usePlatinum';

export type PlatinumBadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'linked' | 'platinum';

export interface PlatinumBadgeProps {
  label: string;
  tone?: PlatinumBadgeTone;
  /** Monospace for telemetry such as "2 HOPS", "14 m", "1122". */
  mono?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Pill badge. `linked` = one consistent colour (violet) for every linked-network label ("via BitChat", Nostr, bridges). */
export function PlatinumBadge({ label, tone = 'neutral', mono = false, icon, style }: PlatinumBadgeProps) {
  const { c, x, row } = usePlatinum();
  const pal = {
    neutral: { bg: c.surfaceElevated, fg: c.textSecondary, bd: x.borderSubtle },
    primary: { bg: x.primarySoft, fg: c.gold, bd: x.primarySoft },
    success: { bg: x.successSoft, fg: c.emerald, bd: x.successSoft },
    warning: { bg: x.warningSoft, fg: c.amber, bd: x.warningSoft },
    danger: { bg: c.dangerSoft, fg: x.dangerText, bd: c.dangerSoft },
    linked: { bg: hexSoft(x.presenceLinked), fg: x.presenceLinked, bd: hexSoft(x.presenceLinked) },
    platinum: { bg: x.platinumSoft, fg: x.platinum, bd: x.platinumSoft },
  }[tone];
  return (
    <View style={[styles.wrap, { backgroundColor: pal.bg, borderColor: pal.bd, flexDirection: row }, style]}>
      {icon}
      <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={[mono ? PType.mono : PType.label, { color: pal.fg, fontSize: 11 }]}>
        {label}
      </Text>
    </View>
  );
}

function hexSoft(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0.16)`;
}

const styles = StyleSheet.create({
  wrap: { minHeight: 24, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 5, alignSelf: 'flex-start' },
});
