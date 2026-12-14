/**
 * Manual Tawaf and Sa'i counter rules (directive §6C; content/HAJJ-UMRAH-GUIDE-SOURCES.md §5, AWAITING RELIGIOUS
 * REVIEW for any ruling). Pure and unit-tested.
 *
 * - Manual taps are the only source of truth. A sensor estimate is advisory and changes nothing unless the user taps
 *   "Use estimate" (one round per tap).
 * - Sa'i: length 1 is Safa → Marwa, length 2 Marwa → Safa, …, the 7th length ends at Marwa (majority view; the
 *   reviewer confirms the position shown).
 * - A second tap within 1.5 s is ignored as a duplicate (long-press / double-tap guard).
 * - After a restart with a count in progress the app asks the user to confirm it instead of resetting silently.
 */
import { ROUNDS } from '@/engines/ritualCounter';
import { fill, pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { getContentChannel, type ContentChannel } from '@/content/contentChannel';
import { CONTENT_APPROVALS, type ContentApproval } from '@/content/contentApprovals';
import { payloadString, shownPayload } from '@/content/reviewText';

export type CounterRitual = 'tawaf' | 'sai';
export const DUPLICATE_TAP_MS = 1500;

export interface CounterState {
  count: number;
  lastTapAtMs: number | null;
}

export type CounterAction =
  | { type: 'increment'; nowMs: number }
  | { type: 'undo' }
  | { type: 'reset'; confirmed: boolean };

export type CounterResult = 'ok' | 'ignored_duplicate' | 'at_max' | 'needs_confirmation';

export function isDuplicateTap(lastTapAtMs: number | null, nowMs: number): boolean {
  return lastTapAtMs != null && nowMs - lastTapAtMs >= 0 && nowMs - lastTapAtMs < DUPLICATE_TAP_MS;
}

export function counterReduce(s: CounterState, a: CounterAction): { state: CounterState; result: CounterResult } {
  switch (a.type) {
    case 'increment':
      if (isDuplicateTap(s.lastTapAtMs, a.nowMs)) return { state: s, result: 'ignored_duplicate' };
      if (s.count >= ROUNDS) return { state: s, result: 'at_max' };
      return { state: { count: s.count + 1, lastTapAtMs: a.nowMs }, result: 'ok' };
    case 'undo':
      return { state: { ...s, count: Math.max(0, s.count - 1) }, result: 'ok' };
    case 'reset':
      if (!a.confirmed) return { state: s, result: 'needs_confirmation' };
      return { state: { count: 0, lastTapAtMs: null }, result: 'ok' };
    default:
      return { state: s, result: 'ok' };
  }
}

/** Direction of Sa'i length `n` (1..7). */
export function saiLeg(n: number): 'safa_to_marwa' | 'marwa_to_safa' {
  return n % 2 === 1 ? 'safa_to_marwa' : 'marwa_to_safa';
}

/** Where the pilgrim stands after `completed` lengths (0 = at Safa, before starting). */
export function saiEndpointAfter(completed: number): 'safa' | 'marwa' {
  return completed % 2 === 1 ? 'marwa' : 'safa';
}

/**
 * Label for the NEXT length to walk, given the completed count. ISL fix r2 (R2-1): the Sa'i leg wording is a ritual
 * note (`ritual-note:sai-legs`, an internal review fixture), so this is null when the build may not show it.
 */
export function saiLegLabel(
  completed: number,
  language: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string | null {
  const p = shownPayload('ritual-note:sai-legs', channel, approvals);
  if (completed >= ROUNDS) return payloadString(p, 'saiComplete', language);
  const n = completed + 1;
  const template = payloadString(p, saiLeg(n) === 'safa_to_marwa' ? 'saiLegSafaToMarwa' : 'saiLegMarwaToSafa', language);
  return template ? fill(template, { n }) : null;
}

export function needsResumeConfirmation(count: number): boolean {
  return count > 0 && count < ROUNDS;
}

export function counterA11yLabel(ritual: CounterRitual, done: number, language: string): string {
  const s = pilgrimToolsStrings(language);
  return fill(ritual === 'sai' ? s.counterA11ySai : s.counterA11yTawaf, { done });
}

/** The on-screen limitations (HAJJ-UMRAH-GUIDE-SOURCES.md §5 "Limitations a manual counter must state on screen"). */
/**
 * Fix r1, owner policy (a): the two notes that tell the pilgrim when a circuit or length ends and what to do when
 * unsure are ritual instruction notes, shown in a release build only once approved. The technical notes (the counter
 * only records taps; the sensor is advisory) are always shown.
 */
export function counterLimitations(
  ritual: CounterRitual,
  language: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string[] {
  const s = pilgrimToolsStrings(language);
  // ISL fix r2 (R2-1): the two ritual notes are internal review fixtures; release has them only once approved.
  const note = (id: string, key: string) => payloadString(shownPayload(`ritual-note:${id}`, channel, approvals), key, language);
  const lines: string[] = [s.counterLimitManual];
  const tapWhen = ritual === 'sai' ? note('counter-tap-when-sai', 'counterLimitTapWhenSai') : note('counter-tap-when-tawaf', 'counterLimitTapWhenTawaf');
  if (tapWhen) lines.push(tapWhen);
  const unsure = note('counter-unsure', 'counterLimitUnsure');
  if (unsure) lines.push(unsure);
  lines.push(s.counterLimitSensor);
  return lines;
}

/** "Last tap at 14:05" in the device's locale time format. */
export function lastTapLabel(lastTapAtMs: number | null, language: string): string | null {
  if (lastTapAtMs == null) return null;
  let time: string;
  try {
    time = new Date(lastTapAtMs).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
  } catch {
    time = new Date(lastTapAtMs).toISOString().slice(11, 16);
  }
  return fill(pilgrimToolsStrings(language).counterLastTap, { time });
}
