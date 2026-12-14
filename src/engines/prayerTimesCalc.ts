/**
 * ISL-OD-6 (owner decision 2026-12-08): configurable prayer-time calculation in the app's own engine. Pure, offline.
 *
 * Why not adhan-js: it is MIT and ALLOWED in the provenance register, but it is not a dependency of this app and this
 * stage adds no runtime dependency (AT-SIZE-01). Adding it needs a separate evaluation. This module follows the same
 * published method parameters (adhan-js METHODS.md) and is tested against adhan-js's reference values
 * (__tests__/islPrayerTimes.test.ts).
 *
 * Astronomy: low-precision solar coordinates (Jean Meeus, Astronomical Algorithms, ch. 25) and Greenwich mean sidereal
 * time, with the event time refined iteratively. Good to well under a minute at Makkah/Madinah latitudes. No
 * high-latitude rule is applied (not needed in the Hijaz); events that do not occur return NaN.
 */

export type PrayerMethodId = 'umm_al_qura' | 'muslim_world_league' | 'egyptian' | 'karachi' | 'north_america';
/** 'standard' = shadow factor 1 (Shafi'i, Maliki, Hanbali); 'hanafi' = shadow factor 2. */
export type AsrSchool = 'standard' | 'hanafi';

export interface PrayerMethod {
  id: PrayerMethodId;
  fajrAngle: number;
  /** Isha by twilight angle, or null when Isha is a fixed interval after Maghrib. */
  ishaAngle: number | null;
  ishaIntervalMin: number | null;
  /** Extra minutes added to the Isha interval in Ramadan, only where the method defines it. */
  ramadanIshaExtraMin: number | null;
  /** Method adjustments in minutes (adhan-js methodAdjustments). */
  dhuhrAdjustMin: number;
}

export const PRAYER_METHODS: Readonly<Record<PrayerMethodId, PrayerMethod>> = {
  // Umm al-Qura University, Makkah: Fajr 18.5°, Isha 90 min after Maghrib; +30 min in Ramadan (adhan METHODS.md).
  umm_al_qura: { id: 'umm_al_qura', fajrAngle: 18.5, ishaAngle: null, ishaIntervalMin: 90, ramadanIshaExtraMin: 30, dhuhrAdjustMin: 0 },
  muslim_world_league: { id: 'muslim_world_league', fajrAngle: 18, ishaAngle: 17, ishaIntervalMin: null, ramadanIshaExtraMin: null, dhuhrAdjustMin: 1 },
  egyptian: { id: 'egyptian', fajrAngle: 19.5, ishaAngle: 17.5, ishaIntervalMin: null, ramadanIshaExtraMin: null, dhuhrAdjustMin: 1 },
  karachi: { id: 'karachi', fajrAngle: 18, ishaAngle: 18, ishaIntervalMin: null, ramadanIshaExtraMin: null, dhuhrAdjustMin: 1 },
  north_america: { id: 'north_america', fajrAngle: 15, ishaAngle: 15, ishaIntervalMin: null, ramadanIshaExtraMin: null, dhuhrAdjustMin: 1 },
};

export function ramadanIshaSupported(method: PrayerMethodId): boolean {
  return PRAYER_METHODS[method].ramadanIshaExtraMin != null;
}

export interface PrayerTimesInput {
  lat: number;
  lng: number;
  year: number;
  /** 1..12 */
  month: number;
  day: number;
  utcOffsetHours: number;
  method: PrayerMethodId;
  asr: AsrSchool;
  /** Apply the method's Ramadan Isha rule (ignored by methods that define none). */
  ramadan: boolean;
}

/** Minutes after local midnight, rounded to the nearest minute (NaN when the event does not occur). */
export interface PrayerTimesMinutes {
  fajr: number;
  sunrise: number;
  dhuhr: number;
  asr: number;
  maghrib: number;
  isha: number;
}

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const SIDEREAL_DEG_PER_DAY = 360.98564736629;

function julianDayAt0hUT(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + b - 1524.5;
}

const norm360 = (x: number): number => ((x % 360) + 360) % 360;
const norm180 = (x: number): number => {
  const n = norm360(x);
  return n > 180 ? n - 360 : n;
};

