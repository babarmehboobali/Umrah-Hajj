/**
 * ISL-OD-6 (2026-12-08): per-phase practice notes on the Tawaf/Sa'i screen. Raml belongs to Tawaf (brisk short steps
 * in the first three circuits); the Sa'i note about the green markers no longer calls that walk "Raml".
 * Orientation text from content/HAJJ-UMRAH-GUIDE-SOURCES.md §5, shown with the AWAITING RELIGIOUS REVIEW label.
 */
import type { RitualPhase } from '@/types';
import { DEFAULT_REVIEW_STATUS, type ReviewStatus } from '@/content/contentPolicy';
import { getContentChannel, type ContentChannel } from '@/content/contentChannel';
import { CONTENT_APPROVALS, type ContentApproval } from '@/content/contentApprovals';
import { payloadString, shownPayload } from '@/content/reviewText';

export interface RitualNote {
  id: 'tawaf-raml' | 'sai-green-lights';
  text: string;
  reviewStatus: ReviewStatus;
}

/** Fix r1, owner policy (a): only notes approved for release (manifest `ritual-note:<id>`) appear in a release build. */
export function ritualPhaseNotes(
  phase: RitualPhase | string,
  language: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): RitualNote[] {
  // ISL fix r2 (R2-1): the note text is an internal review fixture; a release build has it only once approved.
  const note = (id: RitualNote['id'], key: string): RitualNote[] => {
    const text = payloadString(shownPayload(`ritual-note:${id}`, channel, approvals), key, language);
    return text ? [{ id, text, reviewStatus: DEFAULT_REVIEW_STATUS }] : [];
  };
  return phase === 'tawaf' ? note('tawaf-raml', 'tawafRamlNote') : phase === 'sai' ? note('sai-green-lights', 'saiGreenLightNote') : [];
}
