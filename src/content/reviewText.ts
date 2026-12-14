/**
 * ISL fix r2 (R2-1): the one place where religious text is looked up by manifest id, for every build.
 *
 * - Internal review build: the text comes from the internal review fixtures (src/content/internalReview).
 * - Release build: only an item that `isItemShown` allows (a valid approval in src/content/contentApprovals.ts), and
 *   its text comes from the generated src/content/approvedContent.ts. The internal review fixtures are an empty stub
 *   in a release bundle, so an unapproved item has no text there at all. (Under Jest the fixtures are present, so a
 *   test can pass its own approvals list and see what a regenerated approvedContent.ts would carry.)
 *
 * A payload maps a field (`arabic`, `transliteration`, `meaning`, `ruling`, `keys`) or `<locale>.<string key>` to
 * the unchanged text.
 *
 * ISL fix r6 (owner decision 2026-12-08): approval is per item, per language and per reviewed version. A release build
 * shows an item's text in a language only when the register holds an approval for that item and language whose
 * `textSha256` equals the SHA-256 of that language's current text (`reviewedTextSha256`). Approving English never
 * publishes another language. Where a language has no approval but English has, the screens may show the approved
 * English text marked with the plain label "[English]" (`englishFallback`); it is never presented as a translation.
 */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { LANGUAGE_NATIVE_NAMES } from '@/i18n/languageNames';
import { getContentChannel, type ContentChannel } from './contentChannel';
import { CONTENT_ACCEPTANCES, validApprovalsByItem, type ContentApproval } from './contentApprovals';
import { isItemShown } from './releaseGate';
import { APPROVED_CONTENT, type ApprovedContentEntry, type ApprovedLocale } from './approvedContent';
import { HAJJ_ROADMAP_DAYS, HAJJ_ROADMAP_TASK_KEYS, R3_RITUAL_NOTE_KEYS, R4_RITUAL_NOTE_KEYS, R5_RITUAL_NOTE_KEYS, R6_RITUAL_NOTE_KEYS, R8_RITUAL_NOTE_KEYS, UMRAH_STEP_PHASES } from './reviewItemIds';
import {
  FIQH_I18N_KEYS,
  FIQH_RULINGS_DATA,
  REVIEW_DUA_MEANINGS,
  REVIEW_DUA_TEXT,
  REVIEW_NOTE_STRINGS,
  REVIEW_RULING_STRINGS,
  REVIEW_STANDALONE_DUA_ARABIC,
  REVIEW_RECITATION_CLAIM_STRINGS,
} from './internalReview';

export type TextPayload = Readonly<Record<string, string>>;

/** The string keys (in the internal review note tables) that make up each ritual note manifest item. */
export const RITUAL_NOTE_SOURCE_KEYS: Readonly<Record<string, readonly string[]>> = {
  ...Object.fromEntries(UMRAH_STEP_PHASES.map((phase, i) => [`umrah-step-tip:${phase}`, [`umrahStep${i + 1}Tip`]])),
  'tawaf-raml': ['tawafRamlNote'],
  'sai-green-lights': ['saiGreenLightNote'],
  'sai-legs': ['saiLegSafaToMarwa', 'saiLegMarwaToSafa', 'saiStartsAtSafa', 'saiComplete'],
  'counter-tap-when-tawaf': ['counterLimitTapWhenTawaf'],
  'counter-tap-when-sai': ['counterLimitTapWhenSai'],
  'counter-unsure': ['counterLimitUnsure'],
  // ISL fix r2 (R2-2)
  'landmark-102': ['haramLandmark102Desc'],
  'landmark-121': ['haramLandmark121Desc'],
  ...Object.fromEntries(HAJJ_ROADMAP_DAYS.map((d) => [`hajj-roadmap:${d}`, HAJJ_ROADMAP_TASK_KEYS[d]!])),
  'hajj-day10-order': ['hajjDay10OrderMadhhabNote'],
  // ISL fix r3 (C1-C7)
  ...R3_RITUAL_NOTE_KEYS,
  // ISL fix r4 (D1-D3)
  ...R4_RITUAL_NOTE_KEYS,
  // ISL fix r5 (C-R5-H1, H2)
  ...R5_RITUAL_NOTE_KEYS,
  // ISL fix r6 (D-R6-C1, landmark 112 name, day titles 8 / 9 / 13)
  ...R6_RITUAL_NOTE_KEYS,
  // ISL fix r8 (C-R7-D2 Day 10 order of rites, landmark 338)
  ...R8_RITUAL_NOTE_KEYS,
};

