import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';
import { ensureAdsConsentAndInit, preloadInterstitial, preloadRewarded, startAppOpenLifecycle, noteOpenedFromNotification } from '@/ads';
import { setAdsReady } from '@/ads/adsGate';

/** If UMP never answers (no network in the Haram, SDK stall), the app opens anyway with ads off. */
const CONSENT_TIMEOUT_MS = 10_000;

/**
 * Runs UMP consent (then ATT on iOS) and the Mobile Ads SDK init once, then preloads ads.
 * No ad is requested before consent finishes. If the first start happens offline, one retry
 * runs when the network returns. Offline safety features never wait on this longer than
 * CONSENT_TIMEOUT_MS.
 */
export function AdsBootstrap({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const adsReady = useRef(false);
  const busy = useRef(false);
  const retriedOffline = useRef(false);

  // No app-open ad when the app is opened from a notification (SOS, message).
  useEffect(() => {
    let sub: { remove: () => void } | undefined;
    try {
      sub = Notifications.addNotificationResponseReceivedListener(() => noteOpenedFromNotification());
      const last = Notifications.getLastNotificationResponse();
      if (last) noteOpenedFromNotification();
    } catch {
      /* notifications unavailable */
    }
    return () => sub?.remove();
  }, []);

  useEffect(() => {
    let stopAppOpen: (() => void) | undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) setReady(true);
    }, CONSENT_TIMEOUT_MS);

    const tryStart = async () => {
      if (cancelled || adsReady.current || busy.current) return;
      busy.current = true;
      try {
        const { canRequestAds } = await ensureAdsConsentAndInit();
        if (cancelled) return;
        if (canRequestAds) {
          adsReady.current = true;
          setAdsReady(true);
          preloadInterstitial();
          preloadRewarded();
          stopAppOpen = startAppOpenLifecycle();
        }
        setReady(true);
      } catch (err) {
        console.warn('[ads] bootstrap failed', err);
        if (!cancelled) setReady(true);
      } finally {
        busy.current = false;
      }
    };

    void tryStart();

    let netSub: { remove: () => void } | undefined;
    try {
      netSub = Network.addNetworkStateListener((st) => {
        if (adsReady.current || retriedOffline.current) return;
        if (st.isConnected && st.isInternetReachable !== false) {
          retriedOffline.current = true;
          void tryStart();
        }
      });
    } catch {
      /* expo-network unavailable */
    }

    return () => {
      cancelled = true;
      clearTimeout(timer);
      netSub?.remove();
      stopAppOpen?.();
    };
  }, []);

  // Safety app: never hold the UI hostage to an ad SDK. Children render at once; every ad request is
  // gated by isAdsReady() (set only after UMP finished), so no ad loads before consent.
  void ready;
  return <>{children}</>;
}
