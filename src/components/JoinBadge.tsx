/** v11.2.0: how a member joined the group (QR / code / invite link / leader). Nothing when unknown (older app). */
import { ld } from '@/theme/lightAware';
import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import type { JoinMethod } from '@/mesh/MeshProtocol';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';

const ICON: Record<JoinMethod, React.ComponentProps<typeof Ionicons>['name']> = {
  qr: 'qr-code-outline',
  code: 'keypad-outline',
  invite: 'link-outline',
  leader: 'star-outline',
};

function JoinBadgeImpl({ method }: { method?: JoinMethod | null }) {
  const language = useAppStore((s) => s.language);
  if (!method) return null;
  const tr = t(language);
  const label = method === 'qr' ? tr.joinBadgeQr : method === 'code' ? tr.joinBadgeCode : method === 'invite' ? tr.joinBadgeInvite : tr.joinBadgeLeader;
  return (
    <View style={styles.badge} accessible accessibilityLabel={label}>
      <Ionicons name={ICON[method]} size={12} color={ld('#A7F3D0', '#0F6C41')} />
      <Text style={styles.txt} maxFontSizeMultiplier={1.6}>{label}</Text>
    </View>
  );
}

export const JoinBadge = memo(JoinBadgeImpl);

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: 'rgba(52,211,153,0.16)',
    marginTop: 4,
  },
  txt: { color: ld('#A7F3D0', '#0F6C41'), fontSize: 12, fontWeight: '700' },
});
