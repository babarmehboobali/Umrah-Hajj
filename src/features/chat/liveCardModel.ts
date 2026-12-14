/**
 * §99 step 3, A4 (U013) and A5 (U020): pure helpers for the live-location card and the duration sheet.
 *
 * - A share is "stale" while it is still live but no position update arrived for more than 2 × LIVE_UPDATE_EVERY_MS
 *   (the sender went out of range, the app was closed or location stopped). The card then greys its dot and says
 *   "last update N min ago", so an old position is never shown as a live one.
 * - Duration labels: 15 min / 1 h / 8 h come from the 26-locale chat table; 30 min and 4 h (A5) from the small
 *   step-3 table (en/ar/ur, English fallback).
 */
import type { SupportedLanguage } from '@/types';
import { LIVE_UPDATE_EVERY_MS, isLiveActive } from '@/mesh/ChatRich';
import { chatT } from '@/i18n/chat';
import { step3Strings } from '@/i18n/step3Strings';

export const LIVE_STALE_AFTER_MS = 2 * LIVE_UPDATE_EVERY_MS;

export interface LiveCardState {
  active: boolean;
  stale: boolean;
  /** Age of the last position update, or null when the share never carried one. */
  agoMs: number | null;
}

export function liveCardState(live: { until: number; ended?: boolean; updatedMs?: number }, now: number): LiveCardState {
  const active = isLiveActive(live, now);
  const agoMs = typeof live.updatedMs === 'number' && Number.isFinite(live.updatedMs) ? Math.max(0, now - live.updatedMs) : null;
  return { active, stale: active && agoMs !== null && agoMs > LIVE_STALE_AFTER_MS, agoMs };
}

export function liveDurationLabel(ms: number, language: SupportedLanguage | string): string {
  const c = chatT(language as SupportedLanguage);
  const s = step3Strings(language);
  switch (ms) {
    case 15 * 60_000:
      return c.live15m;
    case 30 * 60_000:
      return s.live30m;
    case 60 * 60_000:
      return c.live1h;
    case 4 * 3600_000:
      return s.live4h;
    case 8 * 3600_000:
      return c.live8h;
    default:
      return `${Math.round(ms / 60_000)} min`;
  }
}
