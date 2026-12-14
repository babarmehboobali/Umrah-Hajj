import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { useChatStore } from '@/store/useChatStore';
import { usePlatinum } from '@/theme/usePlatinum';
import { pickReadable, compositeOver } from '@/theme/contrast';
import { communicationUi } from '@/i18n/communicationUi';
import { t } from '@/i18n/translations';
import { confirmationPresentation } from '@/features/status/confirmationPresentation';

/** Counts observed recipient proofs without claiming a transport or a durable write. */
export function DeliveryStatus({ msgId }: { msgId: string }) {
  const { c, x, align } = usePlatinum();
  const language = useAppStore((s) => s.language);
  const record = useMeshLinkStore((s) => s.deliveries[msgId]);
  const reads = useChatStore((s) => s.readBy[msgId]);
  const queued = useMeshLinkStore((s) => s.outbox.some((item) => item.msgId === msgId) || Object.values(s.outboxByGroup).some((items) => items.some((item) => item.msgId === msgId)));
  if (!record) return null;
  const copy = communicationUi(language);
  const state = confirmationPresentation(record, reads, queued);
  const countLabel = copy.confirmed.replace('{count}', String(state.confirmed)).replace('{total}', String(state.total));
  const text = state.phase === 'read' ? t(language).tickReadA11y
    : state.phase === 'confirmed' || state.phase === 'partial' ? countLabel
    : copy[state.phase];
  const preferred = state.phase === 'expired' ? x.dangerText : state.phase === 'partial' ? c.warning : state.phase === 'confirmed' || state.phase === 'read' ? c.emerald : x.bubbleOutText;
  const background = compositeOver(x.bubbleOutBg, x.wallpaper);
  const color = pickReadable([preferred, x.bubbleOutText, c.textPrimary], background);
  return <Text style={[styles.txt, { color, textAlign: align }]} accessibilityLiveRegion="polite" allowFontScaling>{text}</Text>;
}

const styles = StyleSheet.create({
  txt: { fontSize: 12, lineHeight: 18, marginTop: 3, fontWeight: '500', maxWidth: '100%', flexShrink: 1 },
  route: { alignItems: 'center', gap: 3, flexShrink: 1 },
  routeTxt: { fontSize: 12, fontWeight: '500', flexShrink: 1 },
});
