/**
 * ISL fix r1, owner policy (a): THE APPROVALS REGISTER. Owner decision 2026-12-08: "Keep religious text and restricted
 * media behind explicit release-content acceptance gates", and item 4: a qualified Hajj/Umrah religious reviewer must
 * approve instructional rulings, Arabic–translation matching and school-specific content before publication.
 *
 * A religious text item reaches a release build only when this register holds a valid approval for its manifest id
 * (see src/content/releaseContentManifest.ts) IN THAT LANGUAGE (ISL fix r6): item id, locale, the SHA-256 of the exact
 * reviewed text, the reviewer's name and the date of the review (YYYY-MM-DD). The text publishes in a language only
 * while that language's current text hashes to the approved value. An approval with no reviewer, a bad date, an
 * unknown id, a language the item cannot take or a malformed hash is ignored, and a Jest test fails on it.
 *
 * CONTENT_APPROVALS records only an owner-appointed reviewer's decision and remains empty. A developer or AI never
 * invents that decision. Owner instruction 2026-12-13 separately authorizes a bounded source_verified_quotation
 * basis for 13 existing quotation IDs; CONTENT_ACCEPTANCES combines that exact closed set with human approvals.
 * This source basis is not human scholarly review and cannot accept fiqh, other instructions, or audio. See
 * docs/RELEASE_CONTENT_GATE_IMPACT.md.
 */
import { ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import SOURCE_VERIFIED_DUA_POLICY from './sourceVerifiedDuas.json';
import { COMMON_MISTAKE_IDS, FIQH_RULING_IDS, RITUAL_DUA_IDS, RITUAL_NOTE_IDS, STANDALONE_DUA_ARABIC_IDS } from './reviewItemIds';

export interface ContentApproval {
  /** Manifest id, e.g. `dua-arabic:talbiyah`, `dua-meaning:talbiyah:en`, `fiqh:wudu-tawaf`, `ritual-note:tawaf-raml`. */
  itemId: string;
  /**
   * ISL fix r6 (owner decision 2026-12-08: "Approve religious content separately by item, language and reviewed
   * version"): the language this approval covers. `dua-arabic:*` takes `ar`; `dua-meaning:<id>:<locale>` takes its own
   * locale; every other item takes any supported language, one approval per language. Approving English never
   * publishes another language's translation.
   */
  locale: string;
  /**
   * SHA-256 (lower-case hex) of the exact text the reviewer read in that language (see `reviewedTextSha256` in
   * src/content/reviewText.ts). The text publishes only while its current hash equals this value; an edited text is
   * hidden again until it is reviewed and approved anew.
   */
  textSha256: string;
  /** Full name of the owner-appointed religious reviewer (left empty until the owner appoints one). */
  reviewer?: string;
  /** Date of the review, YYYY-MM-DD (left empty until a review happens). */
  reviewedOn?: string;
  note?: string;
  /** Separate owner-authorized basis; never represented as a human scholarly review. */
  basis?: 'source_verified_quotation';
  ownerDecision?: string;
  verifiedBy?: string;
  verifiedOn?: string;
  status?: 'source_verified';
  sourceRefs?: readonly string[];
  textRelation?: string;
}

/**
 * Empty: no reviewer has been appointed yet. An entry is written as
 * `{ itemId: '...', locale: '..', textSha256: '<64 hex>', reviewer: '...', reviewedOn: 'YYYY-MM-DD' }`
 * (literals, in this order; the independent release verifier reads them).
 */
export const CONTENT_APPROVALS: readonly ContentApproval[] = [];

/** Owner decision 2026-12-13: only these existing quotation IDs, Arabic and direct English/Urdu meanings. */
export const SOURCE_VERIFIED_DUA_IDS: readonly string[] = [
  'tawaf-yemeni', 'maqam-ibrahim-ayah', 'sai-safa', 'talbiyah', 'kaaba-accept', 'muzdalifah-dhikr',
  'jamarat-takbir', 'sacrifice', 'travel', 'hasbunallah', 'yunus', 'steadfast-heart', 'parents',
];
const SOURCE_BASIS = 'source_verified_quotation';
const SOURCE_OWNER_DECISION = '2026-12-13-source-verified-core-duas';
const SOURCE_FIELDS = ['itemId', 'locale', 'textSha256', 'basis', 'ownerDecision', 'verifiedBy', 'verifiedOn', 'status', 'sourceRefs', 'textRelation'].sort();

function freezePolicy(value: unknown): void {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) freezePolicy(child);
}
freezePolicy(SOURCE_VERIFIED_DUA_POLICY);

