import { AdEventType, InterstitialAd } from 'react-native-google-mobile-ads';
import { getAdUnitId } from '../config/ads.config';
import { isAdFreeNow } from './adFreeStorage';
import { shouldShowInterstitial } from './adPolicy';
import { getActionsSinceAd, isAdsReady, isAdsSuppressed, msSinceLastSos, recordNaturalBreak, resetActionsSinceAd } from './adsGate';

let interstitial: InterstitialAd | null = null;
let loaded = false;
let loading = false;
let lastShownAt = 0;
let lastAppOpenAt = 0;

export function noteAppOpenShown(): void {
  lastAppOpenAt = Date.now();
}
export function getLastInterstitialShownAt(): number {
  return lastShownAt;
}

function ensure(): InterstitialAd {
  if (!interstitial) {
    interstitial = InterstitialAd.createForAdRequest(getAdUnitId('interstitial'));
    interstitial.addAdEventListener(AdEventType.LOADED, () => {
      loaded = true;
      loading = false;
    });
    interstitial.addAdEventListener(AdEventType.CLOSED, () => {
      loaded = false;
      preloadInterstitial();
    });
    interstitial.addAdEventListener(AdEventType.ERROR, () => {
      loaded = false;
      loading = false;
    });
  }
  return interstitial;
}

export function preloadInterstitial(): void {
  if (!isAdsReady() || loading || loaded) return;
  loading = true;
  try {
    ensure().load();
  } catch {
    loading = false;
  }
}

/** Call only at a natural break (a utility flow just finished). Returns true if an ad was shown. */
export async function maybeShowInterstitial(): Promise<boolean> {
  const now = Date.now();
  const ok = shouldShowInterstitial({
    actionsSinceAd: getActionsSinceAd(),
    msSinceLastInterstitial: now - lastShownAt,
    msSinceLastAppOpen: now - lastAppOpenAt,
    adFree: isAdFreeNow(now),
    suppressed: isAdsSuppressed(),
    msSinceLastSos: msSinceLastSos(now),
  });
  if (!ok || !isAdsReady()) return false;
  if (!loaded || !interstitial) {
    preloadInterstitial();
    return false;
  }
  try {
    await interstitial.show();
    lastShownAt = Date.now();
    loaded = false;
    resetActionsSinceAd();
    return true;
  } catch {
    preloadInterstitial();
    return false;
  }
}

/**
 * A utility flow (Pack list, Roster, Radio check, Profile, Settings, Pass screen) just closed.
 * Counts a natural break, then — after the previous screen regained focus, so a sacred screen
 * can suppress it — maybe shows an interstitial. Pacing rules live in adPolicy.ts.
 */
export function closeUtilityFlow(): void {
  recordNaturalBreak();
  setTimeout(() => {
    void maybeShowInterstitial();
  }, 700);
}
