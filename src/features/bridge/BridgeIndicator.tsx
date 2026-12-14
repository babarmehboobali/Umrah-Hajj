/** v11.3.0: small "via internet bridge" chip, shown only while the bridge is online or members are reached through it. */
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { PlatinumTheme } from '@/theme/platinumTheme';

export function BridgeIndicator() {
  const online = useMeshLinkStore((s) => s.bridgeStats?.status === 'online');
  const viaBridge = useMeshLinkStore((s) => {
    const now = Date.now();
    let n = 0;
    for (const m of Object.values(s.members)) if (m.transport === 'internet' && now - m.lastHeardMs < 120_000) n++;
    return n;
  });
  const language = useAppStore((s) => s.language);
  if (!online && viaBridge === 0) return null;
  const s = t(language);
  const text = viaBridge > 0 ? s.bridgeViaCount.replace('{n}', String(viaBridge)) : s.bridgeOnline;
  return (
    <Pressable onPress={() => router.push('/(modals)/connection-status')} style={styles.chip} accessibilityRole="button" accessibilityLabel={text}>
      <Ionicons name="cloud-done-outline" size={16} color={PlatinumTheme.colors.cyan} />
      <Text style={styles.txt} numberOfLines={1} maxFontSizeMultiplier={1.5}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  txt: { color: PlatinumTheme.colors.cyan, fontSize: 13, fontWeight: '500' },
});
