/**
 * ISL fix r1, D5: when the platform gives no compass accuracy (the magnetometer-only path, which useQiblaCompass
 * always takes until location permission is granted), the state is never "ok". It is low accuracy, and the screen
 * says plainly that accuracy is unknown, without the "Compass ready" wording.
 */
import { qiblaSensorState, qiblaStatusText, type QiblaSensorInput } from '@/features/worship/qiblaSensorState';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

const magOnly: QiblaSensorInput = {
  available: true,
  accuracyLevel: null,
  accuracyDeg: null,
  fieldMicroTesla: 45,
  headingSamplesDeg: [100, 101, 100, 99, 100],
  calibrationStartedAtMs: null,
  nowMs: 1_000_000,
};

describe('D5 Qibla with no platform accuracy', () => {
  it('steady magnetometer-only heading is low accuracy, never ok', () => {
    const r = qiblaSensorState(magOnly);
    expect(r.state).toBe('low_accuracy');
    expect(r.uncertaintyDeg).toBeNull();
  });

  it('after calibration times out it is still not ok', () => {
    expect(qiblaSensorState({ ...magOnly, calibrationStartedAtMs: magOnly.nowMs - 60_000 }).state).toBe('low_accuracy');
  });

  for (const lang of ['en', 'ar', 'ur', 'fr']) {
    it(`${lang}: says accuracy is unknown and never shows the "ready" wording`, () => {
      const s = pilgrimToolsStrings(lang);
      const txt = qiblaStatusText(qiblaSensorState(magOnly), lang);
      expect(txt.state).not.toBe(s.qiblaStateOk);
      expect(txt.state).toBe(s.qiblaStateAccuracyUnknown);
      expect(txt.uncertainty).toBe(s.qiblaUncertaintyUnknown);
    });
  }

  it('with a platform accuracy level the ok state and its degree bound are unchanged', () => {
    const r = qiblaSensorState({ ...magOnly, accuracyLevel: 3 });
    expect(r).toEqual({ state: 'ok', uncertaintyDeg: 20 });
  });
});
