/**
 * ISL-OD-6 (owner decision 2026-12-08): Qibla compass sensor and calibration states with a truthful uncertainty.
 * Pure; the hook useQiblaCompass feeds it.
 *
 * Inputs and their limits (stated honestly):
 * - `accuracyLevel` is the compass calibration level from expo-location's heading (0 none, 1 low, 2 medium, 3 high).
 *   expo-location documents the iOS meaning as 3: < 20°, 2: < 35°, 1: < 50°, 0: > 50° uncertainty; Android does not
 *   define its levels in degrees. The same upper bounds are used on both platforms: 3 → ±20°, 2 → ±35°, 1 → ±50°,
 *   0 → unknown. They are upper-bound estimates, not measurements.
 * - `accuracyDeg` is used as-is where the platform reports degrees (iOS).
 * - The Earth's field is roughly 25–65 µT; outside 20–70 µT something nearby is disturbing the compass.
 * - A heading that jumps around (circular spread) widens the uncertainty: never below 2 × the observed spread.
 * - With neither (magnetometer only), the state is low accuracy with an unknown uncertainty, never "ok" (fix r1, D5).
 * - The bearing to the Kaaba itself is exact great-circle mathematics; the uncertainty is about the phone's heading.
 */
import { fill, pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

export type QiblaSensorStateId = 'unavailable' | 'uncalibrated' | 'calibrating' | 'low_accuracy' | 'interference' | 'ok';

export interface QiblaSensorInput {
  available: boolean;
  accuracyLevel: 0 | 1 | 2 | 3 | null;
  accuracyDeg: number | null;
  fieldMicroTesla: number | null;
  headingSamplesDeg: readonly number[];
  calibrationStartedAtMs: number | null;
  nowMs: number;
}

export interface QiblaSensorResult {
  state: QiblaSensorStateId;
  /** Estimated heading uncertainty, ± degrees; null when it cannot be estimated. */
  uncertaintyDeg: number | null;
}

export const FIELD_MIN_UT = 20;
export const FIELD_MAX_UT = 70;
export const CALIBRATION_TIMEOUT_MS = 30_000;
export const JITTER_LOW_ACCURACY_DEG = 15;
const LEVEL_BOUND_DEG: Record<1 | 2 | 3, number> = { 3: 20, 2: 35, 1: 50 };

/** Circular standard deviation of headings, in degrees (0 for fewer than 2 samples). */
export function circularSpreadDeg(samples: readonly number[]): number {
  if (samples.length < 2) return 0;
  let s = 0;
  let c = 0;
  for (const d of samples) {
    s += Math.sin((d * Math.PI) / 180);
    c += Math.cos((d * Math.PI) / 180);
  }
  const R = Math.min(1, Math.sqrt(s * s + c * c) / samples.length);
  if (R <= 0) return 180;
  return (Math.sqrt(-2 * Math.log(R)) * 180) / Math.PI;
}

export function qiblaSensorState(i: QiblaSensorInput): QiblaSensorResult {
  if (!i.available) return { state: 'unavailable', uncertaintyDeg: null };
  if (i.fieldMicroTesla != null && (i.fieldMicroTesla < FIELD_MIN_UT || i.fieldMicroTesla > FIELD_MAX_UT)) {
    return { state: 'interference', uncertaintyDeg: null };
  }
  const spread = circularSpreadDeg(i.headingSamplesDeg);
  const calibrating =
    i.calibrationStartedAtMs != null && i.nowMs - i.calibrationStartedAtMs < CALIBRATION_TIMEOUT_MS && i.accuracyLevel !== 3;
  let base: number | null = null;
  if (i.accuracyDeg != null && Number.isFinite(i.accuracyDeg) && i.accuracyDeg >= 0) base = i.accuracyDeg;
  else if (i.accuracyLevel != null && i.accuracyLevel > 0) base = LEVEL_BOUND_DEG[i.accuracyLevel as 1 | 2 | 3];
  const uncertainty = base == null ? null : Math.max(Math.round(base), Math.round(2 * spread));
  if (calibrating) return { state: 'calibrating', uncertaintyDeg: uncertainty };
  if (i.accuracyLevel === 0 || (base == null && i.headingSamplesDeg.length === 0)) return { state: 'uncalibrated', uncertaintyDeg: null };
  // ISL fix r1 (D5): no platform accuracy (the magnetometer-only path) is never "ok". A steady heading says nothing
  // about calibration or hard-iron offsets, so the state is low accuracy and the uncertainty is stated as unknown.
  if (base == null) return { state: 'low_accuracy', uncertaintyDeg: null };
  if (i.accuracyLevel === 1 || spread > JITTER_LOW_ACCURACY_DEG) return { state: 'low_accuracy', uncertaintyDeg: uncertainty };
  return { state: 'ok', uncertaintyDeg: uncertainty };
}

export function qiblaStatusText(r: QiblaSensorResult, language: string): { state: string; uncertainty: string } {
  const s = pilgrimToolsStrings(language);
  const state =
    r.state === 'unavailable'
      ? s.qiblaStateUnavailable
      : r.state === 'uncalibrated'
        ? s.qiblaStateUncalibrated
        : r.state === 'calibrating'
          ? s.qiblaStateCalibrating
          : r.state === 'low_accuracy'
            ? r.uncertaintyDeg == null
              ? s.qiblaStateAccuracyUnknown
              : s.qiblaStateLowAccuracy
            : r.state === 'interference'
              ? s.qiblaStateInterference
              : s.qiblaStateOk;
  const uncertainty = r.uncertaintyDeg == null ? s.qiblaUncertaintyUnknown : fill(s.qiblaUncertainty, { deg: r.uncertaintyDeg });
  return { state, uncertainty };
}