function sourceItemId(a: ContentApproval): string | null {
  const parts = a.itemId.split(':');
  if (parts.length === 2 && parts[0] === 'dua-arabic' && a.locale === 'ar') return parts[1] ?? null;
  if (parts.length === 3 && parts[0] === 'dua-meaning' && ['en', 'ur'].includes(a.locale) && parts[2] === a.locale) return parts[1] ?? null;
  return null;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

function sourcePolicyRecords(): readonly ContentApproval[] {
  try {
  const policy = SOURCE_VERIFIED_DUA_POLICY;
  if (policy.schema !== 'hajj-source-verified-core13-policy-v1' || policy.ownerDecision !== SOURCE_OWNER_DECISION ||
      policy.verifiedBy !== 'OpenAI ChatGPT research' || policy.verifiedOn !== '2026-12-13' || policy.humanScholarlyReview !== false ||
      policy.acceptances.length !== 39 || stable(Object.keys(policy.items).sort()) !== stable([...SOURCE_VERIFIED_DUA_IDS].sort())) return [];
  const records = policy.acceptances as readonly ContentApproval[];
  const seen = new Set<string>();
  for (const a of records) {
    if (!a || typeof a.itemId !== 'string') return [];
    const id = sourceItemId(a);
    const item = id ? (policy.items as Record<string, { sourceRefs: readonly { url: string }[]; textRelation: string }>)[id] : undefined;
    const key = `${a.itemId}|${a.locale}`;
    if (!id || !SOURCE_VERIFIED_DUA_IDS.includes(id) || !item || seen.has(key) || stable(Object.keys(a).sort()) !== stable(SOURCE_FIELDS) ||
        a.basis !== SOURCE_BASIS || a.ownerDecision !== SOURCE_OWNER_DECISION || a.verifiedBy !== policy.verifiedBy ||
        a.verifiedOn !== policy.verifiedOn || a.status !== 'source_verified' || !/^[0-9a-f]{64}$/.test(a.textSha256) ||
        !Array.isArray(item.sourceRefs) || item.sourceRefs.length < 1 ||
        item.sourceRefs.some((reference) => !reference || !/^https:\/\/(quran\.com|sunnah\.com)\//.test(reference.url)) ||
        stable(a.sourceRefs) !== stable(item.sourceRefs.map((reference) => reference.url)) || a.textRelation !== item.textRelation) return [];
    seen.add(key);
  }
  return records;
  } catch {
    return []; // Malformed policy data withholds the entire source-verified set without crashing the app.
  }
}

export const SOURCE_VERIFIED_ACCEPTANCES: readonly ContentApproval[] = Object.freeze(sourcePolicyRecords());
/** Human approvals remain a separate empty register; these source acceptances do not invent a reviewer. */
export const CONTENT_ACCEPTANCES: readonly ContentApproval[] = Object.freeze([...CONTENT_APPROVALS, ...SOURCE_VERIFIED_ACCEPTANCES]);

/** Every manifest id that an approval may name: the religious text items. */
export function religiousTextItemIds(): string[] {
  const ids: string[] = [];
  for (const id of FIQH_RULING_IDS) ids.push(`fiqh:${id}`);
  for (const id of COMMON_MISTAKE_IDS) ids.push(`mistake:${id}`);
  for (const id of RITUAL_DUA_IDS) {
    ids.push(`dua-arabic:${id}`);
    for (const locale of ALL_SUPPORTED_LANGUAGES) if (locale !== 'ar') ids.push(`dua-meaning:${id}:${locale}`);
  }
  for (const id of STANDALONE_DUA_ARABIC_IDS) ids.push(`dua-arabic:${id}`);
  for (const id of RITUAL_NOTE_IDS) ids.push(`ritual-note:${id}`);
  return ids;
}

let knownIdsCache: ReadonlySet<string> | null = null;
function knownIds(): ReadonlySet<string> {
  if (!knownIdsCache) knownIdsCache = new Set(religiousTextItemIds());
  return knownIdsCache;
}

/**
 * ISL fix r2 (reviewer observation): names that are not a person's name. Compared on the whole name (letters and
 * digits only, lower case), and some words are refused anywhere in the name (an AI agent or a placeholder).
 */
const PLACEHOLDER_NAMES: ReadonlySet<string> = new Set([
  'tbd', 'tba', 'tbc', 'todo', 'fixme', 'ai', 'bot', 'claude', 'chatgpt', 'gpt', 'codex', 'copilot', 'gemini', 'llm',
  'test', 'tester', 'testing', 'na', 'none', 'nobody', 'unknown', 'anonymous', 'anon', 'reviewer', 'scholar', 'shaykh',
  'sheikh', 'owner', 'admin', 'developer', 'dev', 'user', 'name', 'fullname', 'example', 'sample', 'placeholder',
  'xx', 'xxx', 'xxxx', 'abc', 'foo', 'bar', 'qwerty', 'asdf', 'self', 'me',
]);
const PLACEHOLDER_WORDS = /\b(claude|chatgpt|gpt-?\d*|codex|copilot|gemini|llm|tbd|tba|todo|placeholder|fixme|lorem|ipsum)\b/i;
/**
 * ISL fix r3 (review r3 limitation): generic AI / assistant names ("AI Reviewer", "Assistant", "OpenAI"). A person's
 * name that only contains the syllable "Ai" (e.g. "Ai Ling Tan") stays valid; "AI" followed by a role word does not.
 */
const AI_ASSISTANT_WORDS =
  /\b(assistant|openai|anthropic|chatbot|bot|llama|mistral|grok|bard|deepseek|perplexity|artificial intelligence|language model)\b|\bai[\s._-]*(reviewer|review|assistant|agent|model|bot|system|scholar|mufti|shaykh|sheikh|checker|generated)\b/i;

function reviewerProblem(name: unknown): string | null {
  if (typeof name !== 'string' || name.trim().length < 2) return 'reviewer name missing';
  const compact = name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (compact.length < 2) return 'reviewer name missing';
  if (PLACEHOLDER_NAMES.has(compact) || PLACEHOLDER_WORDS.test(name) || AI_ASSISTANT_WORDS.test(name)) return `reviewer "${name}" is a placeholder, not a person's name`;
  if (!/\p{L}/u.test(name)) return 'reviewer name has no letters';
  return null;
}

/** Today as YYYY-MM-DD (UTC); a review cannot be dated after the day the register is checked or built. */
function todayIso(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** The languages an approval for this item may name (empty for an unknown id). */
export function localesForItem(itemId: string): readonly string[] {
  if (!knownIds().has(itemId)) return [];
  const parts = itemId.split(':');
  if (parts[0] === 'dua-arabic') return ['ar'];
  if (parts[0] === 'dua-meaning') return [parts[2] ?? ''];
  return ALL_SUPPORTED_LANGUAGES;
}

const approvalKey = (a: ContentApproval) => `${a.itemId}|${a.locale}`;

function approvalError(a: ContentApproval, seen: Set<string>): string | null {
  if (!a || typeof a.itemId !== 'string' || !knownIds().has(a.itemId)) return `unknown item id: ${String(a?.itemId)}`;
  if (typeof a.locale !== 'string' || !localesForItem(a.itemId).includes(a.locale)) {
    return `${a.itemId}: locale ${JSON.stringify(a.locale)} is not a language this item can be approved in`;
  }
  if (typeof a.textSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(a.textSha256)) {
    return `${a.itemId} (${a.locale}): textSha256 must be the SHA-256 of the reviewed text (64 lower-case hex)`;
  }
  if (a.basis !== undefined) {
    if (a.basis !== SOURCE_BASIS) return `${a.itemId}: unknown acceptance basis`;
    const expected = SOURCE_VERIFIED_ACCEPTANCES.find((entry) => entry.itemId === a.itemId && entry.locale === a.locale);
    if (!expected || stable(a) !== stable(expected)) return `${a.itemId} (${a.locale}): source acceptance differs from the closed item/locale/hash/reference policy`;
    if (!a.verifiedOn || a.verifiedOn > todayIso()) return `${a.itemId}: source verification date is in the future`;
    if (seen.has(approvalKey(a))) return `${a.itemId} (${a.locale}): approved twice`;
    return null;
  }
  if (['ownerDecision', 'verifiedBy', 'verifiedOn', 'status', 'sourceRefs', 'textRelation'].some((key) => key in a)) {
    return `${a.itemId}: source metadata requires the explicit source_verified_quotation basis`;
  }
  const reviewer = reviewerProblem(a.reviewer);
  if (reviewer) return `${a.itemId} (${a.locale}): ${reviewer}`;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(a.reviewedOn));
  const d = m ? new Date(`${a.reviewedOn}T00:00:00Z`) : null;
  if (!m || !d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== a.reviewedOn) {
    return `${a.itemId} (${a.locale}): reviewedOn must be a real date, YYYY-MM-DD`;
  }
  if (a.reviewedOn! > todayIso()) return `${a.itemId} (${a.locale}): reviewedOn ${a.reviewedOn} is in the future`;
  if (seen.has(approvalKey(a))) return `${a.itemId} (${a.locale}): approved twice`;
  return null;
}

/** Problems in an approvals list; empty when every entry is valid. */
export function validateApprovals(list: readonly ContentApproval[]): string[] {
  const seen = new Set<string>();
  const errors: string[] = [];
  for (const a of list) {
    const e = approvalError(a, seen);
    if (e) errors.push(e);
    else seen.add(approvalKey(a));
  }
  return errors;
}

/**
 * The valid approvals by item id (one per approved language). Invalid entries are ignored (fail closed). Whether the
 * approved text is still the current text (`textSha256`) is checked where the text is read (src/content/reviewText.ts).
 */
export function validApprovalsByItem(list: readonly ContentApproval[] = CONTENT_ACCEPTANCES): ReadonlyMap<string, readonly ContentApproval[]> {
  const seen = new Set<string>();
  const out = new Map<string, ContentApproval[]>();
  for (const a of list) {
    if (approvalError(a, seen)) continue;
    seen.add(approvalKey(a));
    const arr = out.get(a.itemId) ?? [];
    arr.push(a);
    out.set(a.itemId, arr);
  }
  return out;
}

/** Ids (without the prefix) with at least one valid approval under a manifest prefix, e.g. `fiqh:` or `mistake:`. */
export function approvedIdsWithPrefix(prefix: string, list: readonly ContentApproval[] = CONTENT_APPROVALS): ReadonlySet<string> {
  const out = new Set<string>();
  for (const id of validApprovalsByItem(list).keys()) if (id.startsWith(prefix)) out.add(id.slice(prefix.length));
  return out;
}
