/**
 * ISL fix r1, D6: the duplicate-tap guard lives in the store's incrementTawafLap / incrementSaiLap, so every caller
 * is guarded, including the elderly-mode large counter (which calls the store with no time argument).
 */
import * as fs from 'fs';
import * as path from 'path';
import { useRitualStore } from '@/store/useRitualStore';
import { DUPLICATE_TAP_MS } from '@/features/worship/ritualCounterModel';

const reset = () =>
  useRitualStore.setState({ tawafLap: 0, saiLap: 0, tawafLastTapAtMs: null, saiLastTapAtMs: null, sensorEstimateLaps: 0, phase: 'tawaf' });

describe('D6 duplicate-tap guard in the store', () => {
  beforeEach(reset);
  afterEach(() => jest.useRealTimers());

  it('Tawaf: a second tap within the guard window is ignored and reported', () => {
    const st = useRitualStore.getState();
    expect(st.incrementTawafLap(10_000)).toBe(true);
    expect(useRitualStore.getState().incrementTawafLap(10_000 + DUPLICATE_TAP_MS - 1)).toBe(false);
    expect(useRitualStore.getState().tawafLap).toBe(1);
    expect(useRitualStore.getState().incrementTawafLap(10_000 + DUPLICATE_TAP_MS)).toBe(true);
    expect(useRitualStore.getState().tawafLap).toBe(2);
  });

  it('Sa’i: a second tap within the guard window is ignored', () => {
    useRitualStore.setState({ phase: 'sai' });
    expect(useRitualStore.getState().incrementSaiLap(50_000)).toBe(true);
    expect(useRitualStore.getState().incrementSaiLap(50_100)).toBe(false);
    expect(useRitualStore.getState().saiLap).toBe(1);
  });

  it('elderly-mode path (no time argument, Date.now): two taps 100 ms apart count once', () => {
    jest.useFakeTimers({ now: 2_000_000 });
    useRitualStore.getState().incrementTawafLap();
    jest.setSystemTime(2_000_100);
    useRitualStore.getState().incrementTawafLap();
    expect(useRitualStore.getState().tawafLap).toBe(1);
    useRitualStore.setState({ phase: 'sai' });
    useRitualStore.getState().incrementSaiLap();
    jest.setSystemTime(2_000_200);
    useRitualStore.getState().incrementSaiLap();
    expect(useRitualStore.getState().saiLap).toBe(1);
  });

  it('a clock that went backwards does not block taps', () => {
    useRitualStore.getState().incrementTawafLap(10_000);
    expect(useRitualStore.getState().incrementTawafLap(5_000)).toBe(true);
    expect(useRitualStore.getState().tawafLap).toBe(2);
  });

  it('the elderly overlay speaks the new count only when the tap was counted', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'ElderlyModeOverlay.tsx'), 'utf8');
    expect(src).toMatch(/const counted = sai \? r\.incrementSaiLap\(\) : r\.incrementTawafLap\(\);/);
    expect(src).toMatch(/if \(!counted\) return;/);
  });
});
