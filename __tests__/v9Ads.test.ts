import { AD_RULES, HOUR_MS, canExtendAdFree, isSuppressed, remainingAdFreeMs, shouldShowAppOpen, shouldShowInterstitial, stackAdFreeUntil } from '@/ads/adPolicy';
import { __resetAdFreeCacheForTests, getAdFreeState, grantAdFreeFromReward, isAdFreeNow } from '@/ads/adFreeStorage';
import AsyncStorage from '@react-native-async-storage/async-storage';

const T0 = Date.UTC(2026, 10, 22, 12, 0, 0);

describe('v9 rewarded "Remove ads +6h"', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    __resetAdFreeCacheForTests();
  });

  test('one finished video = 6 hours', async () => {
    const s = await grantAdFreeFromReward(T0);
    expect(s.remainingMs).toBe(6 * HOUR_MS);
    expect(isAdFreeNow(T0 + 1000)).toBe(true);
  });

  test('stacks to a 24 h cap, never beyond', async () => {
    for (let i = 0; i < 6; i++) await grantAdFreeFromReward(T0);
    const s = await getAdFreeState(T0);
    expect(s.remainingMs).toBe(24 * HOUR_MS);
    expect(canExtendAdFree(s.remainingMs)).toBe(false);
    expect(canExtendAdFree(18 * HOUR_MS)).toBe(true);
  });

  test('expires after its time', async () => {
    await grantAdFreeFromReward(T0);
    const s = await getAdFreeState(T0 + 6 * HOUR_MS + 1);
    expect(s.isActive).toBe(false);
  });

  test('persists across a restart (storage reload)', async () => {
    await grantAdFreeFromReward(T0);
    __resetAdFreeCacheForTests();
    const s = await getAdFreeState(T0 + HOUR_MS);
    expect(s.remainingMs).toBe(5 * HOUR_MS);
  });

  test('moving the clock backwards does not add ad-free time', async () => {
    await grantAdFreeFromReward(T0);
    await getAdFreeState(T0 + 5 * HOUR_MS); // device saw this time
    const s = await getAdFreeState(T0 - 10 * HOUR_MS); // user winds the clock back
    expect(s.remainingMs).toBe(1 * HOUR_MS);
    expect(remainingAdFreeMs(T0 + 6 * HOUR_MS, T0, T0 + 6 * HOUR_MS)).toBe(0);
  });

  test('stackAdFreeUntil adds on top of remaining time', () => {
    expect(stackAdFreeUntil(T0 + 2 * HOUR_MS, T0)).toBe(T0 + 8 * HOUR_MS);
    expect(stackAdFreeUntil(0, T0)).toBe(T0 + 6 * HOUR_MS);
    expect(stackAdFreeUntil(T0 + 23 * HOUR_MS, T0)).toBe(T0 + 24 * HOUR_MS);
  });
});

describe('v9 ad placement rules', () => {
  const base = { actionsSinceAd: 5, msSinceLastInterstitial: 10 * 60_000, msSinceLastAppOpen: 10 * 60_000, adFree: false, suppressed: false };

  test('interstitial needs >= 2 actions and >= 180 s', () => {
    expect(AD_RULES.interstitialMinIntervalMs).toBe(180_000);
    expect(shouldShowInterstitial(base)).toBe(true);
    expect(shouldShowInterstitial({ ...base, actionsSinceAd: 1 })).toBe(false);
    expect(shouldShowInterstitial({ ...base, msSinceLastInterstitial: 179_000 })).toBe(false);
    expect(shouldShowInterstitial({ ...base, msSinceLastAppOpen: 30_000 })).toBe(false);
  });

  test('no interstitial within 5 minutes of an SOS / sacred-screen interaction', () => {
    expect(AD_RULES.interstitialSosCooldownMs).toBe(300_000);
    expect(shouldShowInterstitial({ ...base, msSinceLastSos: 120_000 })).toBe(false);
    expect(shouldShowInterstitial({ ...base, msSinceLastSos: 299_999 })).toBe(false);
    expect(shouldShowInterstitial({ ...base, msSinceLastSos: 300_000 })).toBe(true);
    expect(shouldShowInterstitial({ ...base, msSinceLastSos: Number.POSITIVE_INFINITY })).toBe(true);
  });

  test('no ads when ad-free, on sacred screens, in emergencies or with a paid pass', () => {
    expect(shouldShowInterstitial({ ...base, adFree: true })).toBe(false);
    expect(shouldShowInterstitial({ ...base, suppressed: true })).toBe(false);
    expect(isSuppressed({ sacredScreen: true, emergency: false, paidAdFree: false })).toBe(true);
    expect(isSuppressed({ sacredScreen: false, emergency: true, paidAdFree: false })).toBe(true);
    expect(isSuppressed({ sacredScreen: false, emergency: false, paidAdFree: true })).toBe(true);
    expect(isSuppressed({ sacredScreen: false, emergency: false, paidAdFree: false })).toBe(false);
  });

  test('app-open never on cold start, only after >= 4 h in background', () => {
    const ctx = { adFree: false, suppressed: false, backgroundMs: 5 * HOUR_MS, msSinceLastInterstitial: HOUR_MS };
    expect(shouldShowAppOpen(ctx)).toBe(true);
    expect(shouldShowAppOpen({ ...ctx, backgroundMs: null })).toBe(false);
    expect(shouldShowAppOpen({ ...ctx, backgroundMs: 3 * HOUR_MS })).toBe(false);
    expect(shouldShowAppOpen({ ...ctx, msSinceLastInterstitial: 10_000 })).toBe(false);
  });
});
