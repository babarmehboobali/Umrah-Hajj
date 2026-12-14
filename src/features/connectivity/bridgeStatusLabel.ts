/**
 * Radio diagnostics: the internet bridge status line. B3.4 part 2, UI3 (owner phone finding U2): where the release
 * security hold (INTERNET_BRIDGE_SECURITY_HOLD) keeps the bridge from running, the line says why in plain words instead
 * of 'not set up in this build'. The hold itself is unchanged.
 */
import type { TranslationStrings } from '@/i18n/translations';

type BridgeStatusStrings = Pick<
  TranslationStrings,
  | 'bridgeStatusSecurityHold'
  | 'bridgeStatusNotConfigured'
  | 'bridgeStatusNoInternet'
  | 'bridgeStatusPausedBattery'
  | 'bridgeStatusPausedData'
  | 'bridgeStatusConnecting'
  | 'bridgeStatusOnline'
  | 'bridgeStatusNeedsUpgrade'
  | 'bridgeStatusOff'
>;

export function bridgeStatusLabel(status: string | null, permitted: boolean, s: BridgeStatusStrings): string {
  if (!permitted) return s.bridgeStatusSecurityHold;
  switch (status ?? 'off') {
    case 'not_configured':
      return s.bridgeStatusNotConfigured;
    case 'no_internet':
      return s.bridgeStatusNoInternet;
    case 'paused_battery':
      return s.bridgeStatusPausedBattery;
    case 'paused_data':
      return s.bridgeStatusPausedData;
    case 'connecting':
      return s.bridgeStatusConnecting;
    case 'online':
      return s.bridgeStatusOnline;
    case 'needs_upgrade':
      return s.bridgeStatusNeedsUpgrade;
    case 'off':
    default:
      return s.bridgeStatusOff;
  }
}
