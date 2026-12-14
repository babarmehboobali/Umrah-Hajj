/**
 * ISL-OD-6 mandatory correction: the Sa'i (sai-safa) Arabic is only the ayah fragment of Qur'an 2:158
 * ("Indeed, Safa and Marwa are among the symbols of Allah"). The transliteration and meanings added a sentence that
 * is not in the Arabic field. Fix: the added sentence is removed (no text invented); locales whose meaning text does
 * not match the Arabic fall back to the corrected English until a reviewer checks them.
 */
import { RITUAL_DUAS, getDuaTranslation } from '@/data/ritualDuas';
import { ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import type { SupportedLanguage } from '@/types';

const sai = RITUAL_DUAS.find((d) => d.id === 'sai-safa')!;

describe('ISL-OD-6 Sa’i Arabic/translation match', () => {
  it('keeps the Arabic ayah fragment unchanged', () => {
    expect(sai.arabic).toBe('إِنَّ الصَّفَا وَالْمَرْوَةَ مِنْ شَعَائِرِ اللَّهِ');
  });
  it('transliteration and EN/UR meanings contain only what the Arabic says', () => {
    expect(sai.transliteration).not.toMatch(/Abda/i);
    expect(sai.translationEn).not.toMatch(/I begin/i);
    expect(sai.translationUr).not.toMatch(/شروع|ابتدا/);
    expect(sai.translationEn).toBe('Indeed, Safa and Marwa are among the symbols of Allah.');
  });
  it('no language shows a meaning with content that is not in the Arabic, in either channel', () => {
    for (const channel of ['release', 'internal-review'] as const) {
      for (const lang of ALL_SUPPORTED_LANGUAGES as SupportedLanguage[]) {
        const m = getDuaTranslation(sai, lang, channel);
        if (lang === 'ur') expect(m).toBe(sai.translationUr);
        else expect(m).toBe(sai.translationEn);
      }
    }
  });
});
