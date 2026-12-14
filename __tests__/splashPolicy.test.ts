import {
  shouldResumeSplash, shouldColdStartSplash, clampSplashMs,
  SPLASH_BACKGROUND_GAP_MS, SPLASH_MIN_MS, SPLASH_MAX_MS,
} from '@/features/splash/splashPolicy';

describe('splash policy (t260u)', () => {
  const now = 10_000_000;
  it('cold start shows splash, but not when an SOS is pending', () => {
    expect(shouldColdStartSplash(false)).toBe(true);
    expect(shouldColdStartSplash(true)).toBe(false);
  });
  it('resumes splash only after >5 min backgrounded', () => {
    expect(shouldResumeSplash({ backgroundedAtMs: now - (SPLASH_BACKGROUND_GAP_MS + 1), now, sosPending: false })).toBe(true);
    expect(shouldResumeSplash({ backgroundedAtMs: now - (SPLASH_BACKGROUND_GAP_MS - 1), now, sosPending: false })).toBe(false);
  });
  it('never shows the splash while an SOS is pending (SOS bypass)', () => {
    expect(shouldResumeSplash({ backgroundedAtMs: now - 60 * 60 * 1000, now, sosPending: true })).toBe(false);
  });
  it('does not show on resume when there was no recorded background time', () => {
    expect(shouldResumeSplash({ backgroundedAtMs: null, now, sosPending: false })).toBe(false);
  });
  it('clamps dwell time into [1200, 1800] and defaults bad input to the minimum', () => {
    expect(clampSplashMs(500)).toBe(SPLASH_MIN_MS);
    expect(clampSplashMs(5000)).toBe(SPLASH_MAX_MS);
    expect(clampSplashMs(1500)).toBe(1500);
    expect(clampSplashMs(NaN)).toBe(SPLASH_MIN_MS);
  });
});
