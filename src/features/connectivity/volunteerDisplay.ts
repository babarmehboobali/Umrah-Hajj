/**
 * B3.2 Settings display of the volunteer ledger (pure; the card renders these lines). Decimal units, like Android's
 * data-usage screens and the ledger (1 MB = 1,000,000 bytes).
 */
import type { RelayState } from '@/mesh/relayAccounting/relayAccounting';
import { deviceQaBridgeUrl } from '@/config/bridgeQa';
import type { ConnectivityStrings, VolunteerReasonKey } from '@/i18n/connectivityStrings';
import { reasonPausesRadio } from '@/mesh/relayAccounting/volunteerLedger';

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0 KB';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(n >= 10_000_000_000 ? 0 : 1)} GB`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)} MB`;
  return `${Math.max(0, Math.round(n / 1000))} KB`;
}

/**
 * B3.4 UI1 (owner phone finding U3): an amount ('100 MB') wrapped in Unicode bidi isolation (FSI U+2068 ... PDI U+2069),
 * so right-to-left text (Arabic, Urdu, Persian, Pashto, Sindhi) keeps its number and unit together and in order. The
 * marks are invisible and change nothing in left-to-right text.
 */
export function isolateAmount(text: string): string {
  return `\u2068${text}\u2069`;
}

export interface VolunteerLines {
  active: boolean;
  status: string;
  metered: string;
  meteredRemaining: string;
  unmetered: string;
  sos: string;
  stopped: boolean;
  consented: boolean;
}

/**
 * B3.4 task A (device D3): what the status line is derived from besides the ledger's pause reason. `anyHelperOn`: at
 * least one helping switch is on; `refusal`: the last refusal of ordinary volunteer traffic (lastVolunteerRefusal).
 */
export interface VolunteerStatusContext {
  anyHelperOn?: boolean;
  /**
   * B3.4 review finding: Offline group relay, Offline community relay or Emergency relay is on (radio carriage, which
   * the data allowance never limits), and Internet gateway is on (the only helping that uses data). When both are
   * given, a data-only pause says that only internet helping is paused.
   */
  radioHelperOn?: boolean;
  internetHelperOn?: boolean;
  refusal?: { reason: string; bytes: number; at: number; day: string } | null;
  now?: number;
  /** DF-6 / PS: the app-layer pause (appVolunteerPause): the 40 % floor or Power Saver. */
  appPause?: 'battery_low' | 'power_saver' | null;
}

/** A refusal shows for this long after it happened (a later allowed frame clears it at once). */
const REFUSAL_SHOWN_MS = 10 * 60 * 1000;
/** About the smallest volunteer frame (an ack or a receipt with its framing): less left than this carries nothing. */
const SMALLEST_FRAME_BYTES = 2_000;
/** Refusals that pause everything ordinary (one member's fairness bucket does not). */
const STATUS_REFUSALS = new Set(['allowance_exhausted', 'unmetered_cap_reached', 'global_rate_limited']);
const METERED = new Set(['cellular', 'metered_wifi', 'unknown']);

function truthfulStatus(st: RelayState, s: ConnectivityStrings, ctx: VolunteerStatusContext | undefined): { active: boolean; status: string } {
  const reason = st.pausedReason as VolunteerReasonKey | null;
  // B3.4 review finding: a pause of the data paths only (the allowance, the Wi-Fi cap, rate limits) does not stop the
  // radio controls, which never use data: with one of them on, the line says only internet helping is paused (or, with
  // Internet gateway off, nothing that is on is paused at all).
  const dataPause = (text: string): { active: boolean; status: string } => {
    if (ctx?.radioHelperOn === true && ctx.internetHelperOn === true) return { active: true, status: s.volRadioOnly.replace('{reason}', text) };
    if (ctx?.radioHelperOn === true && ctx.internetHelperOn === false) return { active: true, status: s.volActive };
    return { active: false, status: `${s.volPaused}: ${text}` };
  };
  // PS (owner decision OD-3): Power Saver pauses every helping path like the battery minimum; a ledger reason that
  // also stops the radio (consent, Stop All, battery) is named first.
  if (ctx?.appPause && (reason === null || !reasonPausesRadio(reason))) {
    return { active: false, status: `${s.volPaused}: ${s.volReason[ctx.appPause]}` };
  }
  if (reason !== null) {
    const text = s.volReason[reason] ?? s.volPaused;
    return reasonPausesRadio(reason) ? { active: false, status: `${s.volPaused}: ${text}` } : dataPause(text);
  }
  if (!ctx) return { active: true, status: s.volActive };
  if (ctx.anyHelperOn === false) return { active: false, status: s.volAllOff };
  const metered = METERED.has(st.environment?.netClass ?? 'unknown');
  if (metered && st.meteredRemainingBytes < SMALLEST_FRAME_BYTES) return dataPause(s.volTooLittleLeft);
  const r = ctx.refusal;
  const now = ctx.now ?? Date.now();
  if (r && r.day === st.day && now - r.at >= 0 && now - r.at < REFUSAL_SHOWN_MS && STATUS_REFUSALS.has(r.reason)) {
    if (r.reason === 'allowance_exhausted') {
      if (!metered) return { active: true, status: s.volActive };
      if (st.meteredRemainingBytes > 0) return dataPause(s.volTooLittleLeft);
    }
    if (r.reason === 'unmetered_cap_reached' && metered) return { active: true, status: s.volActive };
    const key = r.reason as VolunteerReasonKey;
    return dataPause(s.volReason[key] ?? s.volPaused);
  }
  return { active: true, status: s.volActive };
}

