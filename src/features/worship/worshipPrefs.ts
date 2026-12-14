/** ISL isolated stage: pure rules behind the worship-tools settings (unit-tested). */
import type { AsrSchool } from '@/engines/prayerTimesCalc';

export type HijriAdjust = -1 | 0 | 1;

/** The manual Hijri adjustment is limited to ±1 day (owner decision: "±1 day manual adjustment"). */
export function clampHijriAdjust(d: number): HijriAdjust {
  if (!Number.isFinite(d)) return 0;
  const r = Math.round(d);
  return r > 0 ? 1 : r < 0 ? -1 : 0;
}

/** 'auto' follows the Umm al-Qura Hijri month (Ramadan = month 9); the user can force it on or off. */
export function ramadanIshaActive(mode: 'auto' | 'on' | 'off', isRamadanByCalendar: boolean): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return isRamadanByCalendar;
}

export function prayerOptions(asrSchool: AsrSchool, ramadan: boolean): { method: 'umm_al_qura'; asr: AsrSchool; ramadan: boolean } {
  return { method: 'umm_al_qura', asr: asrSchool, ramadan };
}