const duaKey = (id: string) => `duaMeaning_${id.replace(/-/g, '_')}`;
const mistakeKeys = (id: string) => [`mistake_${id.replace(/-/g, '_')}_q`, `mistake_${id.replace(/-/g, '_')}_a`];

function perLocale(tables: Record<string, Record<string, string>>, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const locale of Object.keys(tables).sort()) {
    for (const key of keys) {
      const v = tables[locale]?.[key];
      if (typeof v === 'string' && v) out[`${locale}.${key}`] = v;
    }
  }
  return out;
}

const nonEmpty = (p: Record<string, string>): TextPayload | null => (Object.keys(p).length ? p : null);

/**
 * The internal review fixture tables (a release bundle has the empty stub). A test that simulates a release bundle can
 * pass the real tables to compute what a reviewer's approval hash must be (ISL fix r6).
 */
export interface ReviewFixtures {
  FIQH_I18N_KEYS: typeof FIQH_I18N_KEYS;
  FIQH_RULINGS_DATA: typeof FIQH_RULINGS_DATA;
  REVIEW_DUA_MEANINGS: typeof REVIEW_DUA_MEANINGS;
  REVIEW_DUA_TEXT: typeof REVIEW_DUA_TEXT;
  REVIEW_NOTE_STRINGS: typeof REVIEW_NOTE_STRINGS;
  REVIEW_RULING_STRINGS: typeof REVIEW_RULING_STRINGS;
  REVIEW_STANDALONE_DUA_ARABIC: typeof REVIEW_STANDALONE_DUA_ARABIC;
}
const FIXTURES: ReviewFixtures = {
  FIQH_I18N_KEYS,
  FIQH_RULINGS_DATA,
  REVIEW_DUA_MEANINGS,
  REVIEW_DUA_TEXT,
  REVIEW_NOTE_STRINGS,
  REVIEW_RULING_STRINGS,
  REVIEW_STANDALONE_DUA_ARABIC,
};

/** The text of a manifest item as the internal review fixtures hold it (null when there is none, e.g. in release). */
export function internalReviewPayload(itemId: string, f: ReviewFixtures = FIXTURES): TextPayload | null {
  const [prefix, ...rest] = String(itemId).split(':');
  const id = rest[0] ?? '';
  switch (prefix) {
    case 'dua-arabic': {
      const d = f.REVIEW_DUA_TEXT[id];
      if (d) return { arabic: d.arabic, transliteration: d.transliteration };
      const standalone = rest.length === 1 ? f.REVIEW_STANDALONE_DUA_ARABIC[id] : undefined;
      return standalone ? { arabic: standalone } : null;
    }
    case 'dua-meaning': {
      const d = f.REVIEW_DUA_TEXT[id];
      const locale = rest[1] ?? '';
      if (!d || rest.length !== 2) return null;
      const meaning = locale === 'en' ? d.translationEn : locale === 'ur' ? d.translationUr : f.REVIEW_DUA_MEANINGS[locale]?.[duaKey(id)];
      return meaning ? { meaning } : null;
    }
    case 'ritual-note': {
      const keys = RITUAL_NOTE_SOURCE_KEYS[rest.join(':')];
      return keys ? nonEmpty(perLocale(f.REVIEW_NOTE_STRINGS, keys)) : null;
    }
    case 'fiqh': {
      const ruling = f.FIQH_RULINGS_DATA.find((r) => r.id === id);
      const keys = f.FIQH_I18N_KEYS[id];
      if (!ruling || !keys) return null;
      const stringKeys = [keys.urgentPill, keys.question, keys.reference, ...Object.values(keys.rulings)].filter(Boolean) as string[];
      return { ruling: JSON.stringify(ruling), keys: JSON.stringify(keys), ...perLocale(f.REVIEW_RULING_STRINGS, stringKeys) };
    }
    case 'mistake':
      return nonEmpty(perLocale(f.REVIEW_RULING_STRINGS, mistakeKeys(id)));
    default:
      return null;
  }
}

