/** v11.2.0 live walkie: one-talker indicator ("Ahmed is talking…") + our own live/recorded state. */
import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { useLivePttStore } from '@/engines/LivePttEngine';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { PlatinumTheme } from '@/theme/platinumTheme';

function LiveTalkerBannerImpl({ talking, large = false }: { talking?: boolean; large?: boolean }) {
  const talker = useLivePttStore((s) => s.talker);
  const outgoingLive = useLivePttStore((s) => s.outgoingLive);
  const language = useAppStore((s) => s.language);
  const tr = t(language);
  let text: string | null = null;
  let live = false;
  if (talker) {
    text = tr.liveTalkingNow.replace('{name}', talker.name);
    live = true;
  } else if (talking) {
    text = outgoingLive ? tr.liveYouAreLive : tr.liveRecordedMode;
    live = outgoingLive;
  }
  if (!text) return null;
  return (
    <View style={[styles.wrap, live && styles.live]} accessibilityLiveRegion="polite" accessible accessibilityLabel={text}>
      <Ionicons name={live ? 'radio' : 'mic-outline'} size={large ? 24 : 16} color={live ? '#04130c' : '#E6E1D6'} />
      <Text style={[styles.txt, large && styles.large, live && styles.liveTxt]} numberOfLines={2} maxFontSizeMultiplier={1.6}>
        {text}
      </Text>
    </View>
  );
}

export const LiveTalkerBanner = memo(LiveTalkerBannerImpl);

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(148,163,184,0.18)',
    marginVertical: 8,
  },
  live: { backgroundColor: PlatinumTheme.colors.emerald },
  txt: { color: PlatinumTheme.colors.textPrimary, fontWeight: '700', fontSize: 14, flexShrink: 1 },
  liveTxt: { color: '#04130c' },
  large: { fontSize: 20 },
});
