/**
 * ISL fix r6 (review r6 observations, owner decision 2026-12-08 task 4): tool titles, subtitles and footers that
 * describe religious content must not promise content that a release build hides. Each function returns the full
 * locale string when the content it names may be shown, otherwise a neutral form: an exact prefix of that string, plain
 * UI words that already exist in every locale ("Prayer times, Qibla", entitlementFreeFeatEssentialsNeutral), or nothing.
 * No new religious text and no new translation.
 */
import { t, ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { getContentChannel, isReleaseChannel, type ContentChannel } from '@/content/contentChannel';
import { CONTENT_APPROVALS, type ContentApproval } from '@/content/contentApprovals';
import { reviewedFiqhViews } from '@/content/reviewedFiqh';
import { getCommonMistakes } from '@/data/commonMistakes';
import { gatedNoteText } from '@/features/worship/gatedReligiousText';
import type { SupportedLanguage } from '@/types';

type Ctx = [language: string, channel?: ContentChannel, approvals?: readonly ContentApproval[]];

const strings = (language: string) => t(language) as unknown as Record<string, string>;

/**
 * Are the madhhab rulings (fiqh notes) shown in this build? ISL fix r8 (R7-5): with a language, whether that language's
 * reviewed projection shows any ruling (own approved text or labelled approved English); without one, whether any
 * language does.
 */
export function fiqhNotesShown(
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
  language?: string,
): boolean {
  if (!isReleaseChannel(channel)) return true;
  const langs = language ? [language] : ALL_SUPPORTED_LANGUAGES;
  return langs.some((l) => reviewedFiqhViews(l, channel, approvals).length > 0);
}

/** Are the Hajj guide rulings (madhhab rulings or Common Mistakes notes) shown in this build, in this language? */
export function hajjGuidanceShown(...[language, channel = getContentChannel(), approvals = CONTENT_APPROVALS]: Ctx): boolean {
  return fiqhNotesShown(channel, approvals, language) || getCommonMistakes(language as SupportedLanguage, channel, approvals).length > 0;
}

/** Toolkit card "Fiqh notes, Qibla & prayer times": release with no approved ruling shows "Prayer times, Qibla". */
export function fiqhToolTitle(...[language, channel = getContentChannel(), approvals = CONTENT_APPROVALS]: Ctx): string {
  const s = strings(language);
  return fiqhNotesShown(channel, approvals, language) ? s.toolFiqhTitle! : s.entitlementFreeFeatEssentialsNeutral!;
}

/** Its subtitle ("Offline notes for the four madhhabs, ..."): nothing when no ruling is shown (the title says it all). */
export function fiqhToolSubtitle(...[language, channel = getContentChannel(), approvals = CONTENT_APPROVALS]: Ctx): string {
  return fiqhNotesShown(channel, approvals, language) ? strings(language).toolFiqhSub! : '';
}

/** Guide tab subtitle "Answers by madhhab · works offline": shown only with the rulings. */
export function fiqhGuideSubtitle(...[language, channel = getContentChannel(), approvals = CONTENT_APPROVALS]: Ctx): string {
  return fiqhNotesShown(channel, approvals, language) ? strings(language).guide_fiqh_subtitle! : '';
}

/** Hajj companion card subtitle: without the Hajj al-Badal notes it is cut before them (toolHajjSubNeutral). */
export function hajjToolSubtitle(...[language, channel = getContentChannel(), approvals = CONTENT_APPROVALS]: Ctx): string {
  const s = strings(language);
  const badal = gatedNoteText('hajj-badal', 'hajjBadalPoint1', language, channel, approvals);
  return badal ? s.toolHajjSub! : s.toolHajjSubNeutral!;
}

/** Hajj guides card subtitle ("..., plus what to do if you made a mistake"): nothing while the guidance is hidden. */
export function hajjGuidesToolSubtitle(...[language, channel = getContentChannel(), approvals = CONTENT_APPROVALS]: Ctx): string {
  return hajjGuidanceShown(language, channel, approvals) ? strings(language).toolHajjGuidesSub! : '';
}

/** The "general four-madhhab guidance only, not a fatwa" footer: only where such guidance is on the screen. */
export function scholarFooter(shownGuidance: boolean, language: string): string | null {
  return shownGuidance ? strings(language).hajjScholarFooter! : null;
}

/**
 * ISL fix r8 (review r7 C-R7-D3 / R7-7): neutral English subtitle of the Toolkit journal card. It names only what the
 * journal ships (notes, photo attachments, the personal keepsake card, which says it is not an official certificate);
 * no du'a, recitation, recording or certificate. New non-religious UI copy, English only: no reviewed translation exists
 * yet, so other languages show no subtitle (the card title stays). The old `toolJournalSub` values moved unchanged to
 * src/content/internalReview/retiredUiCopy.ts. Native-speaker translations are pending.
 */
export const JOURNAL_TOOL_SUBTITLE_EN = 'Notes, photos and a personal keepsake card';

/** The journal card subtitle: the neutral English text for English, '' (hidden) for every other language. */
export function journalToolSubtitle(language: string): string {
  return language === 'en' ? JOURNAL_TOOL_SUBTITLE_EN : '';
}
