/**
 * ISL fix r2: R2-6, the duplicate-tap guard inside applySensorEstimate ("Use estimate").
 */
import * as fs from 'fs';
import * as path from 'path';
import { useRitualStore } from '@/store/useRitualStore';

const ROOT = path.resolve(__dirname, '..');

describe('R2-6: "Use estimate" has the duplicate-tap guard', () => {
  beforeEach(() => {
    useRitualStore.getState().resetTawafCount();
    useRitualStore.getState().resetSaiCount();
    useRitualStore.setState({ sensorEstimateLaps: 0, phase: 'tawaf' });
  });
  it('returns true for the first tap and false for a duplicate (Tawaf and Sa’i)', () => {
    useRitualStore.setState({ sensorEstimateLaps: 3 });
    expect(useRitualStore.getState().applySensorEstimate('tawaf', 30_000)).toBe(true);
    expect(useRitualStore.getState().applySensorEstimate('tawaf', 30_100)).toBe(false);
    expect(useRitualStore.getState().tawafLap).toBe(1);
    expect(useRitualStore.getState().sensorEstimateLaps).toBe(2);
    useRitualStore.setState({ sensorEstimateLaps: 2, phase: 'sai' });
    expect(useRitualStore.getState().applySensorEstimate('sai', 60_000)).toBe(true);
    expect(useRitualStore.getState().applySensorEstimate('sai', 60_200)).toBe(false);
    expect(useRitualStore.getState().saiLap).toBe(1);
  });
  it('taps far enough apart both count; no pending estimate returns false', () => {
    useRitualStore.setState({ sensorEstimateLaps: 2 });
    expect(useRitualStore.getState().applySensorEstimate('tawaf', 70_000)).toBe(true);
    expect(useRitualStore.getState().applySensorEstimate('tawaf', 72_000)).toBe(true);
    expect(useRitualStore.getState().applySensorEstimate('tawaf', 74_000)).toBe(false);
    expect(useRitualStore.getState().tawafLap).toBe(2);
  });
  it('the Tawaf screen reports an ignored estimate tap', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/(tabs)/tawaf.tsx'), 'utf8');
    expect(src).toMatch(/if \(!applySensorEstimate\([^)]*Date\.now\(\)\)\) \{\s*setUndoNote\(pt\.counterDuplicateIgnored\)/);
  });
});

