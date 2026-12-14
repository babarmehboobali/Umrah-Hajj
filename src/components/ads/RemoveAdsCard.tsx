import { ld } from '@/theme/lightAware';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { canExtendAdFree } from '@/ads/adPolicy';
import { isAdsReady, isPaidAdFree, subscribeAdsReady, subscribeSuppression } from '@/ads/adsGate';
import { preloadRewarded, showRewardedForAdFree, subscribeRewarded } from '@/ads/rewarded';
import { useAdFree } from '@/hooks/useAdFree';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';

function useRewardedAvailability() {
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(isAdsReady());
  useEffect(() => subscribeAdsReady(setReady), []);
  useEffect(() => {
    if (!ready) return;
    preloadRewarded();
    return subscribeRewarded((s) => setLoaded(s.loaded && !s.showing));
  }, [ready]);
  return ready && loaded;
}

/** Four blocks = 6 h / 12 h / 18 h / 24 h of stacked ad-free time. Decorative: the label above carries the text. */
function AdFreeMeter({ remainingMs }: { remainingMs: number }) {
  const blocks = Math.min(4, Math.ceil(Math.max(0, remainingMs) / (6 * 3_600_000)));
  return (
    <View style={styles.meter} accessible={false} importantForAccessibility="no-hide-descendants">
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={[styles.meterBlock, i < blocks && styles.meterBlockOn]} />
      ))}
    </View>
  );
}

/**
 * Rewarded "Remove ads +6h" (stacks to 24h; removes banner, interstitial and app-open ads).
 * Granted only in the EARNED_REWARD callback. Greyed "No ad available, try later" when nothing is loaded.
 * Hidden entirely when a paid pass is owned (ads are already gone forever).
 */
export function RemoveAdsCard() {
  const language = useAppStore((s) => s.language);
  const s = t(language);
  const { isActive, remainingMs, known, label } = useAdFree(15_000);
  const available = useRewardedAvailability();
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState(isPaidAdFree());
  useEffect(() => subscribeSuppression(() => setPaid(isPaidAdFree())), []);

  if (!known || paid) return null;
  const canAdd = !isActive || canExtendAdFree(remainingMs);

  const watch = async () => {
    if (!available || busy || !canAdd) return;
    setBusy(true);
    try {
      await showRewardedForAdFree();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name={isActive ? 'checkmark-circle' : 'videocam'} size={18} color={isActive ? PlatinumTheme.colors.emerald : PlatinumTheme.colors.gold} />
        <Text style={styles.title}>{isActive ? `${s.adsAdFreeLeft} ${label}` : s.adsRemoveTitle}</Text>
      </View>
      {!isActive ? <Text style={styles.body}>{s.adsRemoveBody}</Text> : null}
      {isActive ? <AdFreeMeter remainingMs={remainingMs} /> : null}
      {canAdd ? (
        <Pressable
          onPress={() => void watch()}
          disabled={!available || busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: !available || busy }}
          style={({ pressed }) => [styles.btn, !available && styles.btnOff, pressed && { opacity: 0.8 }]}
        >
          {busy ? <ActivityIndicator color={PlatinumTheme.colors.inkOnGold} /> : <Text style={[styles.btnTxt, !available && styles.btnTxtOff]}>{available ? s.adsWatchCta : s.adsNoAd}</Text>}
        </Pressable>
      ) : (
        <Text style={styles.body}>{s.adsCapReached}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 22, padding: 16, borderWidth: PlatinumTheme.shape.cardBorder, borderColor: PlatinumTheme.colors.border, gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '700', flex: 1 },
  body: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 17 },
  btn: { backgroundColor: PlatinumTheme.colors.gold, borderRadius: 14, minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  btnOff: { backgroundColor: PlatinumTheme.colors.surfaceElevated, borderWidth: 1, borderColor: X.borderStrong },
  meter: { flexDirection: 'row', gap: 6 },
  meterBlock: { flex: 1, height: 6, borderRadius: 3, backgroundColor: PlatinumTheme.colors.surfaceElevated },
  meterBlockOn: { backgroundColor: PlatinumTheme.colors.emerald },
  btnTxt: { color: PlatinumTheme.colors.inkOnGold, fontWeight: '700', fontSize: 14 },
  btnTxtOff: { color: PlatinumTheme.colors.textSecondary },
});
