/**
 * ISL-OD-6 mandatory correction: Hanafi Asr and method-specific Ramadan Isha, in the existing prayer engine.
 *
 * adhan-js (MIT) is NOT a dependency of this app, so it was not added (adding it needs evaluation: AT-SIZE-01 forbids
 * new runtime dependencies in this stage). The existing engine was extended instead and is checked against adhan-js's
 * published reference values (fetched 2026-12-08 from github.com/batoulapps/adhan-js):
 *  - Shared/Times/Makkah-UmmAlQura.json (UmmAlQura, Shafi, Asia/Riyadh = UTC+3, 2016 samples), and
 *  - test/adhan.test.ts madhab cases (Raleigh 35.775, -78.6336; America/New_York).
 * Tolerance is ±1 minute (both round to the nearest minute; the fixture itself notes "+/- 1 minute").
 */
import {
  computePrayerTimes,
  formatMinutes12h,
  ramadanIshaSupported,
  PRAYER_METHODS,
  type PrayerTimesInput,
} from '@/engines/prayerTimesCalc';
import { computeOfflinePrayerTimes } from '@/engines/HaramGeoEngine';

const toMin = (s: string): number => {
  const m = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(s)!;
  let h = Number(m[1]) % 12;
  if (m[3] === 'PM') h += 12;
  return h * 60 + Number(m[2]);
};

const MAKKAH = { lat: 21.427009, lng: 39.828685 };
// date, fajr, sunrise, dhuhr, asr, maghrib, isha
const UMM_AL_QURA_2016: Array<[string, string, string, string, string, string, string]> = [
  ['2016-01-05', '5:38 AM', '7:00 AM', '12:26 PM', '3:31 PM', '5:52 PM', '7:22 PM'],
  ['2016-02-04', '5:39 AM', '6:57 AM', '12:35 PM', '3:48 PM', '6:12 PM', '7:42 PM'],
  ['2016-03-05', '5:22 AM', '6:38 AM', '12:32 PM', '3:55 PM', '6:27 PM', '7:57 PM'],
  ['2016-04-03', '4:55 AM', '6:12 AM', '12:24 PM', '3:49 PM', '6:36 PM', '8:06 PM'],
  ['2016-05-02', '4:28 AM', '5:49 AM', '12:18 PM', '3:39 PM', '6:47 PM', '8:17 PM'],
  ['2016-06-04', '4:11 AM', '5:38 AM', '12:19 PM', '3:36 PM', '7:01 PM', '8:31 PM'],
  ['2016-07-08', '4:18 AM', '5:45 AM', '12:26 PM', '3:43 PM', '7:07 PM', '8:37 PM'],
  ['2016-08-02', '4:31 AM', '5:54 AM', '12:27 PM', '3:46 PM', '6:59 PM', '8:29 PM'],
  ['2016-09-04', '4:47 AM', '6:05 AM', '12:20 PM', '3:45 PM', '6:34 PM', '8:04 PM'],
  ['2016-10-06', '4:57 AM', '6:13 AM', '12:09 PM', '3:31 PM', '6:04 PM', '7:34 PM'],
  ['2016-11-05', '5:08 AM', '6:26 AM', '12:04 PM', '3:18 PM', '5:42 PM', '7:12 PM'],
  ['2016-12-04', '5:23 AM', '6:44 AM', '12:11 PM', '3:17 PM', '5:38 PM', '7:08 PM'],
];

function input(date: string, extra: Partial<PrayerTimesInput> = {}): PrayerTimesInput {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return { ...MAKKAH, year: y, month: m, day: d, utcOffsetHours: 3, method: 'umm_al_qura', asr: 'standard', ramadan: false, ...extra };
}

describe('Umm al-Qura (Makkah) against adhan-js reference values', () => {
  for (const [date, fajr, sunrise, dhuhr, asr, maghrib, isha] of UMM_AL_QURA_2016) {
    it(date, () => {
      const t = computePrayerTimes(input(date));
      const ref = { fajr, sunrise, dhuhr, asr, maghrib, isha };
      for (const k of Object.keys(ref) as Array<keyof typeof ref>) {
        expect(Math.abs(t[k] - toMin(ref[k]))).toBeLessThanOrEqual(1);
      }
    });
  }
});

