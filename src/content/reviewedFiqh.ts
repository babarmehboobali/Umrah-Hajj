/**
 * ISL fix r8 (review r7 C-R7-D1 / R7-5; owner decision 2026-12-08: approval per item, language and reviewed version,
 * English fallback accurately labelled): the ONE per-language reviewed view of the fiqh rulings. Every screen and engine
 * that shows a ruling uses `reviewedFiqhViews`; none reads src/data/fiqhDatabase raw values, the internal review
 * fixtures or the shared English `ruling` JSON for display.
 *
 * For each ruling, in the requested language:
 * - the language's own strings, when that language's text matches an approval (item, language, SHA-256; see
 *   src/content/reviewText.ts `shownPayload`), complete (question, the four madhhab rulings, reference) and unlabelled;
 * - otherwise the approved English strings, complete, each marked with ENGLISH_FALLBACK_LABEL ("[English]"), never
 *   presented as a translation;
 * - otherwise nothing (no other language's text, no unapproved translation, no unlabelled English).
 * A one-character change of a reviewed text changes its SHA-256, so the approval no longer matches and the ruling is
 * hidden again in that language (and so is the English fallback built from it).
 *
 * The structure the view needs without English text comes from non-text identifiers: the i18n key names (a fixed naming
 * rule, `fiqhKeyMap`) and the section code (`FIQH_RULING_CATEGORIES`). Search keywords (English) are used only when
 * the English text is approved (or in the internal review build), never displayed. Ported from the idea of the r8
 * cross-app package's reviewedFiqhView contract (candidate/content-policy/reviewedFiqh.ts), adapted to this app's
 * approval register and payloads; no religious text is written here.
 */
import type { FiqhRuling, Madhhab } from '@/types';
import { getContentChannel, type ContentChannel } from './contentChannel';
import { CONTENT_APPROVALS, type ContentApproval } from './contentApprovals';
import { APPROVED_CONTENT, type ApprovedContentEntry } from './approvedContent';
import { FIQH_RULING_CATEGORIES, FIQH_RULING_IDS } from './reviewItemIds';
import { englishFallback, ENGLISH_FALLBACK_LABEL, shownPayload, type TextPayload } from './reviewText';

const MADHHABS: readonly Madhhab[] = ['hanafi', 'shafii', 'maliki', 'hanbali'];

/** The i18n key names of one ruling's strings (identifiers, not text). */
export interface FiqhStringKeys {
  urgentPill: string;
  question: string;
  rulings: Record<Madhhab, string>;
  reference: string;
}

/** The key names of ruling `id` (fixed rule `fiqh_<id with _>_<field>`; checked against the fixtures by the r8 tests). */
export function fiqhKeyMap(id: string): FiqhStringKeys {
  const b = `fiqh_${id.replace(/-/g, '_')}`;
  return {
    urgentPill: `${b}_pill`,
    question: `${b}_q`,
    rulings: { hanafi: `${b}_hanafi`, shafii: `${b}_shafii`, maliki: `${b}_maliki`, hanbali: `${b}_hanbali` },
    reference: `${b}_ref`,
  };
}

/** The screen section of ruling `id` (a code), or undefined for an unknown id. */
export function fiqhCategory(id: string): FiqhRuling['category'] | undefined {
  return FIQH_RULING_CATEGORIES[id];
}

/** A ruling as one language may show it. `locale` is the language of the text; `languageLabel` is set for English fallback. */
export interface ReviewedFiqhView extends FiqhRuling {
  locale: string;
  languageLabel: string | null;
}

type Texts = { urgentPill: string; question: string; rulings: Record<Madhhab, string>; reference: string };

/** One language's complete text of a ruling from a shown payload, or null (missing, or not approved in that language). */
function textsIn(p: TextPayload, keys: FiqhStringKeys, locale: string): Texts | null {
  const get = (k: string) => {
    const v = p[`${locale}.${k}`];
    return typeof v === 'string' && v.trim() ? v : null;
  };
  const question = get(keys.question);
  const reference = get(keys.reference);
  const rulings = {} as Record<Madhhab, string>;
  for (const m of MADHHABS) {
    const v = get(keys.rulings[m]);
    if (!v) return null;
    rulings[m] = v;
  }
  if (!question || !reference) return null;
  return { urgentPill: get(keys.urgentPill) ?? '', question, rulings, reference };
}

function keywordsOf(p: TextPayload): string[] {
  if (typeof p.ruling !== 'string') return [];
  try {
    const k = (JSON.parse(p.ruling) as { keywords?: unknown }).keywords;
    return Array.isArray(k) ? k.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * The fiqh rulings this build may show in `language`, in manifest order. Release with the empty register: [].
 * `approved` is the generated approved content (src/content/approvedContent.ts); tests pass their own.
 */
export function reviewedFiqhViews(
  language: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
  approved: Readonly<Record<string, ApprovedContentEntry>> = APPROVED_CONTENT,
): ReviewedFiqhView[] {
  const out: ReviewedFiqhView[] = [];
  for (const id of FIQH_RULING_IDS) {
    const category = fiqhCategory(id);
    if (!category) continue;
    const p = shownPayload(`fiqh:${id}`, channel, approvals, approved);
    if (!p) continue;
    const keys = fiqhKeyMap(id);
    const own = textsIn(p, keys, language);
    let texts: Texts;
    let locale = language;
    let languageLabel: string | null = null;
    if (own) {
      texts = own;
    } else {
      const en = language === 'en' ? null : textsIn(p, keys, 'en');
      if (!en) continue;
      locale = 'en';
      languageLabel = ENGLISH_FALLBACK_LABEL;
      const mark = (v: string) => (v ? englishFallback(v) : v);
      texts = {
        urgentPill: mark(en.urgentPill),
        question: mark(en.question),
        rulings: { hanafi: mark(en.rulings.hanafi), shafii: mark(en.rulings.shafii), maliki: mark(en.rulings.maliki), hanbali: mark(en.rulings.hanbali) },
        reference: mark(en.reference),
      };
    }
    out.push({
      id,
      category,
      urgentPill: texts.urgentPill || undefined,
      question: texts.question,
      rulings: texts.rulings,
      reference: texts.reference,
      keywords: keywordsOf(p),
      locale,
      languageLabel,
    });
  }
  return out;
}
