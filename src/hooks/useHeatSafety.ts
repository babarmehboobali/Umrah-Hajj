import { useEffect, useMemo, useState } from 'react';
import * as Location from 'expo-location';
import {
  assessHeatRisk,
  sortByDistance,
  type GeoCoord,
  type HeatAssessment,
} from '@/engines/HeatSafetyEngine';
import { OFFLINE_MEDICAL_CLINICS, SHADE_ZAMZAM_POINTS } from '@/data/medicalClinics';
import { useRitualStore } from '@/store/useRitualStore';
import { useHealthStore } from '@/store/useHealthStore';

const MAKKAH_HARAM_FALLBACK: GeoCoord = { latitude: 21.4225, longitude: 39.8262 };

export function useHeatSafety() {
  const [now, setNow] = useState<Date>(() => new Date());
  const [userCoord, setUserCoord] = useState<GeoCoord | null>(null);
  const [hasLiveFix, setHasLiveFix] = useState(false);

  const hydrationNudgeDue = useRitualStore((s) => s.hydrationNudgeDue);
  const dismissHydrationNudge = useRitualStore((s) => s.dismissHydrationNudge);
  const recordWaterDrink = useHealthStore((s) => s.recordWaterDrink);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted) return;
        const last = await Location.getLastKnownPositionAsync();
        if (mounted && last?.coords) {
          setUserCoord({ latitude: last.coords.latitude, longitude: last.coords.longitude });
          setHasLiveFix(true);
        }
      } catch {
        /* offline fallback coordinate used */
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const assessment: HeatAssessment = useMemo(() => assessHeatRisk(now), [now]);

  const referenceOrigin = userCoord ?? MAKKAH_HARAM_FALLBACK;

  const sortedClinics = useMemo(
    () => sortByDistance(OFFLINE_MEDICAL_CLINICS, referenceOrigin),
    [referenceOrigin]
  );

  const sortedShadeZamzam = useMemo(
    () => sortByDistance(SHADE_ZAMZAM_POINTS, referenceOrigin),
    [referenceOrigin]
  );

  const acknowledgeHydration = () => {
    recordWaterDrink(Date.now());
    dismissHydrationNudge();
  };

  return {
    assessment,
    userCoord,
    hasLiveFix,
    referenceOrigin,
    sortedClinics,
    sortedShadeZamzam,
    hydrationNudgeDue,
    acknowledgeHydration,
  };
}
