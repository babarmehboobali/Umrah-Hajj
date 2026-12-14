/**
 * ISL fix r3 (F-R3-F1): review r3 function probe probePrayerSaudiDayRamadan.test.ts.txt, promoted unchanged below this
 * header. It runs the cases of the time zone the process started in; islFixR3PrayerSaudiDayZones.test.ts runs it in
 * Asia/Riyadh, America/New_York, Asia/Karachi and Europe/London (TZ set before Node starts).
 */
/**
 * Review r3 (function lens) probe for 3ec4307 (offline prayer times on the Saudi day).
 * The screens (app/(tabs)/guide.tsx:104-107, app/(modals)/timings.tsx:116-118) call
 *   resolvePrayerOptions(prefs, now)  -> Ramadan Isha flag from the Umm al-Qura month of the PHONE's local day
 *   computeOfflinePrayerTimes(coord, city, now, opts) -> times and dateLabel for the SAUDI (UTC+3) day
 * The owner-mandated Ramadan Isha rule must match the day whose times are shown. This checks that, with the
 * default 'auto' setting, for phones in and outside Saudi Arabia around the start and end of Ramadan.
 */
import { computeOfflinePrayerTimes } from '@/engines/HaramGeoEngine';
import { computePrayerTimes, formatMinutes12h } from '@/engines/prayerTimesCalc';
import { resolvePrayerOptions } from '@/features/worship/prayerSettings';

const MAKKAH = { lat: 21.4225, lng: 39.8262 };
const ORIGINAL_TZ = process.env.TZ;
void ORIGINAL_TZ;
it('placeholder so a zone with no case still has a test', () => expect(true).toBe(true));

function uqMonthOfSaudiDay(y: number, m: number, d: number): number {
  const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: 'Asia/Riyadh', month: 'numeric', day: 'numeric', year: 'numeric' });
  const parts = f.formatToParts(new Date(Date.UTC(y, m - 1, d, 9, 0, 0))); // Saudi noon
  return Number(parts.find((p) => p.type === 'month')!.value);
}
/** First Gregorian (Saudi) day of a given Umm al-Qura month in 2026-2027. */
function firstSaudiDayOfMonth(month: number, fromIso: string): [number, number, number] {
  let t = Date.parse(fromIso);
  for (let i = 0; i < 400; i++, t += 86_400_000) {
    const g = new Date(t);
    const y = g.getUTCFullYear(), m = g.getUTCMonth() + 1, d = g.getUTCDate();
    const prev = new Date(t - 86_400_000);
    if (uqMonthOfSaudiDay(y, m, d) === month && uqMonthOfSaudiDay(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate()) !== month) return [y, m, d];
  }
  throw new Error('not found');
}
function dateLabel(y: number, m: number, d: number) { return new Date(y, m - 1, d).toDateString(); }

const RAMADAN_1 = firstSaudiDayOfMonth(9, '2026-01-01T00:00:00Z');
const SHAWWAL_1 = firstSaudiDayOfMonth(10, '2026-01-01T00:00:00Z');
/** instant = Saudi day at hh:mm Saudi time */
const at = ([y, m, d]: [number, number, number], hh: number) => new Date(Date.UTC(y, m - 1, d, hh - 3, 0, 0));

const cases: Array<[string, string, Date]> = [
  ['America/New_York', 'Saudi 1 Ramadan 02:00 (New York: previous evening)', at(RAMADAN_1, 2)],
  ['America/New_York', 'Saudi 1 Shawwal 02:00 (New York: previous evening)', at(SHAWWAL_1, 2)],
  ['Asia/Karachi', 'Saudi 30 Sha\'ban 23:00 (Karachi: 01:00 on 1 Ramadan)', new Date(at(RAMADAN_1, 0).getTime() - 3_600_000)],
  ['Asia/Riyadh', 'Saudi 1 Ramadan 00:30', new Date(at(RAMADAN_1, 0).getTime() + 1_800_000)],
  ['Europe/London', 'Saudi 1 Ramadan 01:30 (London: previous evening)', new Date(at(RAMADAN_1, 1).getTime() + 1_800_000)],
];

// Run once per phone time zone, set in the environment before Node starts (Intl caches the zone at start-up):
//   TZ=America/New_York npx jest ...   TZ=Asia/Karachi ...   TZ=Asia/Riyadh ...   TZ=Europe/London ...
const PROCESS_TZ = process.env.TZ ?? '';
for (const [tz, label, instant] of cases.filter(([z]) => z === PROCESS_TZ)) {
  it(`${tz}: ${label}: Isha shown follows the Ramadan rule of the day shown`, () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(tz);
    const opts = resolvePrayerOptions({ asrSchool: 'standard', ramadanIsha: 'auto', hijriAdjustDays: 0 }, instant);
    const out = computeOfflinePrayerTimes(MAKKAH, 'Makkah', instant, opts);
    // which day is shown
    const shown = [RAMADAN_1, SHAWWAL_1]
      .flatMap(([y, m, d]) => [-1, 0].map((k) => { const g = new Date(Date.UTC(y, m - 1, d + k)); return [g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate()] as [number, number, number]; }))
      .find((ymd) => dateLabel(...ymd) === out.dateLabel);
    expect(shown).toBeDefined();
    const isRamadanShownDay = uqMonthOfSaudiDay(...shown!) === 9;
    const expectedIsha = formatMinutes12h(computePrayerTimes({ lat: MAKKAH.lat, lng: MAKKAH.lng, year: shown![0], month: shown![1], day: shown![2], utcOffsetHours: 3, method: 'umm_al_qura', asr: 'standard', ramadan: isRamadanShownDay }).isha);
    // eslint-disable-next-line no-console
    console.log('R3 PROBE', tz, label, JSON.stringify({ instant: instant.toISOString(), dateLabel: out.dateLabel, shownDayIsRamadan: isRamadanShownDay, ramadanFlagUsed: out.ramadanIsha, isha: out.isha, expectedIsha }));
    expect({ ramadanIsha: out.ramadanIsha, isha: out.isha }).toEqual({ ramadanIsha: isRamadanShownDay, isha: expectedIsha });
  });
}
