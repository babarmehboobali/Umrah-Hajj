/** ISL fix r2 (R2-1): INTERNAL REVIEW FIXTURE, keyed by language. See ../index.ts. */
import { duaMeanings_ar } from './ar';
import { duaMeanings_az } from './az';
import { duaMeanings_bn } from './bn';
import { duaMeanings_bs } from './bs';
import { duaMeanings_de } from './de';
import { duaMeanings_en } from './en';
import { duaMeanings_es } from './es';
import { duaMeanings_fa } from './fa';
import { duaMeanings_fr } from './fr';
import { duaMeanings_ha } from './ha';
import { duaMeanings_hi } from './hi';
import { duaMeanings_id } from './id';
import { duaMeanings_kk } from './kk';
import { duaMeanings_ml } from './ml';
import { duaMeanings_ms } from './ms';
import { duaMeanings_ps } from './ps';
import { duaMeanings_ru } from './ru';
import { duaMeanings_sd } from './sd';
import { duaMeanings_so } from './so';
import { duaMeanings_sq } from './sq';
import { duaMeanings_sw } from './sw';
import { duaMeanings_ta } from './ta';
import { duaMeanings_tr } from './tr';
import { duaMeanings_ur } from './ur';
import { duaMeanings_uz } from './uz';
import { duaMeanings_zh } from './zh';

export const REVIEW_DUA_MEANINGS: Record<string, Record<string, string>> = {
  ar: duaMeanings_ar,
  az: duaMeanings_az,
  bn: duaMeanings_bn,
  bs: duaMeanings_bs,
  de: duaMeanings_de,
  en: duaMeanings_en,
  es: duaMeanings_es,
  fa: duaMeanings_fa,
  fr: duaMeanings_fr,
  ha: duaMeanings_ha,
  hi: duaMeanings_hi,
  id: duaMeanings_id,
  kk: duaMeanings_kk,
  ml: duaMeanings_ml,
  ms: duaMeanings_ms,
  ps: duaMeanings_ps,
  ru: duaMeanings_ru,
  sd: duaMeanings_sd,
  so: duaMeanings_so,
  sq: duaMeanings_sq,
  sw: duaMeanings_sw,
  ta: duaMeanings_ta,
  tr: duaMeanings_tr,
  ur: duaMeanings_ur,
  uz: duaMeanings_uz,
  zh: duaMeanings_zh,
};
