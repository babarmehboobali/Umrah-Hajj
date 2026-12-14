/**
 * ISL fix r3 (F-R3-F1): the Ramadan Isha decision and the Hijri label use the same Saudi (UTC+3) day as the prayer
 * times, whatever the phone's time zone.
 *
 * 1. The promoted review probe (islFixR3PrayerSaudiDayRamadan.test.ts) is run in a child Jest for each of the four
 *    phone time zones of review r3, with TZ set before Node starts (Intl caches the zone at start-up).
 * 2. A direct check in this process: around the first and last day of Ramadan, the Ramadan flag, the Isha time and the
 *    Hijri date of the settings card all follow the Saudi day of the instant.
 */
import { spawnSync } from 'child_process';
import * as path from 'path';
import { computeOfflinePrayerTimes } from '@/engines/HaramGeoEngine';
import { computePrayerTimes, formatMinutes12h } from '@/engines/prayerTimesCalc';
import { isRamadanHijri } from '@/engines/hijriCalendar';
import { prayerDayHijri, resolvePrayerOptions } from '@/features/worship/prayerSettings';

const ROOT = path.resolve(__dirname, '..');
const MAKKAH = { lat: 21.4225, lng: 39.8262 };

describe('the review r3 probe passes in all four phone time zones', () => {
  const zones = ['Asia/Riyadh', 'America/New_York', 'Asia/Karachi', 'Europe/London'];
  it.each(zones)('%s', (tz) => {
    const jest = path.join(ROOT, 'node_modules', 'jest', 'bin', 'jest.js');
    const r = spawnSync(process.execPath, [jest, '--runInBand', '--ci', '--runTestsByPath', path.join(ROOT, '__tests__', 'islFixR3PrayerSaudiDayRamadan.test.ts')], {
      cwd: ROOT,
      env: { ...process.env, TZ: tz },
      encoding: 'utf8',
      timeout: 240_000,
    });
    const out = `${r.stdout}\n${r.stderr}`;
    expect(out).toMatch(/Tests:\s+(\d+) passed, \1 total/);
    // Riyadh, New York, Karachi and London each have at least one real case besides the placeholder.
    expect(out).toMatch(/Tests:\s+([2-9]|\d{2,}) passed/);
    expect(r.status).toBe(0);
  }, 300_000);
});

describe('Ramadan flag, Isha and Hijri label follow the Saudi day (this process)', () => {
  const uqMonthOfSaudiNoon = (ms: number) => {
    const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: 'Asia/Riyadh', month: 'numeric' });
    return Number(f.formatToParts(new Date(ms)).find((p) => p.type === 'month')!.value);
  };
  /** Saudi noon (09:00 UTC) of the first Saudi day of an Umm al-Qura month in 2026. */
  const firstNoon = (month: number) => {
    let t = Date.UTC(2026, 0, 1, 9);
    for (let i = 0; i < 400; i++, t += 86_400_000) if (uqMonthOfSaudiNoon(t) === month && uqMonthOfSaudiNoon(t - 86_400_000) !== month) return t;
    throw new Error('not found');
  };
  const starts = [firstNoon(9), firstNoon(10)];
  const instants: number[] = [];
  for (const noon of starts) {
    const saudiMidnight = noon - 12 * 3_600_000; // 00:00 Saudi time of that day
    for (const minutes of [-90, -30, -1, 0, 1, 30, 90, 60 * 20]) instants.push(saudiMidnight + minutes * 60_000);
  }
  it.each(instants.map((t) => [new Date(t).toISOString(), t] as const))('%s', (_label, t) => {
    const instant = new Date(t);
    const saudi = new Date(t + 3 * 3_600_000);
    const isRamadan = uqMonthOfSaudiNoon(Date.UTC(saudi.getUTCFullYear(), saudi.getUTCMonth(), saudi.getUTCDate(), 9)) === 9;
    const opts = resolvePrayerOptions({ asrSchool: 'standard', ramadanIsha: 'auto', hijriAdjustDays: 0 }, instant);
    expect(opts.ramadan).toBe(isRamadan);
    expect(isRamadanHijri(prayerDayHijri(instant, 0))).toBe(isRamadan);
    const out = computeOfflinePrayerTimes(MAKKAH, 'Makkah', instant, opts);
    const expectedIsha = formatMinutes12h(
      computePrayerTimes({ lat: MAKKAH.lat, lng: MAKKAH.lng, year: saudi.getUTCFullYear(), month: saudi.getUTCMonth() + 1, day: saudi.getUTCDate(), utcOffsetHours: 3, method: 'umm_al_qura', asr: 'standard', ramadan: isRamadan }).isha,
    );
    expect({ ramadanIsha: out.ramadanIsha, isha: out.isha }).toEqual({ ramadanIsha: isRamadan, isha: expectedIsha });
  });
  it('the user Hijri adjustment still applies to the Saudi day', () => {
    const t = starts[0]!; // Saudi noon of 1 Ramadan
    expect(prayerDayHijri(new Date(t), 0)!.day).toBe(1);
    expect(prayerDayHijri(new Date(t), -1)!.month).toBe(8);
    expect(resolvePrayerOptions({ asrSchool: 'standard', ramadanIsha: 'auto', hijriAdjustDays: -1 }, new Date(t)).ramadan).toBe(false);
  });
});
