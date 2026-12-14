/** v11.3.0 intro timing (ms). Pure so it can be unit-tested; total stays ≈1.2 s. */
export const INTRO = {
  makkahIn: 0,
  crossfadeStart: 420,
  crossfadeMs: 360,
  fadeOutStart: 960,
  fadeOutMs: 260,
} as const;

export const INTRO_TOTAL_MS = INTRO.fadeOutStart + INTRO.fadeOutMs;

/** The intro is skipped for reduced motion, for SOS/notification launches and after it ran this session. */
export function shouldShowIntro(opts: { reduceMotion: boolean; alreadyShown: boolean; launchedForSos: boolean }): boolean {
  return !opts.reduceMotion && !opts.alreadyShown && !opts.launchedForSos;
}
