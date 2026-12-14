/**
 * ISL-OD-6: compass for the Qibla screen with sensor/calibration state. Uses expo-sensors' Magnetometer (field
 * strength and a fallback heading) and, when location permission is already granted, expo-location's heading
 * (true heading and the platform's accuracy). No new permission prompt, no network. Not verified on a device yet.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Magnetometer } from 'expo-sensors';
import * as Location from 'expo-location';
import { qiblaSensorState, type QiblaSensorResult } from '@/features/worship/qiblaSensorState';

const MAX_SAMPLES = 10;

export interface QiblaCompass {
  headingDeg: number;
  /** True when headingDeg is the true heading (declination corrected by the platform). */
  trueHeading: boolean;
  sensor: QiblaSensorResult;
  startCalibration: () => void;
}

export function useQiblaCompass(): QiblaCompass {
  const [headingDeg, setHeadingDeg] = useState(0);
  const [trueHeading, setTrueHeading] = useState(false);
  const [sensor, setSensor] = useState<QiblaSensorResult>({ state: 'uncalibrated', uncertaintyDeg: null });
  const samples = useRef<number[]>([]);
  const field = useRef<number | null>(null);
  const level = useRef<0 | 1 | 2 | 3 | null>(null);
  const available = useRef(true);
  const calibStart = useRef<number | null>(null);
  const platformHeading = useRef(false);

  const recompute = useCallback(() => {
    setSensor(
      qiblaSensorState({
        available: available.current,
        accuracyLevel: level.current,
        accuracyDeg: null,
        fieldMicroTesla: field.current,
        headingSamplesDeg: samples.current,
        calibrationStartedAtMs: calibStart.current,
        nowMs: Date.now(),
      }),
    );
  }, []);

  const pushHeading = useCallback((deg: number) => {
    const d = ((Math.round(deg) % 360) + 360) % 360;
    samples.current = [...samples.current.slice(-(MAX_SAMPLES - 1)), d];
    setHeadingDeg(d);
  }, []);

  useEffect(() => {
    let magSub: { remove: () => void } | null = null;
    let headSub: { remove: () => void } | null = null;
    let cancelled = false;
    let sx = 0;
    let sy = 0;
    let init = false;
    try {
      Magnetometer.setUpdateInterval(200);
      magSub = Magnetometer.addListener(({ x, y, z }) => {
        field.current = Math.sqrt(x * x + y * y + (z ?? 0) * (z ?? 0));
        if (!platformHeading.current) {
          if (!init) {
            sx = x;
            sy = y;
            init = true;
          } else {
            sx = 0.25 * x + 0.75 * sx;
            sy = 0.25 * y + 0.75 * sy;
          }
          let angle = Math.atan2(sy, sx) * (180 / Math.PI);
          if (angle < 0) angle += 360;
          pushHeading(angle);
        }
        recompute();
      });
    } catch {
      available.current = false;
      recompute();
    }
    void (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync?.();
        if (cancelled || !perm || perm.status !== 'granted' || !Location.watchHeadingAsync) return;
        headSub = await Location.watchHeadingAsync((h) => {
          platformHeading.current = true;
          const lv = Math.round(h.accuracy);
          level.current = lv >= 0 && lv <= 3 ? (lv as 0 | 1 | 2 | 3) : null;
          const useTrue = h.trueHeading != null && h.trueHeading >= 0;
          setTrueHeading(useTrue);
          pushHeading(useTrue ? h.trueHeading : h.magHeading);
          recompute();
        });
        if (cancelled) headSub?.remove();
      } catch {
        /* keep the magnetometer-only path */
      }
    })();
    return () => {
      cancelled = true;
      magSub?.remove();
      headSub?.remove();
    };
  }, [pushHeading, recompute]);

  const startCalibration = useCallback(() => {
    calibStart.current = Date.now();
    samples.current = [];
    recompute();
  }, [recompute]);

  return { headingDeg, trueHeading, sensor, startCalibration };
}
