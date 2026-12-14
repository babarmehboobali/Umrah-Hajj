import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
import { KAABA_COORD } from '@/data/haramGates';
import { findNearestGate } from '@/engines/HaramGeoEngine';
import type { GeoCoord, HaramLandmark } from '@/types';

export interface LiveLocationState {
  coord: GeoCoord;
  hasGpsLock: boolean;
  accuracyMeters: number | null;
  nearestGate: HaramLandmark;
  nearestGateMeters: number;
}

export function useLiveLocation(): LiveLocationState {
  const initialGate = findNearestGate(KAABA_COORD);
  const [state, setState] = useState<LiveLocationState>({
    coord: KAABA_COORD,
    hasGpsLock: false,
    accuracyMeters: null,
    nearestGate: initialGate.landmark,
    nearestGateMeters: initialGate.meters,
  });

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let active = true;
    const startWatch = async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted' || !active) return;
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 3 },
          (pos) => {
            if (!active) return;
            const coord: GeoCoord = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            const nearest = findNearestGate(coord);
            setState({
              coord, hasGpsLock: true,
              accuracyMeters: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null,
              nearestGate: nearest.landmark, nearestGateMeters: nearest.meters,
            });
          }
        );
      } catch {}
    };
    void startWatch();
    return () => { active = false; sub?.remove(); };
  }, []);

  return state;
}
