import { REVIEW_RULING_STRINGS } from '@/content/internalReview';
import type { SupportedLanguage } from '@/types';
import { getContentChannel, isReleaseChannel, type ContentChannel } from '@/content/contentChannel';
import { CONTENT_APPROVALS, type ContentApproval } from '@/content/contentApprovals';
import { payloadString, shownPayload } from '@/content/reviewText';

/**
 * v10.2 (plan item S1 "common mistakes + women's practical notes"). General, widely agreed guidance only — not a
 * fatwa. Where the madhhabs differ the text says so. Needs a scholar review before a production release (DECISIONS).
 */
export interface MistakeNote {
  id: string;
  ritual: 'tawaf' | 'sai' | 'ihram' | 'general' | 'women';
  mistake: string;
  correct: string;
}

interface MistakeKeySpec {
  id: string;
  ritual: MistakeNote['ritual'];
  mistakeKey: string;
  correctKey: string;
}

const MISTAKE_KEY_SPECS: MistakeKeySpec[] = [
  { id: 'tawaf-start', ritual: 'tawaf', mistakeKey: 'mistake_tawaf_start_q', correctKey: 'mistake_tawaf_start_a' },
  { id: 'tawaf-hijr', ritual: 'tawaf', mistakeKey: 'mistake_tawaf_hijr_q', correctKey: 'mistake_tawaf_hijr_a' },
  { id: 'tawaf-push', ritual: 'tawaf', mistakeKey: 'mistake_tawaf_push_q', correctKey: 'mistake_tawaf_push_a' },
  { id: 'tawaf-dua-per-round', ritual: 'tawaf', mistakeKey: 'mistake_tawaf_dua_per_round_q', correctKey: 'mistake_tawaf_dua_per_round_a' },
  { id: 'tawaf-doubt', ritual: 'tawaf', mistakeKey: 'mistake_tawaf_doubt_q', correctKey: 'mistake_tawaf_doubt_a' },
  { id: 'tawaf-wudu', ritual: 'tawaf', mistakeKey: 'mistake_tawaf_wudu_q', correctKey: 'mistake_tawaf_wudu_a' },
  { id: 'tawaf-idtiba', ritual: 'tawaf', mistakeKey: 'mistake_tawaf_idtiba_q', correctKey: 'mistake_tawaf_idtiba_a' },
  { id: 'tawaf-raml', ritual: 'tawaf', mistakeKey: 'mistake_tawaf_raml_q', correctKey: 'mistake_tawaf_raml_a' },
  { id: 'maqam-crowd', ritual: 'tawaf', mistakeKey: 'mistake_maqam_crowd_q', correctKey: 'mistake_maqam_crowd_a' },
  { id: 'sai-count', ritual: 'sai', mistakeKey: 'mistake_sai_count_q', correctKey: 'mistake_sai_count_a' },
  { id: 'sai-run', ritual: 'sai', mistakeKey: 'mistake_sai_run_q', correctKey: 'mistake_sai_run_a' },
  { id: 'ihram-perfume', ritual: 'ihram', mistakeKey: 'mistake_ihram_perfume_q', correctKey: 'mistake_ihram_perfume_a' },
  { id: 'ihram-miqat', ritual: 'ihram', mistakeKey: 'mistake_ihram_miqat_q', correctKey: 'mistake_ihram_miqat_a' },
  { id: 'halq', ritual: 'general', mistakeKey: 'mistake_halq_q', correctKey: 'mistake_halq_a' },
  { id: 'jamarat-all-at-once', ritual: 'general', mistakeKey: 'mistake_jamarat_all_at_once_q', correctKey: 'mistake_jamarat_all_at_once_a' },
  { id: 'women-period', ritual: 'women', mistakeKey: 'mistake_women_period_q', correctKey: 'mistake_women_period_a' },
  { id: 'women-ihram-clothes', ritual: 'women', mistakeKey: 'mistake_women_ihram_clothes_q', correctKey: 'mistake_women_ihram_clothes_a' },
  { id: 'women-mahram-travel', ritual: 'women', mistakeKey: 'mistake_women_mahram_travel_q', correctKey: 'mistake_women_mahram_travel_a' },
  { id: 'women-crowd-safety', ritual: 'women', mistakeKey: 'mistake_women_crowd_safety_q', correctKey: 'mistake_women_crowd_safety_a' },
  { id: 'rawdah-permit', ritual: 'general', mistakeKey: 'mistake_rawdah_permit_q', correctKey: 'mistake_rawdah_permit_a' },
];

/** ISL fix r1 (D3): the text comes from the internal review module, which is an empty stub in release builds. */
function allCommonMistakes(lang: SupportedLanguage): MistakeNote[] {
  const table = REVIEW_RULING_STRINGS[lang] ?? {};
  const en = REVIEW_RULING_STRINGS.en ?? {};
  const out: MistakeNote[] = [];
  for (const spec of MISTAKE_KEY_SPECS) {
    const mistake = table[spec.mistakeKey] ?? en[spec.mistakeKey];
    const correct = table[spec.correctKey] ?? en[spec.correctKey];
    if (mistake && correct) out.push({ id: spec.id, ritual: spec.ritual, mistake, correct });
  }
  return out;
}

/**
 * ISL fix r1 (D2): the notes this build may show. They are unreviewed instructional rulings (content manifest items
 * `mistake:<id>`, kind fiqh_ruling), so a release build shows none until a qualified reviewer approves them; the
 * internal review build shows all of them. Screens show a "hidden until reviewed" notice when the list is empty.
 * ISL fix r2: in a release build an approved note's text comes from src/content/approvedContent.ts (the internal review
 * fixtures are an empty stub there), so approval can actually bring a note back.
 */
export function getCommonMistakes(
  lang: SupportedLanguage,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): MistakeNote[] {
  if (!isReleaseChannel(channel)) return allCommonMistakes(lang);
  const out: MistakeNote[] = [];
  for (const spec of MISTAKE_KEY_SPECS) {
    const p = shownPayload(`mistake:${spec.id}`, channel, approvals);
    const mistake = payloadString(p, spec.mistakeKey, lang);
    const correct = payloadString(p, spec.correctKey, lang);
    if (mistake && correct) out.push({ id: spec.id, ritual: spec.ritual, mistake, correct });
  }
  return out;
}

/** Every note in English, whatever the channel: data for tests and the internal review fixtures, not for screens. */
export const COMMON_MISTAKES: MistakeNote[] = allCommonMistakes('en');
