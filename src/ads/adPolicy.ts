/**
 * Pure ad rules (SPEC v9 §6 + SmartPath quality standard §4.7). Unit-tested in __tests__/adPolicy.test.ts.
 * Ad modules only execute these decisions.
 */
export const HOUR_MS = 60 * 60 * 1000;

export const AD_RULES = {
  /** Interstitial: at least 3 minutes apart (standard: >=60 s and ~1 per 3 min) … */
  interstitialMinIntervalMs: 180_000,
  /** … and at least 2 user actions (natural-break events) since the last one. */
  interstitialMinActions: 2,
  /** 1.1.3: never within 5 minutes of an SOS / emergency interaction (a person may still be in distress). */
  interstitialSosCooldownMs: 5 * 60_000,
  /** App-open only after >= 4 h in the background, never on a cold start. */
  appOpenMinBackgroundMs: 4 * HOUR_MS,
  /** Never right after an interstitial. */
  appOpenCooldownAfterInterstitialMs: 60_000,
  /** Rewarded "Remove ads": +6 h per finished video, stacking to 24 h. */
  adFreeHoursPerReward: 6,
  adFreeMaxHours: 24,
} as const;

/** Reasons ads must never show (sacred / safety / offline states). */
export type AdSuppression = {
  /** Tawaf/Sa'i counter, du'a reader, fiqh guide, Hajj companion are on screen. */
  sacredScreen: boolean;
  /** SOS card open, or a separation alarm is active. */
  emergency: boolean;
  /** Paid pass owned (Family / Mutawwif) — ads removed forever. */
  paidAdFree: boolean;
};

export function isSuppressed(s: AdSuppression): boolean {
  return s.sacredScreen || s.emergency || s.paidAdFree;
}

export type InterstitialContext = {
  actionsSinceAd: number;
  msSinceLastInterstitial: number;
  msSinceLastAppOpen: number;
  adFree: boolean;
  suppressed: boolean;
  /** ms since the last SOS / no-ads screen interaction (omitted = never). */
  msSinceLastSos?: number;
};

export function shouldShowInterstitial(ctx: InterstitialContext): boolean {
  if (ctx.adFree || ctx.suppressed) return false;
  if ((ctx.msSinceLastSos ?? Number.POSITIVE_INFINITY) < AD_RULES.interstitialSosCooldownMs) return false;
  if (ctx.actionsSinceAd < AD_RULES.interstitialMinActions) return false;
  if (ctx.msSinceLastAppOpen < AD_RULES.appOpenCooldownAfterInterstitialMs) return false;
  return ctx.msSinceLastInterstitial >= AD_RULES.interstitialMinIntervalMs;
}

export type AppOpenContext = {
  adFree: boolean;
  suppressed: boolean;
  /** How long the app was in the background; null on a cold start. */
  backgroundMs: number | null;
  msSinceLastInterstitial: number;
};

export function shouldShowAppOpen(ctx: AppOpenContext): boolean {
  if (ctx.adFree || ctx.suppressed) return false;
  if (ctx.backgroundMs === null) return false;
  if (ctx.backgroundMs < AD_RULES.appOpenMinBackgroundMs) return false;
  return ctx.msSinceLastInterstitial >= AD_RULES.appOpenCooldownAfterInterstitialMs;
}

/** New ad-free end time after one finished rewarded video: +6 h on top of what is left, capped at 24 h from now. */
export function stackAdFreeUntil(currentUntil: number, now: number): number {
  const base = Math.max(now, currentUntil);
  return Math.min(base + AD_RULES.adFreeHoursPerReward * HOUR_MS, now + AD_RULES.adFreeMaxHours * HOUR_MS);
}

/**
 * Remaining ad-free time that a backwards clock change cannot extend: the effective "now" is never
 * earlier than the latest time this device has already seen.
 */
export function remainingAdFreeMs(until: number, now: number, lastSeenNow: number): number {
  const effectiveNow = Math.max(now, lastSeenNow);
  return Math.max(0, until - effectiveNow);
}

/** The +6 h button stays available for stacking until the stack is (within a minute of) the 24 h cap. */
export function canExtendAdFree(remainingMs: number): boolean {
  return remainingMs < AD_RULES.adFreeMaxHours * HOUR_MS - 60_000;
}
