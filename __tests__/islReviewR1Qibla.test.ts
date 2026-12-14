// Copied verbatim from the ISL review r1 probe stage-ISL-isolated/review-r1/probes/probeQiblaTruthfulness.test.ts (regression test for fix r1).
/**
 * Review probe (ISL review r1): Qibla states and truthful uncertainty.
 * useQiblaCompass passes accuracyDeg: null always, and accuracyLevel stays null unless location permission is already
 * granted (expo-location heading). So the common path is magnetometer-only: level null, steady samples.
 * Requirement ISL-OD-6: "uncertainty shown in degrees"; owner: "truthful uncertainty".
 */
import { qiblaSensorState, qiblaStatusText } from '@/features/worship/qiblaSensorState';

const now = 1_000_000;
const base = { available: true, accuracyLevel: null, accuracyDeg: null, fieldMicroTesla: 45, headingSamplesDeg: [100, 101, 100, 99, 100], calibrationStartedAtMs: null, nowMs: now } as const;

describe('probe: Qibla truthfulness', () => {
  it('state machine covers the five required states plus unavailable', () => {
    expect(qiblaSensorState({ ...base, accuracyLevel: 0 }).state).toBe('uncalibrated');
    expect(qiblaSensorState({ ...base, accuracyLevel: 2, calibrationStartedAtMs: now - 1000 }).state).toBe('calibrating');
    expect(qiblaSensorState({ ...base, accuracyLevel: 1 }).state).toBe('low_accuracy');
    expect(qiblaSensorState({ ...base, fieldMicroTesla: 120 }).state).toBe('interference');
    expect(qiblaSensorState({ ...base, accuracyLevel: 3 }).state).toBe('ok');
    expect(qiblaSensorState({ ...base, accuracyLevel: 3 }).uncertaintyDeg).toBe(20);
    expect(qiblaSensorState({ ...base, available: false }).state).toBe('unavailable');
  });
  it('jittery heading widens uncertainty and drops to low accuracy', () => {
    const r = qiblaSensorState({ ...base, accuracyLevel: 3, headingSamplesDeg: [0, 40, 80, 20, 60] });
    expect(r.state).toBe('low_accuracy');
    expect(r.uncertaintyDeg!).toBeGreaterThan(20);
  });
  it('DEFECT CHECK: magnetometer-only path (no platform accuracy) must not claim "ok"/"Compass ready" without a degree bound', () => {
    const r = qiblaSensorState(base);
    const txt = qiblaStatusText(r, 'en');
    // Truthful: either a non-ok state, or an ok state with a numeric uncertainty in degrees.
    const truthful = r.state !== 'ok' || r.uncertaintyDeg != null;
    if (!truthful) {
      // eslint-disable-next-line no-console
      console.log(`magnetometer-only shows: "${txt.state}" + "${txt.uncertainty}"`);
    }
    expect(truthful).toBe(true);
  });
});
