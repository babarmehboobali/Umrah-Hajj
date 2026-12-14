import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';

const C = PlatinumTheme.colors;

export interface SwipeAction {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  onPress: () => void;
}

/** 1.1.3 WhatsApp-style swipe actions on a chats-list row (start edge: pin/unread, end edge: archive). Long-press keeps the same actions for a11y. */
export function ChatRowSwipe({ start, end, children, disabled }: { start: SwipeAction[]; end: SwipeAction[]; children: React.ReactNode; disabled?: boolean }) {
  if (disabled) return <>{children}</>;
  const render = (actions: SwipeAction[]) => (_p: unknown, _t: unknown, m: SwipeableMethods) => (
    <View style={styles.actions}>
      {actions.map((a) => (
        <TouchableOpacity
          key={a.key}
          onPress={() => {
            m.close();
            a.onPress();
          }}
          style={[styles.btn, { backgroundColor: a.color }]}
          accessibilityRole="button"
          accessibilityLabel={a.label}
        >
          <Ionicons name={a.icon} size={22} color="#FFFFFF" />
          <Text style={styles.txt} numberOfLines={2} allowFontScaling maxFontSizeMultiplier={1.3}>
            {a.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
  return (
    <Swipeable friction={2} overshootFriction={8} renderLeftActions={start.length ? render(start) : undefined} renderRightActions={end.length ? render(end) : undefined}>
      {children}
    </Swipeable>
  );
}

export const SWIPE_COLORS = { pin: '#0369A1', unread: '#6D28D9', archive: '#475569', danger: C.danger };

const styles = StyleSheet.create({
  actions: { flexDirection: 'row' },
  btn: { width: 84, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, gap: 4 },
  txt: { color: '#FFFFFF', fontSize: 12, fontWeight: '700', textAlign: 'center' },
});