/** Fields of a payload that are not per language (the du'a Arabic, a du'a meaning, a ruling's structure). */
const SHARED_FIELDS: readonly string[] = ['arabic', 'transliteration', 'meaning', 'ruling', 'keys'];

/**
 * ISL fix r6: the part of an item's text that an approval in `locale` covers, or null when that language has no text.
 * - `dua-arabic:*`: the Arabic and transliteration, approved as `ar`.
 * - `dua-meaning:<id>:<locale>`: the meaning, approved in its own locale only.
 * - ritual notes, fiqh rulings, Common Mistakes: the `<locale>.<key>` strings of that language.
 * - ISL fix r8 (review r7 C-R7-D1 / R7-5): a fiqh ruling's shared `ruling` / `keys` JSON holds English text (question,
 *   rulings, reference, keywords), so only an English approval covers it; an approval in another language covers that
 *   language's strings only (the same rule as release-verifier/verify.js localeSlice). Screens never show the JSON
 *   text: they use the per-language projection in src/content/reviewedFiqh.ts.
 */
export function localeSlice(itemId: string, payload: TextPayload | null, locale: string): Record<string, string> | null {
  if (!payload || !locale) return null;
  const parts = String(itemId).split(':');
  const out: Record<string, string> = {};
  if (parts[0] === 'dua-arabic') {
    if (locale !== 'ar') return null;
    for (const f of ['arabic', 'transliteration']) if (typeof payload[f] === 'string') out[f] = payload[f]!;
  } else if (parts[0] === 'dua-meaning') {
    if (locale !== parts[2] || typeof payload.meaning !== 'string') return null;
    out.meaning = payload.meaning;
  } else {
    for (const [k, v] of Object.entries(payload)) if (k.startsWith(`${locale}.`) && typeof v === 'string') out[k] = v;
    if (!Object.keys(out).length) return null;
    if (parts[0] === 'fiqh' && locale === 'en') for (const f of ['ruling', 'keys']) if (typeof payload[f] === 'string') out[f] = payload[f]!;
  }
  return Object.keys(out).length ? out : null;
}

/** The SHA-256 (hex) of a locale slice: JSON of its [key, text] pairs sorted by key. */
export function sliceSha256(slice: Readonly<Record<string, string>>): string {
  const canonical = JSON.stringify(Object.keys(slice).sort().map((k) => [k, slice[k]]));
  return bytesToHex(sha256(utf8ToBytes(canonical)));
}

/**
 * The value a reviewer's approval of `itemId` in `locale` must carry as `textSha256`: the SHA-256 of that language's
 * text as the internal review fixtures hold it now, or null when that language has no text for this item.
 */
export function reviewedTextSha256(itemId: string, locale: string, payload: TextPayload | null = internalReviewPayload(itemId)): string | null {
  const slice = localeSlice(itemId, payload, locale);
  return slice ? sliceSha256(slice) : null;
}

/** The approvals of `itemId` that match the given text (same language text, same SHA-256), and that text. */
function matchApprovals(
  itemId: string,
  source: TextPayload | null,
  approvals: readonly ContentApproval[],
): { matched: ContentApproval[]; text: Record<string, string> } {
  const matched: ContentApproval[] = [];
  const text: Record<string, string> = {};
  for (const a of validApprovalsByItem(approvals).get(itemId) ?? []) {
    const slice = localeSlice(itemId, source, a.locale);
    if (!slice || sliceSha256(slice) !== a.textSha256) continue; // text changed since review, or no text: hidden
    matched.push(a);
    Object.assign(text, slice);
  }
  return { matched, text };
}

/** Approvals in a list whose text no longer matches (edited after review, or no text): they publish nothing. */
export function staleApprovals(approvals: readonly ContentApproval[] = CONTENT_ACCEPTANCES): ContentApproval[] {
  const out: ContentApproval[] = [];
  for (const [itemId, list] of validApprovalsByItem(approvals)) {
    const { matched } = matchApprovals(itemId, internalReviewPayload(itemId), list);
    for (const a of list) if (!matched.includes(a)) out.push(a);
  }
  return out;
}

