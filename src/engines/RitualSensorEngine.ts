import * as Haptics from '@/utils/haptics';
import { Magnetometer, Accelerometer } from 'expo-sensors';
import type { RitualPhase } from '@/types';

export interface RitualSensorTick {
  headingDeg: number;
  cumulativeRotationDeg: number;
  stepCount: number;
  tawafLapProgressPct: number;
  saiLapProgressPct: number;
  hydrationNudgeDue: boolean;
}

const PHASE_ORDER: RitualPhase[] = ['ihram_miqat', 'enter_haram', 'tawaf', 'maqam_ibrahim', 'zamzam', 'sai', 'halq_taqsir', 'completed'];

export function updateSignedTawafAngle(currentAccumDeg: number, prevHeadingDeg: number, newHeadingDeg: number): number {
  let delta = newHeadingDeg - prevHeadingDeg;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  if (Math.abs(delta) < 1.5 || Math.abs(delta) > 45) return currentAccumDeg;
  return Math.max(0, currentAccumDeg - delta);
}

export class RitualSensorEngine {
  private magSub: { remove: () => void } | null = null;
  private accSub: { remove: () => void } | null = null;
  private smoothedX = 0;
  private smoothedY = 0;
  private hasMagInit = false;
  private lastHeading: number | null = null;
  private cumulativeDeg = 0;
  private stepsInCurrentLap = 0;
  private totalSteps = 0;
  private lastStepTimeMs = 0;
  private lastHydrationMs = Date.now();
  private readonly HYDRATION_INTERVAL_MS = 20 * 60 * 1000;

  async start(mode: 'tawaf' | 'sai', callbacks: { onLapCompleted: () => void; onTick: (tick: RitualSensorTick) => void }) {
    this.stop();
    this.lastHydrationMs = Date.now();
    this.hasMagInit = false;
    this.lastHeading = null;
    try {
      Magnetometer.setUpdateInterval(250);
      this.magSub = Magnetometer.addListener(({ x, y }) => {
        if (!this.hasMagInit) { this.smoothedX = x; this.smoothedY = y; this.hasMagInit = true; }
        else { this.smoothedX = 0.25 * x + 0.75 * this.smoothedX; this.smoothedY = 0.25 * y + 0.75 * this.smoothedY; }
        let heading = Math.atan2(this.smoothedY, this.smoothedX) * (180 / Math.PI);
        if (heading < 0) heading += 360;
        if (this.lastHeading !== null && mode === 'tawaf') {
          this.cumulativeDeg = updateSignedTawafAngle(this.cumulativeDeg, this.lastHeading, heading);
          if (this.cumulativeDeg >= 360 && this.stepsInCurrentLap >= 180) {
            this.cumulativeDeg = 0; this.stepsInCurrentLap = 0;
            void this.pulseLapComplete(); callbacks.onLapCompleted();
          }
        }
        this.lastHeading = heading;
        callbacks.onTick({
          headingDeg: Math.round(heading),
          cumulativeRotationDeg: Math.round(this.cumulativeDeg),
          stepCount: this.totalSteps,
          tawafLapProgressPct: Math.min(100, Math.round((this.cumulativeDeg / 360) * 100)),
          saiLapProgressPct: Math.min(100, Math.round((this.stepsInCurrentLap / 580) * 100)),
          hydrationNudgeDue: Date.now() - this.lastHydrationMs >= this.HYDRATION_INTERVAL_MS,
        });
      });

      Accelerometer.setUpdateInterval(120);
      this.accSub = Accelerometer.addListener(({ x, y, z }) => {
        const mag = Math.sqrt(x * x + y * y + z * z);
        const now = Date.now();
        if (mag > 1.24 && now - this.lastStepTimeMs > 380) {
          this.lastStepTimeMs = now; this.totalSteps++; this.stepsInCurrentLap++;
          if (mode === 'sai' && this.stepsInCurrentLap >= 580) {
            this.stepsInCurrentLap = 0; void this.pulseLapComplete(); callbacks.onLapCompleted();
          }
        }
      });
    } catch {}
  }

  stop() { this.magSub?.remove(); this.accSub?.remove(); this.magSub = null; this.accSub = null; }
  acknowledgeHydration() { this.lastHydrationMs = Date.now(); }
  getNextPhase(current: RitualPhase): RitualPhase {
    const idx = PHASE_ORDER.indexOf(current);
    return PHASE_ORDER[Math.min(PHASE_ORDER.length - 1, idx + 1)] ?? 'completed';
  }
  async pulseLapComplete(isFinalSeventh = false) {
    if (isFinalSeventh) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setTimeout(() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); }, 260);
    } else {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setTimeout(() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }, 180);
    }
  }
}
export const ritualSensorEngine = new RitualSensorEngine();
