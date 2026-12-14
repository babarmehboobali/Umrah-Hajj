/**
 * ISL-OD-6 mandatory correction: Qibla sensor and calibration states with truthful uncertainty in degrees.
 * Before: raw magnetometer heading, no accuracy/calibration state, a default city used silently without GPS.
 */
import * as fs from 'fs';
import * as path from 'path';
import { qiblaSensorState, circularSpreadDeg, qiblaStatusText, type QiblaSensorInput } from '@/features/worship/qiblaSensorState';

const base: QiblaSensorInput = {
  available: true,
  accuracyLevel: 3,
  accuracyDeg: null,
  fieldMicroTesla: 42,
  headingSamplesDeg: [100, 101, 99, 100, 100],
  calibrationStartedAtMs: null,
  nowMs: 1_000_000,
};

describe('ISL-OD-6 Qibla sensor states', () => {
  it('ok, with a stated uncertainty', () => {
    const r = qiblaSensorState(base);
    expect(r.state).toBe('ok');
    expect(r.uncertaintyDeg).toBeGreaterThan(0);
    // expo-location documents level 3 as < 20° uncertainty (iOS); the app shows that bound, not a smaller guess.
    expect(r.uncertaintyDeg).toBe(20);
  });
  it('uncalibrated when the platform reports accuracy 0 (unreliable)', () => {
    const r = qiblaSensorState({ ...base, accuracyLevel: 0 });
    expect(r.state).toBe('uncalibrated');
    expect(r.uncertaintyDeg).toBeNull();
  });
  it('calibrating while the user does the figure-of-eight and accuracy is not yet high', () => {
    const r = qiblaSensorState({ ...base, accuracyLevel: 1, calibrationStartedAtMs: base.nowMs - 5_000 });
    expect(r.state).toBe('calibrating');
    // Calibration ends when accuracy is high, or after the timeout.
    expect(qiblaSensorState({ ...base, accuracyLevel: 3, calibrationStartedAtMs: base.nowMs - 5_000 }).state).toBe('ok');
    expect(qiblaSensorState({ ...base, accuracyLevel: 1, calibrationStartedAtMs: base.nowMs - 60_000 }).state).toBe('low_accuracy');
  });
  it('low accuracy for platform level 1, or a jittery heading', () => {
    const low = qiblaSensorState({ ...base, accuracyLevel: 1 });
    expect(low.state).toBe('low_accuracy');
    expect(low.uncertaintyDeg).toBeGreaterThanOrEqual(30);
    const jitter = qiblaSensorState({ ...base, headingSamplesDeg: [10, 60, 330, 100, 200] });
    expect(jitter.state).toBe('low_accuracy');
  });
  it('interference when the magnetic field is outside the Earth’s range (about 20–70 µT)', () => {
    expect(qiblaSensorState({ ...base, fieldMicroTesla: 140 }).state).toBe('interference');
    expect(qiblaSensorState({ ...base, fieldMicroTesla: 8 }).state).toBe('interference');
    expect(qiblaSensorState({ ...base, fieldMicroTesla: 140 }).uncertaintyDeg).toBeNull();
  });
  it('unavailable without a magnetometer', () => {
    expect(qiblaSensorState({ ...base, available: false }).state).toBe('unavailable');
  });
  it('uses the platform accuracy in degrees when given (iOS), never smaller than the observed spread', () => {
    expect(qiblaSensorState({ ...base, accuracyLevel: null, accuracyDeg: 12 }).uncertaintyDeg).toBe(12);
    const r = qiblaSensorState({ ...base, accuracyLevel: null, accuracyDeg: 3, headingSamplesDeg: [90, 98, 104, 92, 100] });
    expect(r.uncertaintyDeg!).toBeGreaterThanOrEqual(Math.round(2 * circularSpreadDeg([90, 98, 104, 92, 100])));
  });
  it('circular spread handles the 0/360 wrap', () => {
    expect(circularSpreadDeg([359, 1, 0, 358, 2])).toBeLessThan(3);
  });
  it('every state has text, and the uncertainty is written in degrees (en, ar, ur)', () => {
    for (const lang of ['en', 'ar', 'ur']) {
      for (const st of ['unavailable', 'uncalibrated', 'calibrating', 'low_accuracy', 'interference', 'ok'] as const) {
        expect(qiblaStatusText({ state: st, uncertaintyDeg: 20 }, lang).state.length).toBeGreaterThan(0);
      }
      expect(qiblaStatusText({ state: 'ok', uncertaintyDeg: 20 }, lang).uncertainty).toMatch(/±20°/);
    }
  });
  it('the Qibla screen shows the sensor state and no longer falls back silently', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'app', '(tabs)', 'guide.tsx'), 'utf8');
    expect(src).toMatch(/useQiblaCompass\(/);
    expect(src).toMatch(/qiblaNoLocation/);
    expect(src).toMatch(/qiblaLimitMagnetic/);
  });
});