describe('Hanafi Asr against adhan-js reference values', () => {
  const RALEIGH = { lat: 35.775, lng: -78.6336 };
  it('NorthAmerica + Hanafi, 2015-07-12 (UTC-4): Asr 6:22 PM', () => {
    const t = computePrayerTimes({ ...RALEIGH, year: 2015, month: 7, day: 12, utcOffsetHours: -4, method: 'north_america', asr: 'hanafi', ramadan: false });
    expect(Math.abs(t.asr - toMin('6:22 PM'))).toBeLessThanOrEqual(1);
    expect(Math.abs(t.fajr - toMin('4:42 AM'))).toBeLessThanOrEqual(1);
    expect(Math.abs(t.isha - toMin('9:57 PM'))).toBeLessThanOrEqual(1);
  });
  it('MuslimWorldLeague, 2015-12-01 (UTC-5): Shafi Asr 2:42 PM, Hanafi Asr 3:22 PM; other times', () => {
    const base = { ...RALEIGH, year: 2015, month: 12, day: 1, utcOffsetHours: -5, method: 'muslim_world_league' as const, ramadan: false };
    const shafi = computePrayerTimes({ ...base, asr: 'standard' });
    const hanafi = computePrayerTimes({ ...base, asr: 'hanafi' });
    expect(Math.abs(shafi.asr - toMin('2:42 PM'))).toBeLessThanOrEqual(1);
    expect(Math.abs(hanafi.asr - toMin('3:22 PM'))).toBeLessThanOrEqual(1);
    const ref = { fajr: '5:35 AM', sunrise: '7:06 AM', dhuhr: '12:05 PM', maghrib: '5:01 PM', isha: '6:26 PM' };
    for (const k of Object.keys(ref) as Array<keyof typeof ref>) {
      expect(Math.abs(shafi[k] - toMin(ref[k]))).toBeLessThanOrEqual(1);
    }
  });
});

describe('Method-specific Ramadan Isha', () => {
  it('Umm al-Qura: Isha is 120 minutes after Maghrib in Ramadan (adhan METHODS.md: +30 min to the 90 min interval)', () => {
    const normal = computePrayerTimes(input('2016-06-04'));
    const ramadan = computePrayerTimes(input('2016-06-04', { ramadan: true }));
    expect(normal.isha - normal.maghrib).toBe(90);
    expect(ramadan.isha - ramadan.maghrib).toBe(120);
    expect(Math.abs(ramadan.isha - toMin('9:01 PM'))).toBeLessThanOrEqual(1);
    expect(ramadan.fajr).toBe(normal.fajr);
  });
  it('is supported only for methods that define it; others ignore the flag', () => {
    expect(ramadanIshaSupported('umm_al_qura')).toBe(true);
    expect(ramadanIshaSupported('muslim_world_league')).toBe(false);
    const b = { lat: 35.775, lng: -78.6336, year: 2015, month: 12, day: 1, utcOffsetHours: -5, method: 'muslim_world_league' as const, asr: 'standard' as const };
    expect(computePrayerTimes({ ...b, ramadan: true }).isha).toBe(computePrayerTimes({ ...b, ramadan: false }).isha);
    expect(Object.keys(PRAYER_METHODS)).toContain('umm_al_qura');
  });
});

describe('existing engine entry point uses the options', () => {
  it('computeOfflinePrayerTimes: Makkah defaults match the Umm al-Qura reference; Hanafi Asr is later', () => {
    const date = new Date(2016, 0, 5, 12, 0, 0);
    const std = computeOfflinePrayerTimes(MAKKAH, 'Makkah', date);
    expect(Math.abs(toMin(std.dhuhr) - toMin('12:26 PM'))).toBeLessThanOrEqual(1);
    expect(Math.abs(toMin(std.asr) - toMin('3:31 PM'))).toBeLessThanOrEqual(1);
    const han = computeOfflinePrayerTimes(MAKKAH, 'Makkah', date, { asr: 'hanafi' });
    expect(toMin(han.asr)).toBeGreaterThan(toMin(std.asr) + 30);
    const ram = computeOfflinePrayerTimes(MAKKAH, 'Makkah', date, { ramadan: true });
    expect(toMin(ram.isha) - toMin(ram.maghrib)).toBe(120);
    expect(std.method).toBe('umm_al_qura');
    expect(han.asrSchool).toBe('hanafi');
  });
  it('formats minutes as h:mm AM/PM', () => {
    expect(formatMinutes12h(5 * 60 + 38)).toBe('5:38 AM');
    expect(formatMinutes12h(12 * 60 + 26)).toBe('12:26 PM');
    expect(formatMinutes12h(0)).toBe('12:00 AM');
  });
});
