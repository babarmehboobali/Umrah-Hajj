import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';
import { isAdsReady, isAdsSuppressed, subscribeAdsReady, subscribeSuppression } from '@/ads/adsGate';
import { getAdUnitId } from '@/config/ads.config';
import { useAdFree } from '@/hooks/useAdFree';
import { t } from '@/i18n/translations';
import { useAppStore } from '@/store/useAppStore';
import { PlatinumBannerFrame } from '@/components/ads/PlatinumBannerFrame';

import { bannerSlotLayout } from '@/ads/bannerSlotLayout';

/**
 * Anchored adaptive banner for NON-sacred utility screens only (Settings, Toolkit, Trip Pass,
 * Offline content, Profile). Renders nothing until consent/init finished, while the ad-free state
 * is unknown, while rewarded ad-free is active, when a paid pass is owned, or during an emergency.
 */
export function BannerAdSlot() {
  const { isActive, known } = useAdFree();
  const [ready, setReady] = useState(isAdsReady());
  const [suppressed, setSuppressed] = useState(isAdsSuppressed());
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => subscribeAdsReady(setReady), []);
  useEffect(() => subscribeSuppression(setSuppressed), []);

  const layout = bannerSlotLayout({ ready, known, adFree: isActive, suppressed, failed, loaded });
  if (layout === 'none') return null;

  const banner = (
    <BannerAd
      unitId={getAdUnitId('banner')}
      size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
      onAdLoaded={(dims?: { width?: number; height?: number }) => setLoaded(!dims || typeof dims.height !== 'number' || dims.height > 0)}
      onAdFailedToLoad={(err) => {
        console.warn('[ads] banner failed', err);
        setFailed(true);
      }}
    />
  );
  if (layout === 'loading') {
    // Collapsed: no frame, no eyebrow, no reserved height; the bare banner is 0 x 0 until an ad has loaded.
    return <View style={styles.collapsed}>{banner}</View>;
  }
  return (
    <View style={styles.wrap} accessibilityLabel={t(useAppStore.getState().language).i18nAdLabel}>
      <PlatinumBannerFrame>{banner}</PlatinumBannerFrame>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', width: '100%' },
  collapsed: { alignItems: 'center', width: '100%' },
});
