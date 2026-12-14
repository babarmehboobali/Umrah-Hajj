/**
 * v11.6.0 i18n layer (26 locales, same set as the base dictionary): first-run demo, Invite card, backup, group mailbox,
 * Daylight / Match-system theme names. v116T(lang) falls back to English. Completeness: __tests__/v116I18n.test.ts.
 */
import type { SupportedLanguage } from '@/types';
import { v116_en, type V116Strings } from './en';
import { v116_ar } from './ar';
import { v116_ur } from './ur';
import { v116_fa } from './fa';
import { v116_ps } from './ps';
import { v116_sd } from './sd';
import { v116_id } from './id';
import { v116_ms } from './ms';
import { v116_bn } from './bn';
import { v116_tr } from './tr';
import { v116_fr } from './fr';
import { v116_de } from './de';
import { v116_es } from './es';
import { v116_ru } from './ru';
import { v116_uz } from './uz';
import { v116_ha } from './ha';
import { v116_sw } from './sw';
import { v116_zh } from './zh';
import { v116_hi } from './hi';
import { v116_ta } from './ta';
import { v116_ml } from './ml';
import { v116_az } from './az';
import { v116_kk } from './kk';
import { v116_sq } from './sq';
import { v116_bs } from './bs';
import { v116_so } from './so';

export type { V116Strings } from './en';

export const V116_LOCALES: Record<SupportedLanguage, V116Strings> = {
  en: v116_en,
  ar: v116_ar, ur: v116_ur, fa: v116_fa, ps: v116_ps, sd: v116_sd, id: v116_id, ms: v116_ms, bn: v116_bn, tr: v116_tr, fr: v116_fr, de: v116_de, es: v116_es, ru: v116_ru, uz: v116_uz, ha: v116_ha, sw: v116_sw, zh: v116_zh, hi: v116_hi, ta: v116_ta, ml: v116_ml, az: v116_az, kk: v116_kk, sq: v116_sq, bs: v116_bs, so: v116_so,
};

export function v116T(lang: SupportedLanguage): V116Strings {
  return V116_LOCALES[lang] ?? v116_en;
}
