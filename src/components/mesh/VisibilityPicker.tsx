import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { normalizeVisibility, type Visibility } from '@/features/privacy/visibility';

/** "Visible to others": three plain choices, one tap each. Used in Settings and in the first-launch notice. */
export function VisibilityPicker({ compact = false }: { compact?: boolean }) {
  const language = useAppStore((s) => s.language);
  const current = useAppStore((s) => normalizeVisibility(s.visibility));
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const C = PlatinumTheme.colors;
  const align = rtl ? 'right' : 'left';
  const options: { value: Visibility; title: string; desc: string }[] = [
    { value: 'everyone', title: strings.visEveryone, desc: strings.visEveryoneDesc },
    { value: 'friends', title: strings.visFriends, desc: strings.visFriendsDesc },
    { value: 'hidden', title: strings.visHidden, desc: strings.visHiddenDesc },
  ];
  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" style={[styles.title, { color: C.textPrimary, textAlign: align }]}>{strings.visTitle}</Text>
      {options.map((o) => {
        const on = current === o.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${o.title}. ${o.desc}`}
            onPress={() => useAppStore.getState().setVisibility(o.value)}
            style={[styles.row, rtl && styles.reverse, { borderColor: on ? C.gold : C.border }]}
          >
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? C.gold : C.textMuted} />
            <View style={styles.flex}>
              <Text style={[styles.rowTitle, { color: C.textPrimary, textAlign: align }]}>{o.title}</Text>
              {compact && !on ? null : <Text style={[styles.desc, { color: C.textSecondary, textAlign: align }]}>{o.desc}</Text>}
            </View>
          </Pressable>
        );
      })}
      <Text style={[styles.desc, { color: C.textMuted, textAlign: align }]}>{strings.visSosNote}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  title: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  reverse: { flexDirection: 'row-reverse' },
  flex: { flex: 1, flexShrink: 1, gap: 2 },
  rowTitle: { fontSize: 14, fontWeight: '600' },
  desc: { fontSize: 12 },
});
