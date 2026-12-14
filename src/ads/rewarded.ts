import { AdEventType, RewardedAd, RewardedAdEventType } from 'react-native-google-mobile-ads';
import { getAdUnitId } from '../config/ads.config';
import { grantAdFreeFromReward, type AdFreeState } from './adFreeStorage';
import { isAdsReady } from './adsGate';

type Snapshot = { loaded: boolean; showing: boolean; lastError?: string };
type Listener = (s: Snapshot) => void;

let rewarded: RewardedAd | null = null;
let loaded = false;
let showing = false;
let loading = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<Listener>();

function emit(lastError?: string): void {
  const s = { loaded, showing, lastError };
  listeners.forEach((l) => l(s));
}

function scheduleRetry(): void {
  if (retryTimer) return;
  // No-fill / offline: retry in the background; the button stays greyed ("No ad available, try later").
  retryTimer = setTimeout(() => {
    retryTimer = null;
    preloadRewarded();
  }, 45_000);
}

function ensure(): RewardedAd {
  if (!rewarded) {
    rewarded = RewardedAd.createForAdRequest(getAdUnitId('rewarded'));
    rewarded.addAdEventListener(RewardedAdEventType.LOADED, () => {
      loaded = true;
      loading = false;
      emit();
    });
    rewarded.addAdEventListener(AdEventType.CLOSED, () => {
      showing = false;
      loaded = false;
      emit();
      preloadRewarded();
    });
    rewarded.addAdEventListener(AdEventType.ERROR, (err) => {
      loaded = false;
      loading = false;
      showing = false;
      emit(String(err));
      scheduleRetry();
    });
  }
  return rewarded;
}

export function preloadRewarded(): void {
  if (!isAdsReady() || loading || loaded) return;
  loading = true;
  try {
    ensure().load();
  } catch (err) {
    loading = false;
    emit(String(err));
    scheduleRetry();
  }
}

export function subscribeRewarded(listener: Listener): () => void {
  listeners.add(listener);
  listener({ loaded, showing });
  return () => {
    listeners.delete(listener);
  };
}

export function isRewardedShowing(): boolean {
  return showing;
}

/** Resolves true ONLY when EARNED_REWARD fired before the ad closed. Never grants anything itself. */
export function showRewarded(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!loaded || !rewarded || showing) {
      preloadRewarded();
      resolve(false);
      return;
    }
    const ad = rewarded;
    let earned = false;
    const unsubEarn = ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
      earned = true;
    });
    const unsubClosed = ad.addAdEventListener(AdEventType.CLOSED, () => {
      unsubEarn();
      unsubClosed();
      resolve(earned);
    });
    showing = true;
    emit();
    ad.show().catch((err) => {
      unsubEarn();
      unsubClosed();
      showing = false;
      loaded = false;
      emit(String(err));
      preloadRewarded();
      resolve(false);
    });
  });
}

/** "Remove ads +6h": grants only after a finished video. */
export async function showRewardedForAdFree(): Promise<AdFreeState | null> {
  const earned = await showRewarded();
  return earned ? grantAdFreeFromReward() : null;
}
