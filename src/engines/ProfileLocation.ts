import * as Location from 'expo-location';
import type { GeoCoord, HotelAnchor, ProfilePlace } from '@/types';
import { appLocale } from '@/i18n/appLocale';
import { clampHotelPatch } from './hotelFieldLimits';

/** Accuracy threshold above which we warn the user to step toward a window or courtyard. */
export const LOW_ACCURACY_THRESHOLD_METERS = 50;

export interface ParsedCoordResult {
  valid: boolean;
  coord?: GeoCoord;
  error?: string;
}

export interface GpsFixResult {
  ok: boolean;
  coord?: GeoCoord;
  accuracyMeters?: number | null;
  updatedAtMs?: number;
  lowAccuracyWarning?: boolean;
  permissionDenied?: boolean;
  error?: string;
}

export function isLowGpsAccuracy(accuracyMeters: number | null | undefined): boolean {
  if (accuracyMeters === null || accuracyMeters === undefined || !Number.isFinite(accuracyMeters)) {
    return false;
  }
  return accuracyMeters > LOW_ACCURACY_THRESHOLD_METERS;
}

export function validateCoordPair(lat: number, lng: number): ParsedCoordResult {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { valid: false, error: 'Coordinates must be valid numbers' };
  }
  if (lat < -90 || lat > 90) {
    return { valid: false, error: 'Latitude must be between -90 and 90' };
  }
  if (lng < -180 || lng > 180) {
    return { valid: false, error: 'Longitude must be between -180 and 180' };
  }
  // Reject (0, 0) Null Island accidental defaults
  if (lat === 0 && lng === 0) {
    return { valid: false, error: 'Coordinates cannot be 0, 0' };
  }
  return {
    valid: true,
    coord: {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    },
  };
}

export function parseManualLatLng(latInput: string, lngInput: string): ParsedCoordResult {
  const latClean = latInput.trim().replace(',', '.');
  const lngClean = lngInput.trim().replace(',', '.');
  if (!latClean || !lngClean) {
    return { valid: false, error: 'Enter both latitude and longitude' };
  }
  const lat = Number(latClean);
  const lng = Number(lngClean);
  return validateCoordPair(lat, lng);
}

export function formatCoordLabel(coord: GeoCoord | null | undefined): string {
  if (!coord) return '—';
  const latDir = coord.lat >= 0 ? 'N' : 'S';
  const lngDir = coord.lng >= 0 ? 'E' : 'W';
  return `${Math.abs(coord.lat).toFixed(5)}° ${latDir}, ${Math.abs(coord.lng).toFixed(5)}° ${lngDir}`;
}

export function formatFixTime(updatedAtMs: number | null | undefined): string {
  if (!updatedAtMs || !Number.isFinite(updatedAtMs)) return '';
  try {
    return new Date(updatedAtMs).toLocaleTimeString(appLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

/**
 * Builds the hotel patch to apply to `useMeshStore.updateHotel` when saving the profile.
 * Respects `place.shareWithGroup`: when false, never overwrites `hotel.coord` with the personal GPS coord.
 */
export function computeGroupHotelPatchFromPlace(
  place: ProfilePlace,
  leaderPhone: string
): Partial<HotelAnchor> {
  const base: Partial<HotelAnchor> = {
    name: place.name,
    addressArabic: place.nameAr,
    roomNumber: place.room,
    leaderPhone,
  };
  if (place.shareWithGroup && place.coord) {
    base.coord = { lat: place.coord.lat, lng: place.coord.lng };
  }
  // Round 2 (A24): the same limits as the inputs and the invite caps.
  return clampHotelPatch(base);
}

/**
 * One-shot offline GPS fix using `expo-location`.
 * Does not start a background watcher.
 */
export async function fetchOneShotProfileLocation(timeoutMs = 12000): Promise<GpsFixResult> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      return {
        ok: false,
        permissionDenied: true,
        error: 'Location permission denied',
      };
    }

    const fixPromise = (async () => {
      // Try BestForNavigation first; fall back to Balanced if indoor/cold start is slow.
      try {
        return await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.BestForNavigation,
        });
      } catch {
        return await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
      }
    })();

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('GPS_TIMEOUT')), timeoutMs);
    });

    const pos = await Promise.race([fixPromise, timeoutPromise]);
    const parsed = validateCoordPair(pos.coords.latitude, pos.coords.longitude);
    if (!parsed.valid || !parsed.coord) {
      return {
        ok: false,
        error: parsed.error ?? 'Invalid GPS reading',
      };
    }

    const accuracyMeters =
      typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
        ? Math.round(pos.coords.accuracy)
        : null;

    return {
      ok: true,
      coord: parsed.coord,
      accuracyMeters,
      updatedAtMs: pos.timestamp || Date.now(),
      lowAccuracyWarning: isLowGpsAccuracy(accuracyMeters),
    };
  } catch (err) {
    const msg = err instanceof Error && err.message === 'GPS_TIMEOUT' ? 'GPS timeout' : 'Unable to get GPS fix';
    return {
      ok: false,
      error: msg,
    };
  }
}
