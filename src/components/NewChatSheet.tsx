import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { hexA } from '@/theme/themes';
import { useAppStore } from '@/store/useAppStore';
import { isRtlLanguage, t } from '@/i18n/translations';
import { ui140 } from '@/i18n/ui140';

const C = PlatinumTheme.colors;

type Item = { key: string; icon: React.ComponentProps<typeof Ionicons>['name']; label: string; route: string; tint: string };

/**
 * 1.4.0 / 11.9.0 (t601u/t602u): the WhatsApp-style "New chat" sheet opened by the floating button on Chats.
 * Nearby people / Friends / New group / Scan QR (plus Join a group). Nothing here needs a group first.
 */
export function NewChatSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const language = useAppStore((s) => s.language);
  const u = ui140(language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const items: Item[] = [
    { key: 'nearby', icon: 'people', label: u.nearbyPeople, route: '/(modals)/new-chat', tint: C.emerald },
    { key: 'friends', icon: 'person', label: u.friends, route: '/(modals)/friends', tint: C.gold },
    { key: 'group', icon: 'add-circle', label: u.newGroup, route: '/(modals)/group-create', tint: C.cyan },
    { key: 'qr', icon: 'qr-code', label: u.scanQr, route: '/(modals)/profile-qr-scan', tint: C.amber },
    { key: 'join', icon: 'enter-outline', label: strings.joinGroup, route: '/(modals)/qr-pairing', tint: C.textSecondary },
  ];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={strings.close}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.grab} />
          <Text style={[styles.title, { textAlign: rtl ? 'right' : 'left' }]} accessibilityRole="header">{u.newChat}</Text>
          {items.map((it) => (
            <Pressable
              key={it.key}
              testID={`newchat-${it.key}`}
              style={[styles.row, rtl && styles.rowRev]}
              onPress={() => {
                onClose();
                router.push(it.route as never);
              }}
              accessibilityRole="button"
              accessibilityLabel={it.label}
            >
              <View style={[styles.icon, { backgroundColor: hexA(it.tint, 0.16) }]}>
                <Ionicons name={it.icon} size={22} color={it.tint} />
              </View>
              <Text style={[styles.label, { textAlign: rtl ? 'right' : 'left' }]} numberOfLines={1}>{it.label}</Text>
              <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={C.textMuted} />
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.border, marginBottom: 12 },
  title: { color: C.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: 6, paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingHorizontal: 4 },
  rowRev: { flexDirection: 'row-reverse' },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, color: C.textPrimary, fontSize: 16, fontWeight: '600' },
});
