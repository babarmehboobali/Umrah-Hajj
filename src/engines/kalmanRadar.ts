import type { CrowdDensityProfile, GeoCoord, ProximityZone, RadarPeer } from '@/types';

interface KalmanState {
  estimate: number;
  errorCov: number;
  emaRssi: number;
}

export const CROWD_PROFILES: Record<
  CrowdDensityProfile,
  { label: string; pathLossN: number; hysteresisMs: number; minConsecutiveDegraded: number }
> = {
  open_courtyard: { label: 'Open Courtyard', pathLossN: 2.2, hysteresisMs: 6000, minConsecutiveDegraded: 2 },
  normal_haram: { label: 'Normal Haram', pathLossN: 2.8, hysteresisMs: 7000, minConsecutiveDegraded: 2 },
  peak_tawaf: { label: 'Peak Tawaf / Ramadan', pathLossN: 3.4, hysteresisMs: 12000, minConsecutiveDegraded: 2 },
};

export function classifyProximityZone(distanceMeters: number, isSignalLost: boolean): ProximityZone {
  if (isSignalLost) return 'signal_lost';
  if (distanceMeters < 5) return 'with_you';
  if (distanceMeters <= 15) return 'nearby';
  return 'drifting';
}

/**
 * v11.2.0 (Gemini review): a phone in a pocket / against the body receives BLE about 6–9 dB weaker, so the
 * log-distance model overestimates distance. When the group says "phones are carried in pockets" we add a
 * configurable offset to the filtered RSSI. 0 = off (default, previous behaviour).
 */
export const POCKET_OFFSET_MIN_DB = 6;
export const POCKET_OFFSET_MAX_DB = 9;
export function clampPocketOffsetDb(db: number): number {
  if (!Number.isFinite(db) || db <= 0) return 0;
  return Math.min(POCKET_OFFSET_MAX_DB, Math.max(POCKET_OFFSET_MIN_DB, db));
}
/** Log-distance path-loss model (pure): metres from RSSI, tx power at 1 m, exponent and pocket offset. */
export function rssiToMeters(rssi: number, txPower: number, pathLossN: number, pocketOffsetDb = 0): number {
  const corrected = rssi + clampPocketOffsetDb(pocketOffsetDb);
  return Number(Math.max(0.5, Math.min(80, Math.pow(10, (txPower - corrected) / (10 * pathLossN)))).toFixed(1));
}

export class EkfRadarEngine {
  private states = new Map<number, KalmanState>();
  private profile: CrowdDensityProfile = 'normal_haram';
  private pocketOffsetDb = 0;

  setPocketOffsetDb(db: number) {
    this.pocketOffsetDb = clampPocketOffsetDb(db);
  }

  getPocketOffsetDb(): number {
    return this.pocketOffsetDb;
  }
  private readonly PROCESS_NOISE_Q = 0.08;
  private readonly MEASUREMENT_NOISE_R = 4.5;
  private readonly EMA_ALPHA = 0.25;
  private readonly SEPARATION_TRIGGER_FT = 50;
  private readonly SEPARATION_CLEAR_FT = 38;
  private readonly FLOOR_DELTA_HPA = 0.45;
  private readonly SIGNAL_LOST_MS = 22_000;

  setCrowdProfile(profile: CrowdDensityProfile) {
    this.profile = profile;
  }

  getCrowdProfile(): CrowdDensityProfile {
    return this.profile;
  }

