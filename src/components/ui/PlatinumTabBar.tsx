import React, { useContext } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomTabBarHeightCallbackContext, type BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PType, usePlatinum } from '@/theme/usePlatinum';
import * as Haptics from '@/utils/haptics';

/** A stable navigation rail. Labels wrap and the rail grows with system text size. */
export function PlatinumTabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { c, x, row, minTap } = usePlatinum();
  const insets = useSafeAreaInsets();
  const onHeightChange = useContext(BottomTabBarHeightCallbackContext);
  const visible = state.routes.filter((route) => {
    const options = descriptors[route.key]?.options as { href?: string | null; hidden?: boolean } | undefined;
    return !!options && options.hidden !== true && options.href !== null;
  });
  const activeKey = state.routes[state.index]?.key;
  return (
    <View onLayout={(event) => onHeightChange?.(event.nativeEvent.layout.height)} style={[styles.outer, { paddingBottom: Math.max(insets.bottom, 8), backgroundColor: c.surface, borderTopColor: c.border }]}>
      <View style={[styles.track, { flexDirection: row }]}>
        {visible.map((route) => {
          const { options } = descriptors[route.key]!;
          const focused = route.key === activeKey;
          const label = typeof options.title === 'string' ? options.title : route.name;
          const emergency = route.name === 'radar';
          const color = emergency ? x.dangerText : focused ? c.gold : c.textSecondary;
          const onPress = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
              navigateToTab(route.key);
            }
          };
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
              accessibilityRole="tab"
              accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
              accessibilityState={{ selected: focused }}
              testID={`tab-${route.name}`}
              style={({ pressed }) => [styles.tab, { minHeight: Math.max(64, minTap), backgroundColor: pressed ? x.surfacePressed : 'transparent' }]}
            >
              <View style={[styles.iconSlot, { backgroundColor: focused ? emergency ? c.dangerSoft : x.primarySoft : 'transparent' }]}>
                {options.tabBarIcon?.({ focused, color, size: 23 })}
              </View>
              <Text allowFontScaling style={[PType.label, styles.label, { color }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 4, paddingHorizontal: 4 },
  track: { alignItems: 'stretch' },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'flex-start', paddingVertical: 5, paddingHorizontal: 2, gap: 4, borderRadius: 14 },
  iconSlot: { minWidth: 48, minHeight: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  label: { textAlign: 'center', alignSelf: 'stretch', fontSize: 12, lineHeight: 17, letterSpacing: 0 },
});