/** Apparent right ascension and declination of the Sun (degrees) and GMST (degrees) at Julian day `jd`. */
function sunAt(jd: number): { ra: number; dec: number; gmst: number } {
  const T = (jd - 2451545.0) / 36525;
  const L0 = norm360(280.46646 + 36000.76983 * T + 0.0003032 * T * T);
  const M = norm360(357.52911 + 35999.05029 * T - 0.0001537 * T * T);
  const C =
    (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M * D2R) +
    (0.019993 - 0.000101 * T) * Math.sin(2 * M * D2R) +
    0.000289 * Math.sin(3 * M * D2R);
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * D2R);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * D2R);
  const ra = norm360(Math.atan2(Math.cos(eps * D2R) * Math.sin(lambda * D2R), Math.cos(lambda * D2R)) * R2D);
  const dec = Math.asin(Math.sin(eps * D2R) * Math.sin(lambda * D2R)) * R2D;
  const gmst = norm360(280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T - (T * T * T) / 38710000);
  return { ra, dec, gmst };
}

/** Local hour angle of the Sun (degrees, -180..180) at day fraction `f` (UT) of `jd0`. */
function hourAngle(jd0: number, f: number, lng: number): { H: number; dec: number } {
  const s = sunAt(jd0 + f);
  return { H: norm180(s.gmst + lng - s.ra), dec: s.dec };
}

/** UT day fraction of solar transit. */
function transit(jd0: number, lng: number, utcOffsetHours: number): number {
  let f = 0.5 + utcOffsetHours / 24 - lng / 360;
  for (let i = 0; i < 5; i++) f -= hourAngle(jd0, f, lng).H / SIDEREAL_DEG_PER_DAY;
  return f;
}

/**
 * UT day fraction when the Sun's altitude is `altitude(dec)` degrees, before (`side`=-1) or after (+1) transit.
 * NaN when the Sun never reaches that altitude that day.
 */
function altitudeEvent(jd0: number, lng: number, lat: number, noon: number, side: -1 | 1, altitude: (dec: number) => number): number {
  let f = noon;
  let dec = sunAt(jd0 + f).dec;
  for (let i = 0; i < 6; i++) {
    const h0 = altitude(dec);
    const cosH0 = (Math.sin(h0 * D2R) - Math.sin(lat * D2R) * Math.sin(dec * D2R)) / (Math.cos(lat * D2R) * Math.cos(dec * D2R));
    if (cosH0 < -1 || cosH0 > 1) return NaN;
    const target = side * Math.acos(cosH0) * R2D;
    const cur = hourAngle(jd0, f, lng);
    f += norm180(target - cur.H) / SIDEREAL_DEG_PER_DAY;
    dec = sunAt(jd0 + f).dec;
  }
  return f;
}

const SUNRISE_ALTITUDE = -0.8333;

export function asrShadowFactor(asr: AsrSchool): number {
  return asr === 'hanafi' ? 2 : 1;
}

export function computePrayerTimes(input: PrayerTimesInput): PrayerTimesMinutes {
  const { lat, lng, utcOffsetHours } = input;
  const method = PRAYER_METHODS[input.method];
  const jd0 = julianDayAt0hUT(input.year, input.month, input.day) - utcOffsetHours / 24;
  // Work in UT day fractions relative to jd0, i.e. local midnight; convert to local minutes at the end.
  const noon = transit(jd0, lng, utcOffsetHours);
  const toLocalMin = (f: number): number => (Number.isNaN(f) ? NaN : Math.round(f * 1440));
  const factor = asrShadowFactor(input.asr);
  const fajr = altitudeEvent(jd0, lng, lat, noon, -1, () => -method.fajrAngle);
  const sunrise = altitudeEvent(jd0, lng, lat, noon, -1, () => SUNRISE_ALTITUDE);
  const asr = altitudeEvent(jd0, lng, lat, noon, 1, (dec) => Math.atan(1 / (factor + Math.tan(Math.abs(lat - dec) * D2R))) * R2D);
  const maghrib = altitudeEvent(jd0, lng, lat, noon, 1, () => SUNRISE_ALTITUDE);
  const maghribMin = toLocalMin(maghrib);
  let isha: number;
  if (method.ishaIntervalMin != null) {
    const extra = input.ramadan && method.ramadanIshaExtraMin != null ? method.ramadanIshaExtraMin : 0;
    isha = maghribMin + method.ishaIntervalMin + extra;
  } else {
    isha = toLocalMin(altitudeEvent(jd0, lng, lat, noon, 1, () => -(method.ishaAngle as number)));
  }
  return {
    fajr: toLocalMin(fajr),
    sunrise: toLocalMin(sunrise),
    dhuhr: toLocalMin(noon) + method.dhuhrAdjustMin,
    asr: toLocalMin(asr),
    maghrib: maghribMin,
    isha,
  };
}

export function formatMinutes12h(minutes: number): string {
  if (!Number.isFinite(minutes)) return '--:--';
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}
