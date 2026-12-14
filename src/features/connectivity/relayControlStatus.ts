/**
 * B3.4 policy fixes, RC (owner defect report RELAY_CONTROLS_DEFECT_REPORT_2026-12-03, INTERNET_BRIDGE_ENABLEMENT): the
 * saved preference of each volunteer control (its On/Off switch) is separate from its operational status, shown next
 * to it as exactly one of: Active, Disabled, Awaiting Consent, No Internet, Battery Paused, Data Limit Reached,
 * Stop All, Temporarily Unavailable.
 *
 * Precedence when several apply (the first that applies is shown):
 *   1. Disabled                 the switch is off (the user's saved preference)
 *   2. Awaiting Consent         switched on, but no valid agreement to the current disclosure
 *   3. Stop All                 the user stopped all volunteer relaying (until Resume)
 *   4. Temporarily Unavailable  the build or the phone cannot run it now: the internet bridge's release security hold
 *                               (INTERNET_BRIDGE_SECURITY_HOLD, Internet gateway only), internet for the user's own
 *                               messages switched off (Internet gateway only), or the usage ledger unavailable
 *   5. Battery Paused           below the 40 % volunteer floor (also while charging), battery unknown, or Power Saver
 *   6. No Internet              Internet gateway only (the radio controls use no internet)
 *   7. Data Limit Reached       Internet gateway only: today's metered (or capped unmetered) allowance is used up
 *   8. Active                   forwarding is allowed now
 * Rationale: the user's own decisions first (switch, consent, Stop All), then what no user action on the phone can
 * change (hold), then conditions that clear by themselves (battery, network, the daily allowance).
 *
 * Emergency relay over the internet may use the separate 5 MB emergency reserve after the 100 MB, and over the radio it
 * never uses data, so No Internet and Data Limit Reached never apply to it (nor to the two offline controls).
 */
import type { RelayControl } from '@/mesh/relayControls';
import { relayControlOn } from '@/mesh/relayControls';
import { appVolunteerPause, volunteerConsentValid, volunteerState } from '@/mesh/relayAccounting/volunteerLedger';
import { useAppStore } from '@/store/useAppStore';
import type { B34pStrings } from '@/i18n/b34pStrings';

export type RelayControlStatus =
  | 'active'
  | 'disabled'
  | 'awaiting_consent'
  | 'no_internet'
  | 'battery_paused'
  | 'data_limit'
  | 'stop_all'
  | 'temporarily_unavailable';

/** The precedence order above (index 0 wins). */
export const RELAY_STATUS_PRECEDENCE: readonly RelayControlStatus[] = [
  'disabled',
  'awaiting_consent',
  'stop_all',
  'temporarily_unavailable',
  'battery_paused',
  'no_internet',
  'data_limit',
  'active',
];

/** Why a Temporarily Unavailable or Battery Paused status applies (the detail line under it). */
export type RelayStatusDetail = 'security_hold' | 'own_internet_off' | 'ledger_unavailable' | 'battery_floor' | 'power_saver' | null;

export interface RelayStatusInput {
  switchOn: boolean;
  consentValid: boolean;
  stopped: boolean;
  ledgerUnavailable: boolean;
  batteryPaused: boolean;
  powerSaver: boolean;
  online: boolean;
  dataLimitReached: boolean;
  /** The internet bridge cannot run in this build (INTERNET_BRIDGE_SECURITY_HOLD). */
  securityHold: boolean;
  /** The user's 'Internet for my own messages' switch (the bridge itself) is on. */
  personalInternetOn: boolean;
}

export function relayControlStatus(c: RelayControl, i: RelayStatusInput): { status: RelayControlStatus; detail: RelayStatusDetail } {
  const internet = c === 'internetGateway';
  if (!i.switchOn) return { status: 'disabled', detail: null };
  if (!i.consentValid) return { status: 'awaiting_consent', detail: null };
  if (i.stopped) return { status: 'stop_all', detail: null };
  if (internet && i.securityHold) return { status: 'temporarily_unavailable', detail: 'security_hold' };
  if (i.ledgerUnavailable) return { status: 'temporarily_unavailable', detail: 'ledger_unavailable' };
  if (internet && !i.personalInternetOn) return { status: 'temporarily_unavailable', detail: 'own_internet_off' };
  if (i.batteryPaused) return { status: 'battery_paused', detail: 'battery_floor' };
  if (i.powerSaver) return { status: 'battery_paused', detail: 'power_saver' };
  if (internet && !i.online) return { status: 'no_internet', detail: null };
  if (internet && i.dataLimitReached) return { status: 'data_limit', detail: null };
  return { status: 'active', detail: null };
}

