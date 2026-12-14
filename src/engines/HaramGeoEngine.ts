import { HARAM_LANDMARKS, KAABA_COORD } from '@/data/haramGates';
import type { GeoCoord, HaramLandmark } from '@/types';
import { computePrayerTimes, formatMinutes12h, ramadanIshaSupported, type AsrSchool, type PrayerMethodId } from './prayerTimesCalc';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function haversineMeters(a: GeoCoord, b: GeoCoord): number {
  const R = 6371000;
  const dLat = (b.lat - a.lat) * DEG2RAD;
  const dLng = (b.lng - a.lng) * DEG2RAD;
  const lat1 = a.lat * DEG2RAD;
  const lat2 = b.lat * DEG2RAD;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function bearingDegrees(from: GeoCoord, to: GeoCoord): number {
  const lat1 = from.lat * DEG2RAD;
  const lat2 = to.lat * DEG2RAD;
  const dLng = (to.lng - from.lng) * DEG2RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) * RAD2DEG + 360) % 360;
}

export function computeQiblaBearing(from: GeoCoord): number {
  return Math.round(bearingDegrees(from, KAABA_COORD));
}

/**
 * Walking time estimate in minutes (crowded/normal walking pace ~68 m/min ≈ 4.1 km/h).
 */
export function estimateWalkingMinutes(distanceMeters: number): number {
  if (distanceMeters <= 20) return 1;
  return Math.max(1, Math.round(distanceMeters / 68));
}

export function findNearestGate(coord: GeoCoord): { landmark: HaramLandmark; meters: number } {
  const candidates = HARAM_LANDMARKS.filter((l) => l.kind === 'gate' || l.kind === 'mashair');
  let best = candidates[0]!;
  let bestDist = haversineMeters(coord, best.coord);
  for (const g of candidates) {
    const d = haversineMeters(coord, g.coord);
    if (d < bestDist) {
      best = g;
      bestDist = d;
    }
  }
  return { landmark: best, meters: Math.round(bestDist) };
}

export function formatFractionalHours(hrs: number): string {
  const norm = ((hrs % 24) + 24) % 24;
  const totalMinutes = Math.round(norm * 60) % 1440;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

export interface OfflinePrayerSchedule {
  city: 'Makkah' | 'Madinah';
  dateLabel: string;
  fajr: string;
  sunrise: string;
  dhuhr: string;
  asr: string;
  maghrib: string;
  isha: string;
  /** ISL-OD-6: the calculation method and Asr school used, shown on screen. */
  method: PrayerMethodId;
  asrSchool: AsrSchool;
  ramadanIsha: boolean;
}

/** Makkah and Madinah: Arabia Standard Time, UTC+3, no daylight saving. */
export const SAUDI_UTC_OFFSET_HOURS = 3;

export interface OfflinePrayerOptions {
  method?: PrayerMethodId;
  asr?: AsrSchool;
  /** Apply the method's Ramadan Isha rule (Umm al-Qura: Isha 120 min after Maghrib). */
  ramadan?: boolean;
}

/**
 * ISL-OD-6 (2026-12-08): the home-grown approximation (simplified declination, Dhuhr + 2 min, Asr factor 1 only,
 * Isha + 90 min always) is replaced by the method-based engine in prayerTimesCalc.ts: Umm al-Qura by default for
 * Makkah/Madinah (Saudi time, UTC+3), a selectable Asr school (Hanafi), and the Umm al-Qura Ramadan Isha rule.
 */
export function computeOfflinePrayerTimes(
  coord: GeoCoord,
  city: 'Makkah' | 'Madinah' = 'Makkah',
  date = new Date(),
  options: OfflinePrayerOptions = {}
): OfflinePrayerSchedule {
  const method = options.method ?? 'umm_al_qura';
  const asrSchool = options.asr ?? 'standard';
  const ramadanIsha = Boolean(options.ramadan) && ramadanIshaSupported(method);
  // ISL fix r2 (round-1 observation): the times are for Saudi time (UTC+3), so the calendar day must be the Saudi
  // day of this instant, not the device's local day (near midnight outside UTC+3 those differ by one).
  const saudi = new Date(date.getTime() + SAUDI_UTC_OFFSET_HOURS * 3600_000);
  const year = saudi.getUTCFullYear();
  const month = saudi.getUTCMonth() + 1;
  const day = saudi.getUTCDate();
  const t = computePrayerTimes({
    lat: coord.lat,
    lng: coord.lng,
    year,
    month,
    day,
    utcOffsetHours: SAUDI_UTC_OFFSET_HOURS,
    method,
    asr: asrSchool,
    ramadan: ramadanIsha,
  });
  return {
    city,
    dateLabel: new Date(year, month - 1, day).toDateString(),
    fajr: formatMinutes12h(t.fajr),
    sunrise: formatMinutes12h(t.sunrise),
    dhuhr: formatMinutes12h(t.dhuhr),
    asr: formatMinutes12h(t.asr),
    maghrib: formatMinutes12h(t.maghrib),
    isha: formatMinutes12h(t.isha),
    method,
    asrSchool,
    ramadanIsha,
  };
}
