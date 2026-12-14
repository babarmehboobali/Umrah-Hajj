/**
 * Directive §6C manual Tawaf and Sa'i counters (content/HAJJ-UMRAH-GUIDE-SOURCES.md §5): manual taps are the only
 * source of truth; persisted and restart-safe (ask to confirm a saved count); Sa'i starts at Safa and the 7th length
 * ends at Marwa; the sensor estimate is shown separately and is advisory only (it never changes the count by itself).
 * Before: the sensor auto-lap called incrementTawafLap/incrementSaiLap directly.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  counterReduce,
  DUPLICATE_TAP_MS,
  saiLeg,
  saiLegLabel,
  saiEndpointAfter,
  needsResumeConfirmation,
  counterA11yLabel,
  counterLimitations,
} from '@/features/worship/ritualCounterModel';
import { useRitualStore } from '@/store/useRitualStore';

describe('counter rules (AT-CNT-01..04)', () => {
  it('increments to 7 and caps; undo goes back one; reset needs confirmation', () => {
    let s = { count: 0, lastTapAtMs: null as number | null };
    for (let i = 0; i < 9; i++) s = counterReduce(s, { type: 'increment', nowMs: 10_000 * (i + 1) }).state;
    expect(s.count).toBe(7);
    expect(counterReduce(s, { type: 'increment', nowMs: 1e9 }).result).toBe('at_max');
    s = counterReduce(s, { type: 'undo' }).state;
    expect(s.count).toBe(6);
    expect(counterReduce({ count: 0, lastTapAtMs: null }, { type: 'undo' }).state.count).toBe(0);
    expect(counterReduce(s, { type: 'reset', confirmed: false })).toEqual({ state: s, result: 'needs_confirmation' });
    expect(counterReduce(s, { type: 'reset', confirmed: true }).state.count).toBe(0);
  });
  it('ignores a second tap within 1.5 s as a duplicate', () => {
    const a = counterReduce({ count: 2, lastTapAtMs: 1000 }, { type: 'increment', nowMs: 1000 + DUPLICATE_TAP_MS - 1 });
    expect(a.result).toBe('ignored_duplicate');
    expect(a.state.count).toBe(2);
    expect(counterReduce({ count: 2, lastTapAtMs: 1000 }, { type: 'increment', nowMs: 1000 + DUPLICATE_TAP_MS }).state.count).toBe(3);
  });
  it('labels for screen readers in en, ar and ur', () => {
    expect(counterA11yLabel('tawaf', 3, 'en')).toBe('Tawaf, circuit 3 of 7 recorded');
    expect(counterA11yLabel('sai', 3, 'ar')).toContain('3');
    expect(counterA11yLabel('sai', 3, 'ur')).toContain('3');
  });
});

describe('Sa’i starts at Safa and the 7th length ends at Marwa', () => {
  it('legs alternate starting at Safa', () => {
    expect(saiLeg(1)).toBe('safa_to_marwa');
    expect(saiLeg(2)).toBe('marwa_to_safa');
    expect(saiLeg(7)).toBe('safa_to_marwa');
    expect(saiEndpointAfter(7)).toBe('marwa');
    expect(saiEndpointAfter(0)).toBe('safa');
    expect(saiEndpointAfter(2)).toBe('safa');
    // ISL fix r2 (R2-1): the leg wording is a gated ritual note; read it through the internal review channel.
    expect(saiLegLabel(0, 'en', 'internal-review')).toBe('Length 1: Safa → Marwa');
    expect(saiLegLabel(1, 'en', 'internal-review')).toBe('Length 2: Marwa → Safa');
    expect(saiLegLabel(7, 'en', 'internal-review')).toMatch(/ends at Marwa/);
    expect(saiLegLabel(0, 'en', 'release')).toBeNull();
  });
});

describe('limitations shown on screen', () => {
  it('lists the manual-only, tap-when, unsure and sensor statements', () => {
    // Fix r1, owner policy (a): the tap-when and unsure notes are ritual instruction notes, shown in the internal
    // review build and, in a release build, only once approved (islFixR1ReligiousTextGate covers release).
    const t = counterLimitations('tawaf', 'en', 'internal-review').join(' ');
    expect(t).toMatch(/only records the taps/);
    expect(t).toMatch(/Black Stone line/);
    expect(t).toMatch(/scholar/);
    expect(t).toMatch(/advisory only/);
    expect(counterLimitations('sai', 'en', 'internal-review').join(' ')).toMatch(/far hill/);
  });
});

describe('restart safety and advisory sensor (store)', () => {
  beforeEach(() => {
    useRitualStore.setState({ tawafLap: 0, saiLap: 0, tawafLastTapAtMs: null, saiLastTapAtMs: null, sensorEstimateLaps: 0, phase: 'tawaf' });
  });
  it('asks to confirm a saved in-progress count after a restart (never resets silently)', () => {
    expect(needsResumeConfirmation(0)).toBe(false);
    expect(needsResumeConfirmation(3)).toBe(true);
    expect(needsResumeConfirmation(7)).toBe(false);
  });
  it('persists the counts and the time of the last tap', () => {
    useRitualStore.getState().incrementTawafLap(5_000);
    const st = useRitualStore.getState();
    expect(st.tawafLastTapAtMs).toBe(5_000);
    const persisted = (useRitualStore.persist.getOptions().partialize as (s: typeof st) => Record<string, unknown>)(st);
    expect(persisted).toEqual(expect.objectContaining({ tawafLap: 1, tawafLastTapAtMs: 5_000, saiLastTapAtMs: null }));
    expect(persisted).not.toHaveProperty('sensorEstimateLaps');
  });
  it('a sensor-proposed lap does not change the count until the user confirms it', () => {
    useRitualStore.getState().recordSensorLap();
    useRitualStore.getState().recordSensorLap();
    expect(useRitualStore.getState().tawafLap).toBe(0);
    expect(useRitualStore.getState().sensorEstimateLaps).toBe(2);
    useRitualStore.getState().applySensorEstimate('tawaf', 9_000);
    expect(useRitualStore.getState().tawafLap).toBe(1);
    expect(useRitualStore.getState().sensorEstimateLaps).toBe(1);
    useRitualStore.getState().incrementTawafLap(20_000);
    expect(useRitualStore.getState().sensorEstimateLaps).toBe(0);
  });
  it('the screen no longer lets the sensor increment the count directly', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'app', '(tabs)', 'tawaf.tsx'), 'utf8');
    const line = src.split('\n').find((l) => l.includes('onLapCompleted'))!;
    expect(line).not.toMatch(/increment(Sai|Tawaf)Lap/);
    expect(line).toMatch(/recordSensorLap/);
    expect(src).toMatch(/counterLimitations\(/);
    expect(src).toMatch(/needsResumeConfirmation\(/);
  });
});
