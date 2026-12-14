/**
 * ISL-OD-6 wiring: the user's Asr school and Ramadan Isha choice reach the prayer screens; 'auto' Ramadan follows the
 * Umm al-Qura Hijri month (with the user's ±1 day adjustment); the method, Asr school and the "calculated" note show.
 */
import * as fs from 'fs';
import * as path from 'path';
import { resolvePrayerOptions, prayerSettingsSummary } from '@/features/worship/prayerSettings';

const root = path.join(__dirname, '..');
const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

describe('prayer settings', () => {
  it('auto Ramadan Isha follows the Umm al-Qura month', () => {
    const p = { asrSchool: 'standard' as const, ramadanIsha: 'auto' as const, hijriAdjustDays: 0 };
    expect(resolvePrayerOptions(p, noon(2024, 3, 20))).toEqual({ method: 'umm_al_qura', asr: 'standard', ramadan: true });
    expect(resolvePrayerOptions(p, noon(2024, 4, 20)).ramadan).toBe(false);
    // 2024-03-10 is 29 Sha'ban; +1 day adjustment makes it 1 Ramadan.
    expect(resolvePrayerOptions(p, noon(2024, 3, 10)).ramadan).toBe(false);
    expect(resolvePrayerOptions({ ...p, hijriAdjustDays: 1 }, noon(2024, 3, 10)).ramadan).toBe(true);
  });
  it('manual on/off overrides the calendar; Hanafi Asr passes through', () => {
    expect(resolvePrayerOptions({ asrSchool: 'hanafi', ramadanIsha: 'on', hijriAdjustDays: 0 }, noon(2024, 1, 1))).toEqual({ method: 'umm_al_qura', asr: 'hanafi', ramadan: true });
    expect(resolvePrayerOptions({ asrSchool: 'standard', ramadanIsha: 'off', hijriAdjustDays: 0 }, noon(2024, 3, 20)).ramadan).toBe(false);
  });
  it('summarises the method, Asr school and Ramadan rule in en/ar/ur', () => {
    const en = prayerSettingsSummary({ method: 'umm_al_qura', asr: 'hanafi', ramadan: true }, 'en');
    expect(en).toEqual(expect.arrayContaining(['Umm al-Qura (Makkah)', 'Asr: Hanafi', 'Ramadan: Isha 120 minutes after Maghrib (Umm al-Qura)']));
    expect(prayerSettingsSummary({ method: 'umm_al_qura', asr: 'standard', ramadan: false }, 'ar').length).toBeGreaterThanOrEqual(2);
  });
  it('the prayer screens use the stored settings', () => {
    for (const f of ['app/(modals)/timings.tsx', 'app/(tabs)/guide.tsx']) {
      const src = fs.readFileSync(path.join(root, f), 'utf8');
      expect(src).toMatch(/resolvePrayerOptions\(/);
      expect(src).toMatch(/computeOfflinePrayerTimes\([^)]*prayerOpts/);
    }
    const card = fs.readFileSync(path.join(root, 'src/features/worship/PrayerSettingsCard.tsx'), 'utf8');
    for (const key of ['prayerAsrHanafi', 'prayerAsrStandard', 'prayerRamadanIsha', 'prayerCalculatedNote', 'hijriLimitation', 'hijriAdjustMinus', 'hijriAdjustPlus']) {
      expect(card).toContain(key);
    }
    expect(card).toMatch(/minHeight: 48/);
  });
});
