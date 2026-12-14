/**
 * §99 step 3, A5 (U020) and A4 (U013): live-location durations and the stale state of the live-location card.
 *
 * A5: 30 min and 4 h join 15 min / 1 h / 8 h. They stay inside the 8 h cap, so an older build (whose parseLiveMeta is
 * the same function with the same LIVE_MAX_MS) accepts them; the old-build check below is a frozen copy of that rule.
 * A4: a share that is still "live" but whose last update is older than 2 × LIVE_UPDATE_EVERY_MS is shown as stale
 * (grey dot, "last update N min ago"), never as a fresh live position.
 */
import { LIVE_DURATIONS_MS, LIVE_MAX_MS, LIVE_UPDATE_EVERY_MS, parseLiveMeta } from '../src/mesh/ChatRich';
import { liveCardState, liveDurationLabel } from '../src/features/chat/liveCardModel';
import { step3Strings } from '../src/i18n/step3Strings';
import * as fs from 'fs';
import * as path from 'path';

/** Frozen copy of parseLiveMeta's acceptance rule as shipped in builds before this change (8 h cap + 2 min skew). */
function oldBuildAccepts(until: number, ts: number): boolean {
  const OLD_MAX = 8 * 3600_000;
  const SKEW = 2 * 60_000;
  return Number.isFinite(until) && until > ts && until <= ts + OLD_MAX + SKEW;
}

describe('A5: live-location durations', () => {
  it('offers 15 min, 30 min, 1 h, 4 h and 8 h, in order', () => {
    expect([...LIVE_DURATIONS_MS]).toEqual([15 * 60_000, 30 * 60_000, 60 * 60_000, 4 * 3600_000, 8 * 3600_000]);
  });

  it('every duration is within the cap, so new and older builds accept the announce', () => {
    const ts = 1_800_000_000_000;
    for (const ms of LIVE_DURATIONS_MS) {
      expect(ms).toBeLessThanOrEqual(LIVE_MAX_MS);
      expect(parseLiveMeta({ until: ts + ms }, ts)).toEqual({ until: ts + ms });
      expect(oldBuildAccepts(ts + ms, ts)).toBe(true);
    }
  });

  it('every duration has a label in en, ar and ur (other languages fall back to English)', () => {
    for (const lang of ['en', 'ar', 'ur', 'fr'] as const) {
      const labels = LIVE_DURATIONS_MS.map((ms) => liveDurationLabel(ms, lang));
      for (const l of labels) expect(l && l.trim().length).toBeTruthy();
      expect(new Set(labels).size).toBe(LIVE_DURATIONS_MS.length);
    }
    expect(liveDurationLabel(30 * 60_000, 'ar')).toBe(step3Strings('ar').live30m);
    expect(liveDurationLabel(4 * 3600_000, 'ur')).toBe(step3Strings('ur').live4h);
    expect(liveDurationLabel(30 * 60_000, 'fr')).toBe(step3Strings('en').live30m);
  });

  it('the duration sheet labels each row from its own duration, not from a parallel array', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/components/chat/RichBubbles.tsx'), 'utf8');
    expect(src).toMatch(/liveDurationLabel\(ms,/);
    expect(src).not.toMatch(/const labels = \[c\.live15m, c\.live1h, c\.live8h\]/);
  });
});

describe('A4: live-location card stale state', () => {
  const now = 1_800_000_000_000;
  const live = (updatedAgoMs: number, extra: Partial<{ until: number; ended: boolean }> = {}) => ({
    until: now + 3600_000,
    lat: 21.4,
    lng: 39.8,
    updatedMs: now - updatedAgoMs,
    ...extra,
  });

  it('a recent update is live and fresh', () => {
    expect(liveCardState(live(30_000), now)).toEqual({ active: true, stale: false, agoMs: 30_000 });
  });

  it('exactly 2 × the update interval is still fresh; past it the card is stale', () => {
    expect(liveCardState(live(2 * LIVE_UPDATE_EVERY_MS), now).stale).toBe(false);
    expect(liveCardState(live(2 * LIVE_UPDATE_EVERY_MS + 1), now)).toEqual({ active: true, stale: true, agoMs: 2 * LIVE_UPDATE_EVERY_MS + 1 });
  });

  it('an ended or expired share is not active and never stale', () => {
    expect(liveCardState(live(10 * 60_000, { ended: true }), now)).toEqual({ active: false, stale: false, agoMs: 10 * 60_000 });
    expect(liveCardState(live(10 * 60_000, { until: now - 1 }), now).active).toBe(false);
    expect(liveCardState(live(10 * 60_000, { until: now - 1 }), now).stale).toBe(false);
  });

  it('a share without an update time falls back to stale only by its age (never a negative age)', () => {
    expect(liveCardState({ until: now + 60_000, updatedMs: now + 5_000 }, now).agoMs).toBe(0);
    expect(liveCardState({ until: now + 60_000 }, now)).toEqual({ active: true, stale: false, agoMs: null });
  });

  it('the card uses the stale state: grey dot and a localised "last update" line', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/components/chat/RichBubbles.tsx'), 'utf8');
    expect(src).toMatch(/liveCardState\(live, now\)/);
    expect(src).toMatch(/active && !card\.stale \? PlatinumTheme\.colors\.emerald/);
    expect(src).toMatch(/liveLastUpdate/);
    for (const lang of ['en', 'ar', 'ur']) expect(step3Strings(lang).liveLastUpdate).toContain('{ago}');
  });
});

describe('A4: family-live relative times are localised', () => {
  it('uses the shared agoText with the locale strings, not English literals', () => {
    const src = fs.readFileSync(path.join(__dirname, '../app/(modals)/family-live.tsx'), 'utf8');
    expect(src).not.toMatch(/s ago`/);
    expect(src).not.toMatch(/m ago`/);
    expect(src).toMatch(/agoText\(/);
  });
});
