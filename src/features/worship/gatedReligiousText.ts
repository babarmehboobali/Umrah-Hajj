/**
 * ISL fix r1, owner policy (a): religious text as the screens may show it. In a release build only items whose
 * manifest entry has a valid acceptance appear. Human approvals remain empty; owner instruction 2026-12-13 separately
 * admits the exact closed source-verified quotation set. All other unaccepted content keeps its hidden state. The internal
 * review build shows everything with its review label.
 */
import type { SupportedLanguage } from '@/types';
import { getContentChannel, isReleaseChannel, type ContentChannel } from '@/content/contentChannel';
import { CONTENT_APPROVALS, CONTENT_ACCEPTANCES, type ContentApproval } from '@/content/contentApprovals';
import { isItemShown } from '@/content/releaseGate';
import { englishFallback, payloadString, shownPayload } from '@/content/reviewText';
import { HAJJ_ROADMAP_TASK_KEYS, R4_NEUTRAL_KEYS, R5_NEUTRAL_KEYS, R6_NEUTRAL_KEYS, UMRAH_STEP_PHASES } from '@/content/reviewItemIds';
import { t } from '@/i18n/translations';
import { getDuaSource, getDuaTitle, getLocalizedRitualDuas, RITUAL_DUA_META, type RitualDua } from '@/data/ritualDuas';
import { saiLegLabel } from './ritualCounterModel';

/**
 * Du'as for this build. A du'a appears only when its Arabic (with transliteration) has an exact valid acceptance. Its meaning
 * appears only when the meaning in this language is approved (Arabic–translation matching, owner item 4); otherwise
 * the approved English meaning is shown marked "[English]" (ISL fix r6), otherwise no meaning is shown. ISL fix r2 (R2-1): in a release build the text
 * comes only from approved content (src/content/reviewText.ts); the internal review fixtures are not in the bundle.
 */
export function gatedRitualDuas(
  lang: SupportedLanguage | string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_ACCEPTANCES,
): RitualDua[] {
  const language = lang as SupportedLanguage;
  if (!isReleaseChannel(channel)) return getLocalizedRitualDuas(language, channel);
  const shown = (id: string) => shownPayload(id, channel, approvals);
  const out: RitualDua[] = [];
  for (const meta of RITUAL_DUA_META) {
    const arabic = shown(`dua-arabic:${meta.id}`);
    if (!arabic?.arabic) continue;
    const own = language !== 'en' && language !== 'ar' ? shown(`dua-meaning:${meta.id}:${language}`)?.meaning : undefined;
    const english = shown(`dua-meaning:${meta.id}:en`)?.meaning;
    out.push({
      ...meta,
      title: getDuaTitle(meta, language),
      source: getDuaSource(meta, language),
      arabic: arabic.arabic,
      transliteration: arabic.transliteration ?? '',
      // ISL fix r6: another language's approved meaning is never used; approved English is marked "[English]".
      translationEn: own ?? (english ? (language === 'en' ? english : englishFallback(english)) : ''),
      translationUr: shown(`dua-meaning:${meta.id}:ur`)?.meaning ?? '',
    });
  }
  return out;
}

export function umrahStepTipShown(
  phase: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): boolean {
  // ISL fix r6: shown only when some language's text matches its approval (item, language, SHA-256).
  return isItemShown(`ritual-note:umrah-step-tip:${phase}`, channel, approvals) && shownPayload(`ritual-note:umrah-step-tip:${phase}`, channel, approvals) !== null;
}

/** ISL fix r2 (R2-1): the Umrah step tip text this build may show (an internal review fixture), or null. */
export function umrahStepTip(
  phase: string,
  language: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string | null {
  const i = UMRAH_STEP_PHASES.indexOf(phase);
  if (i < 0) return null;
  return payloadString(shownPayload(`ritual-note:umrah-step-tip:${phase}`, channel, approvals), `umrahStep${i + 1}Tip`, language);
}

/** Sa'i leg wording (Safa → Marwa, "ends at Marwa"), or null when it may not be shown (neutral numeric counter). */
export function saiLegText(
  completed: number,
  language: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string | null {
  const p = shownPayload('ritual-note:sai-legs', channel, approvals);
  const label = saiLegLabel(completed, language, channel, approvals);
  const start = payloadString(p, 'saiStartsAtSafa', language);
  if (!p || !label || !start) return null;
  return completed === 0 ? `${start}\n${label}` : label;
}

/** ISL fix r2 (R2-2): one string of a gated ritual note (`ritual-note:<noteId>`), or null when it may not be shown. */
export function gatedNoteText(
  noteId: string,
  key: string,
  language: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string | null {
  return payloadString(shownPayload(`ritual-note:${noteId}`, channel, approvals), key, language);
}

/**
 * ISL fix r4 (content D2, D3, tawafModeTawaf): a title or label whose full text is a gated ritual note. Returns the
 * full text when the note (`ritual-note:<noteId>`) may be shown, otherwise the release locale value `<key>Neutral`
 * (the same text cut before its parenthetical or direction hint), otherwise ''.
 */
export function gatedLabel(
  noteId: string,
  key: string,
  language: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string {
  const full = gatedNoteText(noteId, key, language, channel, approvals);
  if (full) return full;
  const neutralKey = R4_NEUTRAL_KEYS[key] ?? R5_NEUTRAL_KEYS[key] ?? R6_NEUTRAL_KEYS[key];
  const neutral = neutralKey ? (t(language) as unknown as Record<string, string | undefined>)[neutralKey] : undefined;
  return neutral ?? '';
}

/**
 * ISL fix r2 (R2-2): the Hajj companion task sentences of one day (`ritual-note:hajj-roadmap:<day>`), or [] when they
 * may not be shown. The screen then shows only the neutral day title, place and the awaiting-review notice.
 */
export function gatedHajjRoadmapTasks(
  day: number,
  language: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string[] {
  const p = shownPayload(`ritual-note:hajj-roadmap:${day}`, channel, approvals);
  const keys = HAJJ_ROADMAP_TASK_KEYS[day] ?? [];
  const tasks = keys.map((k) => payloadString(p, k, language));
  return tasks.every((x): x is string => Boolean(x)) ? tasks : [];
}

/** ISL fix r2 (R2-3): a standalone du'a Arabic line (e.g. the keepsake card), or null when it may not be shown. */
export function gatedDuaArabic(
  id: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string | null {
  return shownPayload(`dua-arabic:${id}`, channel, approvals)?.arabic ?? null;
}
