import React from 'react';
import { Ionicons } from '@/components/ui/Icon';
import { useAppStore } from '@/store/useAppStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useChatStore } from '@/store/useChatStore';
import { tickState } from '@/mesh/ChatModel';
import { t } from '@/i18n/translations';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras as X } from '@/theme/platinumTokens';

/** v10.2 ticks: clock = waiting for a phone in range, ✓ sent, ✓✓ delivered (all ACKed), blue ✓✓ read, ! not delivered. */
export const Ticks: React.FC<{ msgId: string; size?: number }> = ({ msgId, size = 15 }) => {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rec = useMeshLinkStore((s) => s.deliveries[msgId]);
  const readBy = useChatStore((s) => s.readBy[msgId]);
  const st = tickState(rec, readBy);

  if (st === 'clock') {
    return (
      <Ionicons
        name="time-outline"
        size={size - 2}
        color={X.bubbleOutText}
        accessibilityLabel={strings.tickWaitingA11y}
      />
    );
  }
  if (st === 'failed') {
    return (
      <Ionicons
        name="alert-circle"
        size={size - 1}
        color={X.isLight ? '#FECACA' : X.dangerText}
        accessibilityLabel={strings.tickFailedA11y}
      />
    );
  }
  if (st === 'sent') {
    return (
      <Ionicons
        name="checkmark"
        size={size}
        color={X.bubbleOutText}
        accessibilityLabel={strings.tickSentA11y}
      />
    );
  }
  return (
    <Ionicons
      name="checkmark-done"
      size={size}
      color={st === 'read' ? (X.isLight ? '#BAE6FD' : '#7DD3FC') : X.bubbleOutText}
      accessibilityLabel={st === 'read' ? strings.tickReadA11y : strings.tickDeliveredA11y}
    />
  );
};

