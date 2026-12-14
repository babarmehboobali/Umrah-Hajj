/**
 * ISL-OD-6 (owner decision 2026-12-08): Umm al-Qura Hijri date. Pure apart from Intl.
 *
 * Uses the ICU `islamic-umalqura` calendar through Intl (Unicode licence, platform component, zero size). Whether
 * Hermes on Android passes the calendar through is not verified on a device yet: if the runtime resolves another
 * calendar, this returns null and the screen says the date is unavailable instead of showing a different calendar.
 * Limitation (shown on screen): official dates, including the Hajj days, are announced by the Saudi authorities after
 * moon sighting and can differ by a day, so the user can adjust by ±1 day. Hajj day numbers in the app stay chosen by
 * the user; they are not derived from this date.
 */
import { clampHijriAdjust, type HijriAdjust } from '@/features/worship/worshipPrefs';
import { fill, pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

export interface HijriDate {
  year: number;
  /** 1 = Muharram … 9 = Ramadan … 12 = Dhu al-Hijjah */
  month: number;
  day: number;
  calendar: 'islamic-umalqura';
  adjustDays: HijriAdjust;
  /** The shifted Gregorian instant that was converted (for localized formatting). */
  instant: Date;
  /**
   * ISL fix r3 (F-R3-F1): set when the date is of a fixed UTC offset (the Saudi day of the prayer times), not of the
   * phone's time zone. `instant` is then already shifted by the offset and is read in UTC.
   */
  timeZone?: 'UTC';
}

export interface HijriOptions {
  /**
   * ISL fix r3 (F-R3-F1): convert the calendar day at this fixed UTC offset (3 = Saudi time, the day whose prayer
   * times are shown) instead of the phone's local day.
   */
  utcOffsetHours?: number;
}

const DAY_MS = 86_400_000;

export function hijriFromGregorian(date: Date, adjustDays: number, intl: typeof Intl = Intl, options: HijriOptions = {}): HijriDate | null {
  const adj = clampHijriAdjust(adjustDays);
  const fixed = typeof options.utcOffsetHours === 'number' && Number.isFinite(options.utcOffsetHours);
  const instant = new Date(date.getTime() + adj * DAY_MS + (fixed ? options.utcOffsetHours! * 3_600_000 : 0));
  try {
    const fmt = new intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      calendar: 'islamic-umalqura',
      numberingSystem: 'latn',
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
      ...(fixed ? { timeZone: 'UTC' } : {}),
    } as Intl.DateTimeFormatOptions);
    if (fmt.resolvedOptions().calendar !== 'islamic-umalqura') return null;
    const parts = fmt.formatToParts(instant);
    const num = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const year = num('year');
    const month = num('month');
    const day = num('day');
    if (![year, month, day].every((n) => Number.isInteger(n) && n > 0)) return null;
    return { year, month, day, calendar: 'islamic-umalqura', adjustDays: adj, instant, ...(fixed ? { timeZone: 'UTC' as const } : {}) };
  } catch {
    return null;
  }
}

export function isRamadanHijri(h: HijriDate | null): boolean {
  return h != null && h.month === 9;
}

/** "Hijri (Umm al-Qura): 9 Dhuʻl-Hijjah 1445 AH" — month name in the user's language where Intl has it. */
export function hijriLabel(h: HijriDate, language: string): string {
  let date = `${h.day}/${h.month}/${h.year}`;
  try {
    const f = new Intl.DateTimeFormat(`${language}-u-ca-islamic-umalqura`, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      ...(h.timeZone ? { timeZone: h.timeZone } : {}),
    });
    if (f.resolvedOptions().calendar === 'islamic-umalqura') date = f.format(h.instant);
  } catch {
    /* keep the numeric form */
  }
  return fill(pilgrimToolsStrings(language).hijriUmmAlQuraLabel, { date });
}
