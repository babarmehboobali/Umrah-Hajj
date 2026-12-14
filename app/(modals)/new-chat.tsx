import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { NearbyPeopleList } from '@/components/NearbyPeopleList';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage, t } from '@/i18n/translations';
import { ui140 } from '@/i18n/ui140';

const C = PlatinumTheme.colors;

/** 1.4.0 / 11.9.0: "People nearby" — add anyone around you as a friend, then message them. No group, no QR. */
function NewChatInner() {
  const language = useAppStore((s) => s.language);
  const u = ui140(language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={[styles.header, rtl && styles.rowRev]}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel={strings.close}>
          <Ionicons name={rtl ? 'arrow-forward' : 'arrow-back'} size={24} color={C.textPrimary} />
        </Pressable>
        <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} accessibilityRole="header">{u.nearbyPeople}</Text>
        <Pressable onPress={() => router.push('/(modals)/friends' as never)} style={styles.back} accessibilityRole="button" accessibilityLabel={u.friends}>
          <Ionicons name="people-outline" size={22} color={C.gold} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <NearbyPeopleList />
      </ScrollView>
    </SafeAreaView>
  );
}

export default function NewChatModal() {
  return <NewChatInner />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 8 },
  rowRev: { flexDirection: 'row-reverse' },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: C.textPrimary, fontSize: 20, fontWeight: '700' },
  body: { padding: 16, paddingBottom: 40 },
});