export function volunteerLines(st: RelayState | null, s: ConnectivityStrings, ctx?: VolunteerStatusContext): VolunteerLines {
  if (!st) {
    return { active: false, status: `${s.volPaused}: ${s.volReason.ledger_not_ready}`, metered: '', meteredRemaining: '', unmetered: '', sos: '', stopped: false, consented: false };
  }
  const { active, status } = truthfulStatus(st, s, ctx);
  const amount = (n: number) => isolateAmount(formatBytes(n));
  const fill = (tpl: string, used: number, limit: number | null) =>
    limit === null ? s.volUsedNoLimit.replace('{used}', amount(used)) : tpl.replace('{used}', amount(used)).replace('{limit}', amount(limit));
  return {
    active,
    status,
    metered: fill(s.volUsedOf, st.meteredUsedBytes, st.meteredLimitBytes),
    meteredRemaining: s.volRemaining.replace('{left}', amount(st.meteredRemainingBytes)),
    unmetered: fill(s.volUsedOf, st.unmeteredUsedBytes, st.unmeteredLimitBytes),
    // B3.3 (SDK 87cde5e): the emergency reserve shows what was taken from it after the ordinary allowance.
    sos: fill(s.volUsedOf, st.sosReserveUsedBytes, st.sosReserveLimitBytes),
    stopped: st.stopped,
    consented: st.consent.given && st.consent.version === st.consentRequiredVersion,
  };
}

/**
 * B3.3 (device G4): Help my groups under Stop All shows as paused (off, not switchable, with the reason) instead of ON.
 * The saved choice is unchanged and returns with Resume.
 */
export function helpGroupsDisplay(helpGroups: boolean, stopped: boolean, s: ConnectivityStrings): { value: boolean; disabled: boolean; note: string | null } {
  if (!stopped) return { value: helpGroups, disabled: false, note: null };
  return { value: false, disabled: true, note: `${s.volPaused}: ${s.volReason.stopped_by_user}` };
}

/** Choices offered for each adjustable limit (the defaults are among them). */
export const METERED_CHOICES_MB = [0, 25, 50, 100, 250, 500, 1000] as const;
export const UNMETERED_CHOICES_MB = [null, 1000, 5000, 20000] as const;
/** B3.3 item 16: QA bridge builds only: 1 MB and 5 MB so allowance exhaustion can be tested on emulators. */
const QA_METERED_CHOICES_MB = [0, 1, 5, 25, 50, 100, 250, 500, 1000] as const;
export function meteredChoicesMb(qaBridgeBuild: boolean): readonly number[] {
  return qaBridgeBuild ? QA_METERED_CHOICES_MB : METERED_CHOICES_MB;
}
/** Release builds (no QA bridge URL inlined) keep the normal minimum. */
export function meteredChoicesForBuild(): readonly number[] {
  return meteredChoicesMb(deviceQaBridgeUrl() !== null);
}
/** B3.4 DF-6 (owner decision 1): 40 % is a hard floor; the minimum can be raised, never lowered (20 % and 30 % removed). */
export const BATTERY_CHOICES_PCT = [40, 50, 60, 80] as const;
export const SOS_CHOICES_MB = [1, 5, 10, 20] as const;

/**
 * B3.3 item 15: the Settings internet-bridge switch. In a build where the bridge cannot run (the flag-off release with
 * the security hold) it shows off, not switchable, with 'Not available in this build'; the stored preference is kept
 * for a build that may run it.
 */
export function bridgeSwitchDisplay(stored: boolean, permitted: boolean, s: ConnectivityStrings): { value: boolean; disabled: boolean; note: string | null } {
  if (!permitted) return { value: false, disabled: true, note: s.bridgeNotInBuild };
  return { value: stored === true, disabled: false, note: null };
}
