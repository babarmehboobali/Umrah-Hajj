/** v11.2.0 in-app review — PURE gating (unit-tested in __tests__/reviewGate.test.ts). */
export const REVIEW_MIN_INSTALL_DAYS = 3;
export const REVIEW_MIN_LAUNCHES = 5;
export const REVIEW_COOLDOWN_DAYS = 90;
/** No prompt within this window after an error the user saw. */
export const REVIEW_ERROR_QUIET_MS = 24 * 3600_000;
export const REVIEW_SESSIONS_FOR_PROMPT = 3;
const DAY = 24 * 3600_000;

export type PositiveMoment = 'umrah_finished' | 'group_reunited' | 'session_success' | 'pending';

export interface ReviewState {
  installedAtMs: number;
  launches: number;
  lastAskedMs: number | null;
  lastErrorMs: number | null;
  successfulSessions: number;
  /** a positive moment happened on a sacred/SOS screen; ask later on a normal screen */
  pending: boolean;
}

export function initialReviewState(now: number): ReviewState {
  return { installedAtMs: now, launches: 0, lastAskedMs: null, lastErrorMs: null, successfulSessions: 0, pending: false };
}

export type ReviewDecision =
  | { ask: true }
  | { ask: false; reason: 'too_new' | 'few_launches' | 'cooldown' | 'recent_error' | 'sensitive_screen' | 'not_positive' };

export function shouldAskForReview(st: ReviewState, moment: PositiveMoment, now: number, sensitiveScreen: boolean): ReviewDecision {
  if (moment === 'session_success' && st.successfulSessions < REVIEW_SESSIONS_FOR_PROMPT) return { ask: false, reason: 'not_positive' };
  if (moment === 'pending' && !st.pending) return { ask: false, reason: 'not_positive' };
  if (now - st.installedAtMs < REVIEW_MIN_INSTALL_DAYS * DAY) return { ask: false, reason: 'too_new' };
  if (st.launches < REVIEW_MIN_LAUNCHES) return { ask: false, reason: 'few_launches' };
  if (st.lastAskedMs !== null && now - st.lastAskedMs < REVIEW_COOLDOWN_DAYS * DAY) return { ask: false, reason: 'cooldown' };
  if (st.lastErrorMs !== null && now - st.lastErrorMs < REVIEW_ERROR_QUIET_MS) return { ask: false, reason: 'recent_error' };
  if (sensitiveScreen) return { ask: false, reason: 'sensitive_screen' };
  return { ask: true };
}

/** State after a decision (pending is remembered only when the sensitive screen was the only blocker). */
export function afterDecision(st: ReviewState, d: ReviewDecision, now: number): ReviewState {
  if (d.ask) return { ...st, lastAskedMs: now, pending: false };
  if (d.reason === 'sensitive_screen') return { ...st, pending: true };
  return st;
}

export const ANDROID_PACKAGE = 'com.smartpathapps.umrahoffline';
export const PLAY_MARKET_URL = `market://details?id=${ANDROID_PACKAGE}`;
export const PLAY_WEB_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
