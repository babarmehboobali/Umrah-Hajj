import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { AppType, usePlatinum } from '@/theme/usePlatinum';

export interface PlatinumListRowProps {
  title: string;
  subtitle?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  badge?: React.ReactNode;
  showChevron?: boolean;
  divider?: boolean;
  danger?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  /** Optional accessibility hint / value and test id (additive; existing rows are unchanged). */
  accessibilityHint?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Flat list row on a hairline divider (min 56 dp, 64 in elderly mode); titles wrap instead of clipping Arabic / Urdu. */
export function PlatinumListRow({ title, subtitle, leading, trailing, badge, showChevron = false, divider = true, danger = false, onPress, onLongPress, accessibilityLabel, accessibilityHint, testID, style }: PlatinumListRowProps) {
  const { c, x, row, align, rtl, elderly } = usePlatinum();
  const content = (
    <>
      {leading ? <View style={styles.leading}>{leading}</View> : null}
      <View style={styles.body}>
        <View style={[styles.titleRow, { flexDirection: row }]}>
          <Text allowFontScaling style={[AppType.title, { color: danger ? x.dangerText : c.textPrimary, textAlign: align, flexShrink: 1 }]}>
            {title}
          </Text>
          {badge}
        </View>
        {subtitle ? (
          <Text allowFontScaling style={[AppType.caption, { color: c.textSecondary, textAlign: align }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      {showChevron ? <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={c.textMuted} /> : null}
    </>
  );
  const base: ViewStyle = { flexDirection: row, minHeight: elderly ? 72 : 64, borderBottomWidth: divider ? StyleSheet.hairlineWidth : 0, borderBottomColor: x.borderSubtle };
  if (!onPress) return <View testID={testID} style={[styles.row, base, style]}>{content}</View>;
  return (
    <Pressable testID={testID} onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title} accessibilityHint={accessibilityHint} style={({ pressed }) => [styles.row, base, pressed && { backgroundColor: x.surfacePressed }, style]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 4 },
  leading: { justifyContent: 'center' },
  body: { flex: 1, minWidth: 0, gap: 4 },
  titleRow: { alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  trailing: { justifyContent: 'center' },
});
