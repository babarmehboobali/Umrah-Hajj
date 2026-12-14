/**
 * v11.4.1 (user t260u): the Islamic splash shows on every cold start and when returning from the
 * background after a quiet gap — but it must NEVER sit in front of an SOS. All timing lives here as
 * pure functions so __tests__/splashPolicy.test.ts can prove the SOS bypass and the gap threshold.
 */
export const SPLASH_BACKGROUND_GAP_MS = 5 * 60 * 1000; // re-show only after >5 min in background
export const SPLASH_MIN_MS = 1200; // shortest time on screen
export const SPLASH_MAX_MS = 1800; // auto-dismiss by

/** True when resuming from background should re-show the splash (quiet gap, and no SOS waiting). */
export function shouldResumeSplash(params: {
  backgroundedAtMs: number | null;
  now: number;
  sosPending: boolean;
}): boolean {
  if (params.sosPending) return false;
  if (params.backgroundedAtMs == null) return false;
  return params.now - params.backgroundedAtMs > SPLASH_BACKGROUND_GAP_MS;
}

/** Cold start shows the splash unless an SOS deep-link/notification is already taking the user to safety. */
export function shouldColdStartSplash(sosPending: boolean): boolean {
  return !sosPending;
}

/** Clamp a requested dwell time into the allowed window. */
export function clampSplashMs(requestedMs: number): number {
  if (!Number.isFinite(requestedMs)) return SPLASH_MIN_MS;
  return Math.max(SPLASH_MIN_MS, Math.min(SPLASH_MAX_MS, requestedMs));
}
