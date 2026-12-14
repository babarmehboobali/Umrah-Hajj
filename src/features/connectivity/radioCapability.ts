/**
 * B3.4 part 2, UI4 (owner phone finding U4): radio status separates what the phone reports it can do from verified
 * communication. 'Supported' and 'switched on' never read as working; only a real exchange with another phone (a valid
 * own-group frame received over that radio recently) shows as phones heard.
 */
import type { TranslationStrings } from '@/i18n/translations';

/** A phone counts as heard over a radio for this long after its last valid frame there. */
export const RADIO_HEARD_WINDOW_MS = 120_000;

export type RadioCapState = 'unknown' | 'unsupported' | 'supported' | 'on_unverified' | 'heard';

export function radioCapState(p: { supported: boolean | undefined; switchedOn: boolean | undefined; heardPhones?: number }): RadioCapState {
  if ((p.heardPhones ?? 0) > 0) return 'heard';
  if (p.supported === undefined && p.switchedOn === undefined) return 'unknown';
  if (p.switchedOn === true) return 'on_unverified';
  return p.supported === true ? 'supported' : 'unsupported';
}

export function radioCapText(state: RadioCapState, heardPhones: number, s: Pick<TranslationStrings, 'rangeCapYes' | 'rangeCapNo' | 'rangeCapActive' | 'rangeCapHeard'>): string {
  switch (state) {
    case 'heard':
      return s.rangeCapHeard.replace('{count}', String(heardPhones));
    case 'on_unverified':
      return s.rangeCapActive;
    case 'supported':
      return s.rangeCapYes;
    case 'unsupported':
      return s.rangeCapNo;
    case 'unknown':
    default:
      return '—';
  }
}
