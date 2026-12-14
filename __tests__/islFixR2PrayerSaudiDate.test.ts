/**
 * ISL fix r2 (round-1 observation): prayer times are computed for Saudi time (UTC+3), so the date must be the Saudi
 * calendar day of the instant, whatever the phone's time zone. Before the fix the device's local day was used, so
 * near midnight a phone outside UTC+3 got the neighbouring day's times.
 */
import { computeOfflinePrayerTimes } from '@/engines/HaramGeoEngine';
import { computePrayerTimes, formatMinutes12h } from '@/engines/prayerTimesCalc';

const MAKKAH = { lat: 21.4225, lng: 39.8262 };
const ORIGINAL_TZ = process.env.TZ;
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

function times(y: number, m: number, d: number) {
  return computePrayerTimes({ lat: MAKKAH.lat, lng: MAKKAH.lng, year: y, month: m, day: d, utcOffsetHours: 3, method: 'umm_al_qura', asr: 'standard', ramadan: false });
}
function expectedFajr(y: number, m: number, d: number): string {
  return formatMinutes12h(times(y, m, d).fajr);
}
/** All five times in seconds, so neighbouring days are distinguishable even when a rounded minute repeats. */
function signature(y: number, m: number, d: number): string {
  const t = times(y, m, d) as unknown as Record<string, number>;
  return ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map((k) => Math.round((t[k] ?? NaN) * 60)).join(',');
}

const cases: Array<[string, string, [number, number, number]]> = [
  // [phone time zone, instant, Saudi calendar day]
  ['Asia/Karachi', '2026-03-10T20:00:00Z', [2026, 3, 10]], // PKT 01:00 on the 11th, Saudi 23:00 on the 10th
  ['America/New_York', '2026-03-11T02:00:00Z', [2026, 3, 11]], // New York 22:00 on the 10th, Saudi 05:00 on the 11th
  ['Pacific/Auckland', '2026-09-30T13:30:00Z', [2026, 9, 30]], // Auckland 02:30 on 1 October, Saudi 16:30 on 30 September
  ['Asia/Riyadh', '2026-06-30T21:30:00Z', [2026, 7, 1]], // Saudi 00:30 on 1 July
];

for (const [tz, iso, [y, m, d]] of cases) {
  it(`${tz}, ${iso}: uses the Saudi day ${y}-${m}-${d}`, () => {
    process.env.TZ = tz;
    const out = computeOfflinePrayerTimes(MAKKAH, 'Makkah', new Date(iso));
    expect(out.fajr).toBe(expectedFajr(y, m, d));
    expect(out.dateLabel).toBe(new Date(y, m - 1, d).toDateString());
    // the neighbouring day really differs, so this test would catch the old behaviour
    // The phone's own calendar day (what the old code used) gives different times whenever it differs from the
    // Saudi day, so this case really tells the two behaviours apart.
    const local = new Date(iso);
    const ld: [number, number, number] = [local.getFullYear(), local.getMonth() + 1, local.getDate()];
    if (ld.join('-') !== [y, m, d].join('-')) expect(signature(...ld)).not.toBe(signature(y, m, d));
  });
}
