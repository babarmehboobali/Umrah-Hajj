/**
 * B3.3 item 12 (device F3, Hajj): on the Linked networks screen, the master switch and the BitChat / Nostr switches
 * turned ON with no consent screen while connectivity consent was withdrawn (or never given). Switching one ON now
 * opens the consent screen instead, proposing that network ON; switching OFF always applies at once.
 */
import type { LinkedNetwork } from '@/interop/flags';
import type { ConsentToggleKey } from '@/i18n/connectivityStrings';

export type LinkedSwitchTarget = 'master' | LinkedNetwork;
export type LinkedSwitchAction = { kind: 'apply' } | { kind: 'consent'; request: ConsentToggleKey | undefined };

export function linkedSwitchAction(
  target: LinkedSwitchTarget,
  turnOn: boolean,
  consentAt: number | null,
  flags: { bitchat: boolean; nostr: boolean },
): LinkedSwitchAction {
  if (!turnOn || consentAt !== null) return { kind: 'apply' };
  if (target === 'bitchat' || target === 'nostr') return { kind: 'consent', request: target };
  if (target === 'master') return { kind: 'consent', request: flags.nostr && !flags.bitchat ? 'nostr' : 'bitchat' };
  // Worker-bridged networks have no consent row of their own; the screen still asks for consent first.
  return { kind: 'consent', request: undefined };
}
