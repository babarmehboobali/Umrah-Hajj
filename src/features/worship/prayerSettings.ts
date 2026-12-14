/** ISL-OD-6: turns the stored worship-tool settings into prayer-engine options. Pure and unit-tested. */
import type { AsrSchool } from '@/engines/prayerTimesCalc';
import { hijriFromGregorian, isRamadanHijri, type HijriDate } from '@/engines/hijriCalendar';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { ramadanIshaActive } from './worshipPrefs';

export interface PrayerPrefs {
  asrSchool: AsrSchool;
  ramadanIsha: 'auto' | 'on' | 'off';
  hijriAdjustDays: number;
}

export interface ResolvedPrayerOptions {
  method: 'umm_al_qura';
  asr: AsrSchool;
  ramadan: boolean;
}

/** Saudi time (UTC+3, no daylight saving): the day whose prayer times computeOfflinePrayerTimes shows. */
export const PRAYER_DAY_UTC_OFFSET_HOURS = 3;

/**
 * ISL fix r3 (F-R3-F1): the Umm al-Qura date of the SAUDI day of this instant, the same day whose prayer times are
 * shown (HaramGeoEngine.computeOfflinePrayerTimes), whatever the phone's time zone. Used for the Ramadan Isha decision
 * and for the Hijri label next to the prayer settings.
 */
export function prayerDayHijri(date: Date, hijriAdjustDays: number): HijriDate | null {
  return hijriFromGregorian(date, hijriAdjustDays, Intl, { utcOffsetHours: PRAYER_DAY_UTC_OFFSET_HOURS });
}

export function resolvePrayerOptions(p: PrayerPrefs, date: Date): ResolvedPrayerOptions {
  const byCalendar = isRamadanHijri(prayerDayHijri(date, p.hijriAdjustDays));
  return { method: 'umm_al_qura', asr: p.asrSchool, ramadan: ramadanIshaActive(p.ramadanIsha, byCalendar) };
}

export function prayerSettingsSummary(o: ResolvedPrayerOptions, language: string): string[] {
  const s = pilgrimToolsStrings(language);
  const out = [s.prayerMethodUmmAlQura, o.asr === 'hanafi' ? s.prayerAsrHanafi : s.prayerAsrStandard];
  if (o.ramadan) out.push(s.prayerRamadanIsha);
  return out;
}
