import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumButton } from '@/components/ui/PlatinumButton';
import { GirihBackdrop } from '@/features/intro/GirihBackdrop';
import { AppType, usePlatinum } from '@/theme/usePlatinum';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export interface PlatinumEmptyStateProps {
  icon: IconName;
  title: string;
  body?: string;
  ctaLabel?: string;
  onCta?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** Bordered icon orb over a faint mesh texture, one primary and an optional secondary action. */
export function PlatinumEmptyState({ icon, title, body, ctaLabel, onCta, secondaryLabel, onSecondary, style }: PlatinumEmptyStateProps) {
  const { c, x } = usePlatinum();
  return (
    <View style={[styles.wrap, style]}>
      <View style={[styles.orb, { backgroundColor: x.primarySoft, borderColor: x.borderStrong }]}>
        <Ionicons name={icon} size={30} color={c.gold} />
      </View>
      <Text allowFontScaling style={[AppType.h2, { color: c.textPrimary, textAlign: 'center' }]}>
        {title}
      </Text>
      {body ? (
        <Text allowFontScaling style={[AppType.body, { color: c.textSecondary, textAlign: 'center', maxWidth: 320 }]}>
          {body}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {ctaLabel && onCta ? <PlatinumButton label={ctaLabel} onPress={onCta} fullWidth /> : null}
        {secondaryLabel && onSecondary ? <PlatinumButton label={secondaryLabel} onPress={onSecondary} variant="ghost" fullWidth /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 12, paddingVertical: 32, paddingHorizontal: 24, overflow: 'hidden' },
  orb: { width: 76, height: 76, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  actions: { alignSelf: 'stretch', gap: 8, marginTop: 8, maxWidth: 360, width: '100%' },
});
