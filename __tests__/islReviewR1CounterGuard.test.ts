// Copied verbatim from the ISL review r1 probe stage-ISL-isolated/review-r1/probes/probeCounterGuard.test.ts (regression test for fix r1).
/**
 * Review probe (ISL review r1): manual counters.
 * - Sa'i: length 1 Safa→Marwa, 7th ends at Marwa.
 * - Persistence: counts and last-tap times are in the persisted subset; the advisory sensor estimate is not.
 * - Duplicate-tap guard: is it enforced for every manual increment path? The guard lives only in app/(tabs)/tawaf.tsx;
 *   src/components/ElderlyModeOverlay.tsx (the large-button counter for elderly users) calls the store directly.
 */
import * as fs from 'fs';
import * as path from 'path';
import { saiLeg, saiEndpointAfter, isDuplicateTap } from '@/features/worship/ritualCounterModel';
import { useRitualStore } from '@/store/useRitualStore';

const ROOT = path.join(__dirname, '..');

describe('probe: counters', () => {
  it('Sa’i legs alternate Safa→Marwa first and end at Marwa', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(saiLeg)).toEqual(['safa_to_marwa', 'marwa_to_safa', 'safa_to_marwa', 'marwa_to_safa', 'safa_to_marwa', 'marwa_to_safa', 'safa_to_marwa']);
    expect(saiEndpointAfter(0)).toBe('safa');
    expect(saiEndpointAfter(7)).toBe('marwa');
  });
  it('persisted subset holds counts and last-tap times, not the sensor estimate', () => {
    const st = useRitualStore.getState();
    const p = (useRitualStore.persist.getOptions().partialize as (s: typeof st) => Record<string, unknown>)(st);
    for (const k of ['tawafLap', 'saiLap', 'tawafLastTapAtMs', 'saiLastTapAtMs', 'phase']) expect(p).toHaveProperty(k);
    expect(p).not.toHaveProperty('sensorEstimateLaps');
  });
  it('clock going backwards does not block taps forever', () => {
    expect(isDuplicateTap(10_000, 5_000)).toBe(false);
  });
  it('DEFECT CHECK: two rapid manual taps through every UI increment path count once', () => {
    // Store-level: a double tap 100 ms apart (what ElderlyModeOverlay.onTap does: no nowMs, no guard).
    useRitualStore.setState({ tawafLap: 0, tawafLastTapAtMs: null, sensorEstimateLaps: 0, phase: 'tawaf' });
    useRitualStore.getState().incrementTawafLap(1_000);
    useRitualStore.getState().incrementTawafLap(1_100);
    const storeGuarded = useRitualStore.getState().tawafLap === 1;
    const elderly = fs.readFileSync(path.join(ROOT, 'src', 'components', 'ElderlyModeOverlay.tsx'), 'utf8');
    const elderlyGuarded = /isDuplicateTap|DUPLICATE_TAP_MS/.test(elderly);
    // eslint-disable-next-line no-console
    console.log(`store-level guard: ${storeGuarded}; ElderlyModeOverlay guard: ${elderlyGuarded}`);
    expect(storeGuarded || elderlyGuarded).toBe(true);
  });
});
