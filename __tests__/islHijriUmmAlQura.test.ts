/**
 * ISL-OD-6 mandatory correction: a qualified Umm al-Qura Hijri option (Intl `islamic-umalqura` where available), a
 * manual ±1 day adjustment and a stated limitation. The keepsake card used the generic `islamic` calendar.
 * Reference dates: Saudi announcements for 1445/1446 AH, which agree with the Umm al-Qura calendar.
 */
import * as fs from 'fs';
import * as path from 'path';
import { hijriFromGregorian, hijriLabel, isRamadanHijri } from '@/engines/hijriCalendar';
import { clampHijriAdjust } from '@/features/worship/worshipPrefs';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12, 0, 0);

describe('Umm al-Qura Hijri date', () => {
  it('uses the islamic-umalqura calendar when the runtime supports it', () => {
    const h = hijriFromGregorian(at(2024, 3, 11), 0)!;
    expect(h.calendar).toBe('islamic-umalqura');
  });
  it.each([
    [[2024, 3, 11], [1445, 9, 1]],
    [[2024, 4, 10], [1445, 10, 1]],
    [[2024, 6, 15], [1445, 12, 9]],
    [[2024, 7, 7], [1446, 1, 1]],
  ])('%j → %j', (g, hj) => {
    const h = hijriFromGregorian(at(g[0]!, g[1]!, g[2]!), 0)!;
    expect([h.year, h.month, h.day]).toEqual(hj);
  });
  it('applies a manual ±1 day adjustment, clamped to ±1', () => {
    // -1 day from 1 Ramadan 1445 is the last day of Sha'ban (29 days that year in Umm al-Qura), i.e. the previous civil day.
    const minus = hijriFromGregorian(at(2024, 3, 11), -1)!;
    const prev = hijriFromGregorian(at(2024, 3, 10), 0)!;
    expect([minus.year, minus.month, minus.day]).toEqual([prev.year, prev.month, prev.day]);
    expect(minus.month).toBe(8);
    expect(hijriFromGregorian(at(2024, 3, 11), 1)!.day).toBe(2);
    expect(clampHijriAdjust(5)).toBe(1);
    expect(clampHijriAdjust(-3)).toBe(-1);
    expect(clampHijriAdjust(Number.NaN)).toBe(0);
    expect(hijriFromGregorian(at(2024, 3, 11), 7)!.adjustDays).toBe(1);
  });
  it('detects Ramadan for the Umm al-Qura Ramadan Isha rule', () => {
    expect(isRamadanHijri(hijriFromGregorian(at(2024, 3, 20), 0))).toBe(true);
    expect(isRamadanHijri(hijriFromGregorian(at(2024, 4, 10), 0))).toBe(false);
    expect(isRamadanHijri(null)).toBe(false);
  });
  it('falls back honestly when the runtime has no Umm al-Qura calendar', () => {
    const FakeIntl = { DateTimeFormat: function () { return { resolvedOptions: () => ({ calendar: 'gregory' }), formatToParts: () => [] }; } };
    expect(hijriFromGregorian(at(2024, 3, 11), 0, FakeIntl as unknown as typeof Intl)).toBeNull();
  });
  it('labels the result as Umm al-Qura and states the limitation', () => {
    const h = hijriFromGregorian(at(2024, 6, 15), 0)!;
    expect(hijriLabel(h, 'en')).toMatch(/Umm al-Qura/);
    expect(hijriLabel(h, 'en')).toMatch(/1445/);
    expect(pilgrimToolsStrings('en').hijriLimitation).toMatch(/Saudi authorities/);
  });
  it('the keepsake card no longer uses the generic islamic calendar', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'PilgrimageKeepsakeCard.tsx'), 'utf8');
    expect(src).not.toMatch(/u-ca-islamic['"`]/);
    expect(src).toMatch(/hijriFromGregorian/);
  });
});