  updatePeerMeasurement(
    existing: RadarPeer | undefined,
    params: {
      memberId: number;
      peerId: string;
      displayName: string;
      role: 'leader' | 'member' | 'elderly';
      rawRssi: number;
      txPower?: number;
      localPressureDeltaHpa: number;
      peerPressureDeltaHpa: number;
      batteryPct: number;
      isSos: boolean;
      isStillnessAlert: boolean;
      lastGateId: number;
      lastSeenLandmark?: string;
      lastSeenCoord?: GeoCoord;
      hopCount: number;
      bearingDeg?: number;
      transport?: RadarPeer['transport'];
      nowMs?: number;
    }
  ): RadarPeer {
    const now = params.nowMs ?? Date.now();
    const txPower = params.txPower ?? -59;
    const cfg = CROWD_PROFILES[this.profile];

    const prev = this.states.get(params.memberId) ?? {
      estimate: params.rawRssi,
      errorCov: 1.0,
      emaRssi: params.rawRssi,
    };

    const predCov = prev.errorCov + this.PROCESS_NOISE_Q;
    const kalmanGain = predCov / (predCov + this.MEASUREMENT_NOISE_R);
    const kalmanRssi = prev.estimate + kalmanGain * (params.rawRssi - prev.estimate);
    const updatedCov = (1 - kalmanGain) * predCov;
    const emaRssi = this.EMA_ALPHA * kalmanRssi + (1 - this.EMA_ALPHA) * prev.emaRssi;

    this.states.set(params.memberId, { estimate: kalmanRssi, errorCov: updatedCov, emaRssi });

    const distanceMeters = rssiToMeters(emaRssi, txPower, cfg.pathLossN, this.pocketOffsetDb);
    const distanceFeet = Math.round(distanceMeters * 3.28084);

    const relativePressureHpa = Number((params.peerPressureDeltaHpa - params.localPressureDeltaHpa).toFixed(2));
    const floorDelta =
      Math.abs(relativePressureHpa) < this.FLOOR_DELTA_HPA
        ? 0
        : Math.round(-relativePressureHpa / 0.52);

    const isDegradedSample = distanceFeet >= this.SEPARATION_TRIGGER_FT || floorDelta !== 0;
    const degradedStreak = isDegradedSample ? (existing?.degradedStreak ?? 0) + 1 : 0;

    let separatedSinceMs = existing?.separatedSinceMs ?? null;
    let alarmState: RadarPeer['alarmState'] = existing?.alarmState ?? 'safe';

    if (params.isSos || params.isStillnessAlert) {
      alarmState = 'separated';
      separatedSinceMs = separatedSinceMs ?? now;
    } else if (floorDelta !== 0 && degradedStreak >= cfg.minConsecutiveDegraded) {
      alarmState = 'floor_mismatch';
      separatedSinceMs = separatedSinceMs ?? now;
    } else if (distanceFeet >= this.SEPARATION_TRIGGER_FT) {
      if (separatedSinceMs === null) {
        separatedSinceMs = now;
        alarmState = 'warning';
      } else if (
        degradedStreak >= cfg.minConsecutiveDegraded &&
        now - separatedSinceMs >= cfg.hysteresisMs
      ) {
        alarmState = 'separated';
      } else {
        alarmState = 'warning';
      }
    } else if (distanceFeet <= this.SEPARATION_CLEAR_FT) {
      separatedSinceMs = null;
      alarmState = 'safe';
    } else {
      alarmState = alarmState === 'separated' ? 'separated' : 'warning';
    }

    const proximityZone = classifyProximityZone(distanceMeters, false);
    const bearingDeg = params.bearingDeg ?? existing?.bearingDeg ?? ((params.memberId * 73) % 360);

    return {
      memberId: params.memberId,
      peerId: params.peerId,
      displayName: params.displayName,
      role: params.role,
      rawRssi: params.rawRssi,
      filteredRssi: Math.round(emaRssi),
      distanceFeet,
      distanceMeters,
      proximityZone,
      bearingDeg,
      pressureDeltaHpa: relativePressureHpa,
      floorDelta,
      batteryPct: params.batteryPct,
      isSos: params.isSos,
      isStillnessAlert: params.isStillnessAlert,
      lastGateId: params.lastGateId,
      lastSeenLandmark: params.lastSeenLandmark ?? existing?.lastSeenLandmark,
      lastSeenCoord: params.lastSeenCoord ?? existing?.lastSeenCoord,
      degradedStreak,
      alarmState,
      separatedSinceMs,
      lastSeenMs: now,
      hopCount: params.hopCount,
      transport: params.transport ?? existing?.transport ?? 'ble',
      ritualRoundLabel: existing?.ritualRoundLabel,
    };
  }

  evaluateSignalLoss(peer: RadarPeer, nowMs = Date.now()): RadarPeer {
    if (nowMs - peer.lastSeenMs > this.SIGNAL_LOST_MS && peer.alarmState !== 'signal_lost') {
      return { ...peer, alarmState: 'signal_lost', proximityZone: 'signal_lost' };
    }
    return peer;
  }

  shouldTriggerDeadManBattery(batteryPct: number, lastAlertPct: number | null): boolean {
    if (batteryPct <= 4 && (lastAlertPct === null || lastAlertPct > 4)) return true;
    if (batteryPct <= 10 && (lastAlertPct === null || lastAlertPct > 10)) return true;
    return false;
  }

  reset() {
    this.states.clear();
  }
}

export const ekfRadarEngine = new EkfRadarEngine();
