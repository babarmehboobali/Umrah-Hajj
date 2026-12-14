import { AppState, type AppStateStatus } from 'react-native';
import { AdEventType, AppOpenAd } from 'react-native-google-mobile-ads';
import { getAdUnitId } from '../config/ads.config';
import { getAdFreeState } from './adFreeStorage';
import { shouldShowAppOpen } from './adPolicy';
import { isAdsSuppressed } from './adsGate';
import { getLastInterstitialShownAt, noteAppOpenShown } from './interstitial';
import { isRewardedShowing } from './rewarded';
import { shouldSkipAppOpenForNotification } from './notificationLaunch';

let appOpen: AppOpenAd | null = null;
let loaded = false;
let loading = false;
let showing = false;
let subscribed = false;
let backgroundedAt: number | null = null;
function ensure(): AppOpenAd {
  if (!appOpen) {
    appOpen = AppOpenAd.createForAdRequest(getAdUnitId('appOpen'));
    appOpen.addAdEventListener(AdEventType.LOADED, () => {
      loaded = true;
      loading = false;
    });
    appOpen.addAdEventListener(AdEventType.CLOSED, () => {
      loaded = false;
      showing = false;
      preloadAppOpen();
    });
    appOpen.addAdEventListener(AdEventType.ERROR, () => {
      loaded = false;
      loading = false;
      showing = false;
    });
  }
  return appOpen;
}

export function preloadAppOpen(): void {
  if (loading || loaded) return;
  loading = true;
  try {
    ensure().load();
  } catch {
    loading = false;
  }
}

async function onForeground(backgroundMs: number): Promise<void> {
  const free = await getAdFreeState();
  const ok = shouldShowAppOpen({
    adFree: free.isActive,
    suppressed: isAdsSuppressed(),
    backgroundMs,
    msSinceLastInterstitial: Date.now() - getLastInterstitialShownAt(),
  });
  if (!ok || showing || isRewardedShowing()) return;
  if (shouldSkipAppOpenForNotification()) return;
  if (!loaded || !appOpen) {
    preloadAppOpen();
    return;
  }
  try {
    showing = true;
    await appOpen.show();
    noteAppOpenShown();
    loaded = false;
  } catch {
    showing = false;
    preloadAppOpen();
  }
}

/** Never on a cold start; only on return after >= 4 h in background, unless ad-free / suppressed. */
export function startAppOpenLifecycle(): () => void {
  if (subscribed) return () => undefined;
  subscribed = true;
  preloadAppOpen();
  const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
    if (state === 'background') backgroundedAt = Date.now();
    else if (state === 'active' && backgroundedAt !== null) {
      const away = Date.now() - backgroundedAt;
      backgroundedAt = null;
      void onForeground(away);
    }
  });
  return () => {
    sub.remove();
    subscribed = false;
  };
}