/** The text this build may show for a manifest item, or null (not approved for release, or no text). */
export function shownPayload(
  itemId: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_ACCEPTANCES,
  approved: Readonly<Record<string, ApprovedContentEntry>> = APPROVED_CONTENT,
): TextPayload | null {
  if (!isItemShown(itemId, channel, approvals)) return null;
  if (channel === 'internal-review') return internalReviewPayload(itemId);
  // ISL fix r6: only the languages whose current text matches an approval (item, language, SHA-256).
  const source = approved[itemId]?.text ?? internalReviewPayload(itemId);
  return nonEmpty(matchApprovals(itemId, source, approvals).text);
}

/** ISL fix r6: the plain label marking approved English text shown in another language (the language's own name). */
export const ENGLISH_FALLBACK_LABEL = `[${LANGUAGE_NATIVE_NAMES.en}]`;

/** Approved English text shown in another language, marked as English (not presented as a translation). */
export function englishFallback(text: string): string {
  return `${ENGLISH_FALLBACK_LABEL} ${text}`;
}

/**
 * A localized string from a payload: this language, else the English text marked "[English]" (ISL fix r6, owner
 * decision: accurately labelled English fallback), else null.
 */
export function payloadString(payload: TextPayload | null, key: string, language: string): string | null {
  if (!payload) return null;
  const own = payload[`${language}.${key}`];
  if (own) return own;
  const en = payload[`en.${key}`];
  if (!en) return null;
  return language === 'en' ? en : englishFallback(en);
}

/**
 * What src/content/approvedContent.ts must hold for these approvals: per item, the approvals whose language text still
 * matches its SHA-256 (with reviewer and date) and exactly that text, unchanged. Stale or invalid approvals add nothing.
 */
export function buildApprovedContent(approvals: readonly ContentApproval[] = CONTENT_ACCEPTANCES): Record<string, ApprovedContentEntry> {
  const out: Record<string, ApprovedContentEntry> = {};
  const byItem = validApprovalsByItem(approvals);
  for (const id of [...byItem.keys()].sort()) {
    const { matched, text } = matchApprovals(id, internalReviewPayload(id), byItem.get(id)!);
    if (!matched.length) continue;
    const locales: ApprovedLocale[] = matched
      .map((a) => a.basis === 'source_verified_quotation'
        ? { locale: a.locale, textSha256: a.textSha256, basis: a.basis, ownerDecision: a.ownerDecision, verifiedBy: a.verifiedBy,
            verifiedOn: a.verifiedOn, status: a.status, sourceRefs: a.sourceRefs, textRelation: a.textRelation }
        : { locale: a.locale, textSha256: a.textSha256, reviewer: a.reviewer, reviewedOn: a.reviewedOn })
      .sort((x, y) => (x.locale < y.locale ? -1 : x.locale > y.locale ? 1 : 0));
    const sortedText: Record<string, string> = {};
    for (const k of Object.keys(text).sort()) sortedText[k] = text[k]!;
    out[id] = { approvals: locales, text: sortedText };
  }
  return out;
}

/** The source of src/content/approvedContent.ts for this content (the header comment is kept from the template). */
export function renderApprovedContentModule(header: string, content: Record<string, ApprovedContentEntry>): string {
  const body = Object.keys(content).length ? `${JSON.stringify(content, null, 2)}` : '{}';
  return `${header}export const APPROVED_CONTENT: Readonly<Record<string, ApprovedContentEntry>> = ${body};\n`;
}

/**
 * ISL fix r4 (CR-1): a recitation / du'a audio claim line as the internal review fixture holds it (the locale's, else
 * English), or null. Empty in a release bundle (the fixtures are the stub there). Used by src/features/dua/recitationClaims.ts,
 * which shows it only when the recordings are bundled.
 */
export function internalReviewRecitationClaim(key: string, locale: string): string | null {
  const table = REVIEW_RECITATION_CLAIM_STRINGS as Record<string, Record<string, string> | undefined>;
  return table[locale]?.[key] ?? table.en?.[key] ?? null;
}