/** About the smallest volunteer frame: less left than this carries nothing (as the volunteer card). */
const SMALLEST_FRAME_BYTES = 2_000;
const METERED = new Set(['cellular', 'metered_wifi', 'unknown']);
const LEDGER_DOWN = new Set(['storage_corrupt', 'storage_write_failed']);

/**
 * The live input for one control, from the store, the ledger and the app-layer pause. `online`, `securityHold` and
 * `personalInternetOn` come from the caller (network state and the build's bridge permission).
 */
export function liveRelayStatusInput(c: RelayControl, env: { online: boolean; securityHold: boolean; personalInternetOn?: boolean }): RelayStatusInput {
  const st = volunteerState();
  const app = useAppStore.getState();
  const pause = appVolunteerPause();
  const reason = st?.pausedReason ?? null;
  const metered = METERED.has(st?.environment?.netClass ?? 'unknown');
  const meteredOut = st ? st.meteredRemainingBytes < SMALLEST_FRAME_BYTES : false;
  const unmeteredOut = st ? st.unmeteredLimitBytes !== null && st.unmeteredUsedBytes >= st.unmeteredLimitBytes : false;
  return {
    switchOn: relayControlOn(c),
    consentValid: volunteerConsentValid() && app.connectivityConsentAt !== null,
    stopped: st?.stopped === true,
    ledgerUnavailable: st === null || (reason !== null && LEDGER_DOWN.has(reason)),
    batteryPaused: pause === 'battery_low' || reason === 'battery_low' || reason === 'battery_unknown',
    powerSaver: pause === 'power_saver',
    online: env.online,
    dataLimitReached: metered ? meteredOut : unmeteredOut,
    securityHold: env.securityHold,
    personalInternetOn: env.personalInternetOn ?? app.internetBridgeEnabled === true,
  };
}

export function liveRelayControlStatus(c: RelayControl, env: { online: boolean; securityHold: boolean; personalInternetOn?: boolean }): { status: RelayControlStatus; detail: RelayStatusDetail } {
  return relayControlStatus(c, liveRelayStatusInput(c, env));
}

/**
 * RC: the status of the user's OWN internet communication ('Internet for my own messages'): independent of every
 * volunteer control and of consent, Stop All and the 40 % floor. Only the switch, the build's security hold and the
 * network apply (below 15 % battery the LB rule pauses ordinary own uploads; SOS still goes).
 */
export function personalInternetStatus(i: { switchOn: boolean; securityHold: boolean; online: boolean }): RelayControlStatus {
  if (!i.switchOn) return 'disabled';
  if (i.securityHold) return 'temporarily_unavailable';
  if (!i.online) return 'no_internet';
  return 'active';
}

/** RC: whether this phone has internet now, from the bridge's own status, else the network class the ledger sees. */
export function relayUiOnline(bridgeStatus: string | null | undefined, netClass: string): boolean {
  if (bridgeStatus === 'no_internet') return false;
  if (bridgeStatus === 'online' || bridgeStatus === 'connecting' || bridgeStatus === 'paused_battery' || bridgeStatus === 'paused_data') return true;
  return netClass !== 'unknown';
}

/** The detail line under a status (null = none). */
export function relayStatusDetailText(s: B34pStrings, detail: RelayStatusDetail): string | null {
  switch (detail) {
    case 'security_hold':
      return s.holdExplain;
    case 'own_internet_off':
      return s.ownInternetOff;
    case 'ledger_unavailable':
      return s.ledgerUnavailable;
    case 'battery_floor':
      return s.batteryFloor;
    case 'power_saver':
      return s.powerSaver;
    default:
      return null;
  }
}

