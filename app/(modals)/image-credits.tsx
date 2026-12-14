/** v11.3.0 Settings › About › Image credits. */
import React from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage, t } from '@/i18n/translations';
import { IMAGE_CREDITS } from '@/features/intro/imageCredits';

const C = PlatinumTheme.colors;

export default function ImageCreditsScreen() {
  const language = useAppStore((s) => s.language);
  const s = t(language);
  const rtl = isRtlLanguage(language);
  const align = { textAlign: rtl ? ('right' as const) : ('left' as const) };
  return (
    <SafeAreaView style={styles.safe}>
      <View style={[styles.head, rtl && styles.rowRtl]}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel={s.commonBack}>
          <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={C.textPrimary} />
        </Pressable>
        <Text style={[styles.title, align]}>{s.imageCreditsTitle}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={[styles.intro, align]}>{s.imageCreditsBody}</Text>
        {IMAGE_CREDITS.map((c) => (
          <View key={c.id} style={styles.item}>
            <Text style={[styles.work, align]}>{c.title}</Text>
            <Text style={[styles.meta, align]}>{c.author}</Text>
            <Pressable onPress={() => void Linking.openURL(c.licenseUrl)} accessibilityRole="link" style={styles.linkRow}>
              <Text style={[styles.link, align]}>{c.license}</Text>
            </Pressable>
            <Pressable onPress={() => void Linking.openURL(c.sourceUrl)} accessibilityRole="link" style={styles.linkRow}>
              <Text style={[styles.link, align]} numberOfLines={2}>{c.sourceUrl.replace('https://', '')}</Text>
            </Pressable>
            <Text style={[styles.meta, align]}>{c.changes}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 4 },
  rowRtl: { flexDirection: 'row-reverse' },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { ...PlatinumTheme.typography.title, color: C.textPrimary, flex: 1 },
  body: { padding: 20, gap: 20 },
  intro: { ...PlatinumTheme.typography.body, color: C.textSecondary },
  item: { gap: 4, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  work: { ...PlatinumTheme.typography.bodyLarge, color: C.textPrimary, fontWeight: '600' },
  meta: { ...PlatinumTheme.typography.body, color: C.textMuted },
  linkRow: { minHeight: 44, justifyContent: 'center' },
  link: { ...PlatinumTheme.typography.body, color: C.gold, textDecorationLine: 'underline' },
});
