/**
 * B3.2 app glue for the vendored SDK volunteer relay ledger (relayAccounting.ts, byte-identical; see VENDOR.md).
 *
 * Owner clarification and decision of 2026-12-02 (SDK documentation/directives/RELAY_CONSENT_CLARIFICATION.md):
 * - PERSONAL traffic is this phone's own messages, calls, receipts and SOS. It is never asked about, never counted,
 *   and always has priority.
 * - VOLUNTEER traffic is carrying ANY other phone's frames: own-group members through the internet gateway (both
 *   directions), other groups (community relay), Smart Courier / friend carriage and DTN carriage. It needs the B3.2
 *   consent and counts against the allowance when it uses data. Other people's SOS is volunteer too, but it may use the
 *   separate emergency reserve after the 100 MB allowance is used up; consent, Stop All, the battery minimum and the
 *   system radio state still apply.
 *
 * This module holds the one RelayAccounting instance, its synchronous storage mirror over the app's encrypted async
 * store, the current environment (network class from the native ConnectivityManager metered read, battery from the
 * existing battery source), and two gates:
 * - allowVolunteerData(): ledger.canForward before carrying someone else's bytes over the internet; recordVolunteerData()
 *   after, with the bytes actually moved.
 * - volunteerRadioAllowed(): carriage over the local radio uses no data, so it is not counted against the data
 *   allowance; it still needs valid consent, no Stop All and the battery minimum (the ledger's pause reasons).
 * Until the ledger is loaded every volunteer gate is closed (fail closed); personal traffic never waits for it.
 */
import { RelayAccounting, type Decision, type Direction, type Environment, type NetClass, type RelayLimits, type RelayPermit, type RelayState } from './relayAccounting';
import { VOLUNTEER_RELAY_FLOOR_PCT } from '@/mesh/RelayPolicy';

/**
 * B3.4 policy fixes DF-6 (owner decision 1, "40% is a hard floor"): the volunteer battery minimum can be raised, never
 * lowered below this, for all volunteer traffic including emergency relay and while charging. Enforced in this app
 * layer (the vendored ledger accepts 0-100 and stays byte-identical): setVolunteerLimits clamps, a persisted lower
 * value migrates to 40 on load, and appVolunteerPause() refuses below 40 % whatever the ledger's own minimum says.
 */
export const VOLUNTEER_BATTERY_FLOOR_PCT = VOLUNTEER_RELAY_FLOOR_PCT;

/** DF-6: a limits patch with any minimum below the floor raised to the floor (other fields untouched). */
export function clampVolunteerLimits(patch: Partial<RelayLimits>): Partial<RelayLimits> {
  if (typeof patch.minBatteryPct === 'number' && patch.minBatteryPct < VOLUNTEER_BATTERY_FLOOR_PCT) {
    return { ...patch, minBatteryPct: VOLUNTEER_BATTERY_FLOOR_PCT };
  }
  return patch;
}

/** Version of the consent disclosure (see consentVersion.ts). Consent to another version is not valid (consent_outdated). */
export { CONNECTIVITY_CONSENT_VERSION } from '@/features/connectivity/consentVersion';
import { CONNECTIVITY_CONSENT_VERSION } from '@/features/connectivity/consentVersion';
export const LEDGER_STORAGE_KEY = 'smartpath.relay.accounting';

/**
 * App overrides of the SDK defaults. Since SDK 87cde5e the SDK DEFAULT_LIMITS are the owner's values (metered 100 MB/day,
 * unmetered unlimited, battery minimum 40 % also while charging, emergency reserve 5 MB/day used only after the 100 MB
 * allowance), so the app overrides nothing. The user can change every limit in Settings.
 */
export const APP_RELAY_LIMITS: Readonly<Partial<RelayLimits>> = Object.freeze({});

/** Attempts to read the ledger key before it is treated as unreadable (a transient SQLITE_BUSY must not reset it). */
const LEDGER_READ_ATTEMPTS = 3;

export interface AsyncKv {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/**
 * Synchronous mirror over the async encrypted store: reads from memory, writes through in order. B3.3 (review): write
 * errors are no longer swallowed. A failed async write marks the mirror failed and asks the ledger to persist again;
 * while failed, setItem throws, so RelayAccounting records storage_write_failed (every volunteer gate closes). Each
 * setItem still tries the store, and the first write that succeeds clears the failure and persists the ledger again.
 */
class MirrorStorage {
  private readonly map = new Map<string, string>();
  private failed = false;
  private chain: Promise<void> = Promise.resolve();
  /** Called when the async write state changes (failed or recovered); the glue re-persists the ledger. */
  onWriteStateChange: (() => void) | null = null;
  constructor(private readonly kv: AsyncKv, seed: Record<string, string | null>) {
    for (const [k, v] of Object.entries(seed)) if (typeof v === 'string') this.map.set(k, v);
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
    const wasFailed = this.failed;
    this.chain = this.chain
      .then(() => this.kv.setItem(key, value))
      .then(
        () => this.setFailed(false),
        () => this.setFailed(true),
      );
    if (wasFailed) throw new Error('volunteer ledger storage write failed');
  }
  writeFailed(): boolean {
    return this.failed;
  }
  private setFailed(v: boolean): void {
    if (this.failed === v) return;
    this.failed = v;
    try {
      this.onWriteStateChange?.();
    } catch {
      /* the ledger reports the state itself */
    }
  }
}

let ledger: RelayAccounting | null = null;
let mirror: MirrorStorage | null = null;
/** Volunteer bytes recorded since the last write (the short flush timer writes them; see flushVolunteerLedgerIfDirty). */
let dirty = false;
let loading: Promise<RelayAccounting> | null = null;
let env: { netClass: NetClass; batteryPct: number | null; charging: boolean | null } = { netClass: 'unknown', batteryPct: null, charging: null };
const readyListeners = new Set<(l: RelayAccounting) => void>();
/** The ledger's clock (tests inject one). */
let clockNow: () => number = () => Date.now();

export interface InitOptions {
  clock?: { now(): number };
  dayKeyOf?: (ms: number) => string;
}

/** Loads the persisted ledger (once) and builds the engine. Safe to call more than once. */
export function initVolunteerLedger(kv: AsyncKv, opts: InitOptions = {}): Promise<RelayAccounting> {
  if (ledger) return Promise.resolve(ledger);
  if (loading) return loading;
  loading = (async () => {
    let raw: string | null = '\u0000unreadable'; // fail closed: the engine treats unparsable storage as corrupt
    for (let attempt = 0; attempt < LEDGER_READ_ATTEMPTS; attempt += 1) {
      try {
        raw = await kv.getItem(LEDGER_STORAGE_KEY);
        break;
      } catch {
        /* retried; after the last attempt the key counts as unreadable */
      }
    }
    const storage = new MirrorStorage(kv, { [LEDGER_STORAGE_KEY]: raw });
    const l = new RelayAccounting({
      storage,
      consentVersion: CONNECTIVITY_CONSENT_VERSION,
      storageKey: LEDGER_STORAGE_KEY,
      limits: { ...APP_RELAY_LIMITS },
      clock: opts.clock,
      dayKeyOf: opts.dayKeyOf,
    });
    ledger = l;
    mirror = storage;
    // DF-6: an older build may have saved 20 % or 30 %: raised to 40 % on load, every other saved limit kept.
    if (l.limits().minBatteryPct < VOLUNTEER_BATTERY_FLOOR_PCT) {
      try {
        l.setLimits({ minBatteryPct: VOLUNTEER_BATTERY_FLOOR_PCT });
      } catch {
        /* the app gate still refuses below 40 % */
      }
    }
    const clock = opts.clock;
    clockNow = clock ? () => clock.now() : () => Date.now();
    storage.onWriteStateChange = () => {
      if (ledger === l) l.flush();
    };
    pushEnvironment();
    const waiting = [...readyListeners];
    readyListeners.clear();
    for (const fn of waiting) {
      try {
        fn(l);
      } catch {
        /* a listener must not break start-up */
      }
    }
    return l;
  })();
  return loading;
}

export function volunteerLedger(): RelayAccounting | null {
  return ledger;
}

/** Called once the ledger is loaded (immediately when it already is). Returns unsubscribe. */
export function onVolunteerLedgerReady(fn: (l: RelayAccounting) => void): () => void {
  if (ledger) {
    fn(ledger);
    return () => undefined;
  }
  readyListeners.add(fn);
  return () => {
    readyListeners.delete(fn);
  };
}

/** Tests only. */
export function resetVolunteerLedgerForTests(): void {
  ledger = null;
  mirror = null;
  dirty = false;
  loading = null;
  env = { netClass: 'unknown', batteryPct: null, charging: null };
  powerSaver = false;
  refusal = null;
  clockNow = () => Date.now();
  readyListeners.clear();
}

/**
 * Network class from the system: Wi-Fi (or Ethernet) that Android reports NOT_METERED is unmetered; a metered or
 * unknown reading on Wi-Fi is metered Wi-Fi / unknown; cellular is cellular. Unknown always counts as metered.
 */
export function classifyNetwork(type: 'wifi' | 'cellular' | 'other' | 'none', metered: boolean | null | undefined, treatWifiAsMetered = false): NetClass {
  if (type === 'cellular') return 'cellular';
  if (type === 'wifi') {
    // B3.3: the user's 'Treat Wi-Fi as metered' (hotspots / MiFi that Android reports as unmetered).
    if (treatWifiAsMetered && metered !== null && metered !== undefined) return 'metered_wifi';
    if (metered === false) return 'unmetered_wifi';
    if (metered === true) return 'metered_wifi';
    return 'unknown';
  }
  return 'unknown';
}

function validBattery(p: number | null): p is number {
  return typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 100;
}

function currentEnv(): Environment | null {
  if (!validBattery(env.batteryPct) || typeof env.charging !== 'boolean') return null;
  return { netClass: env.netClass, batteryPct: env.batteryPct, charging: env.charging };
}

function pushEnvironment(): void {
  const e = currentEnv();
  if (ledger && e) ledger.setEnvironment(e);
}

/** Feed network class and/or battery changes (from NetInfo + the native metered read, and the battery listeners). */
export function setVolunteerEnvironment(patch: { netClass?: NetClass; batteryPct?: number; charging?: boolean }): void {
  env = {
    netClass: patch.netClass ?? env.netClass,
    batteryPct: patch.batteryPct !== undefined ? patch.batteryPct : env.batteryPct,
    charging: patch.charging !== undefined ? patch.charging : env.charging,
  };
  pushEnvironment();
}

export function volunteerEnvironment(): { netClass: NetClass; batteryPct: number | null; charging: boolean | null } {
  return { ...env };
}

export type VolunteerDecision = Decision | { allow: false; reason: 'ledger_not_ready' } | { allow: false; reason: 'power_saver' };

/** DF-6: sets the user's volunteer limits through the app floor (a minimum below 40 % becomes 40 %). Throws RangeError when invalid. */
export function setVolunteerLimits(patch: Partial<RelayLimits>): RelayLimits | null {
  if (!ledger) return null;
  return ledger.setLimits(clampVolunteerLimits(patch));
}

/**
 * The app-layer pause asked before every volunteer decision, on top of the ledger (which stays byte-identical):
 * - DF-6: the 40 % floor (a valid reading below it, charging or not);
 * - PS (owner decision OD-3): Android Power Saver / iOS Low Power Mode is on.
 * Either pauses ALL volunteer forwarding (all four controls, emergency relay included) exactly like the battery
 * minimum: forwarding and new admissions stop, frames already held for others are kept (custody follows the switches
 * and consent only) and are forwarded when the pause ends. Personal traffic never asks. Null = no app-layer pause.
 */
export type AppVolunteerPause = 'battery_low' | 'power_saver';
let powerSaver = false;
const appPauseListeners = new Set<() => void>();
export function appVolunteerPause(): AppVolunteerPause | null {
  if (validBattery(env.batteryPct) && env.batteryPct < VOLUNTEER_BATTERY_FLOOR_PCT) return 'battery_low';
  if (powerSaver) return 'power_saver';
  return null;
}

/** PS: the system's Power Saver / Low Power Mode state (systemBattery's watch feeds it). Subscribers hear a change. */
export function setVolunteerPowerSaver(on: boolean): void {
  const next = on === true;
  if (next === powerSaver) return;
  powerSaver = next;
  for (const fn of [...appPauseListeners]) {
    try {
      fn();
    } catch {
      /* a listener must not stop the others */
    }
  }
}

export function volunteerPowerSaver(): boolean {
  return powerSaver;
}

/**
 * B3.3: asked before every volunteer decision, so a stale battery reading is refreshed even while JS timers are paused
 * (Android pauses them in the background; a WebSocket or radio event still runs JS). The hook is rate-limited by its
 * owner (systemBattery) and must not block: the decision uses the last reading, the next one the fresh value.
 */
let batteryRefreshHook: (() => void) | null = null;
export function setVolunteerBatteryRefreshHook(fn: (() => void) | null): void {
  batteryRefreshHook = fn;
}
function refreshBatteryIfStale(): void {
  try {
    batteryRefreshHook?.();
  } catch {
    /* never block a decision */
  }
}

/**
 * Before carrying `bytes` of someone else's traffic over the internet. `sos` marks another phone's SOS (emergency
 * reserve). A missing battery reading fails closed (battery_unknown).
 */
export function allowVolunteerData(bytes: number, direction: Direction, sos: boolean, peer?: string): VolunteerDecision {
  if (!ledger) return { allow: false, reason: 'ledger_not_ready' };
  refreshBatteryIfStale();
  const paused = appVolunteerPause();
  if (paused) {
    noteDecision(false, paused, bytes, sos);
    return { allow: false, reason: paused };
  }
  const d = ledger.canForward(forwardRequest(bytes, direction, sos, peer));
  noteDecision(d.allow, d.reason, bytes, sos);
  return d;
}

function forwardRequest(bytes: number, direction: Direction, sos: boolean, peer?: string) {
  return {
    bytes: Math.max(0, Math.round(bytes)),
    direction,
    netClass: env.netClass,
    batteryPct: validBattery(env.batteryPct) ? env.batteryPct : Number.NaN,
    charging: env.charging === true,
    kind: sos ? ('volunteer_sos' as const) : ('volunteer' as const),
    peer,
  };
}

/**
 * B3.4 task A (device D3): the last refusal of ordinary (non-SOS) volunteer traffic, so the Settings card does not say
 * 'Helping others now' while frames are refused (the ledger's pause reason appears only at exactly 0 left). An allowed
 * ordinary frame clears it; an SOS taken from the emergency reserve does not.
 */
export interface VolunteerRefusal {
  reason: string;
  bytes: number;
  at: number;
  /** The ledger day it happened on (a refusal from another day is not shown). */
  day: string;
}
let refusal: VolunteerRefusal | null = null;

function noteDecision(allowed: boolean, reason: string, bytes: number, sos: boolean): void {
  if (sos || !ledger) return;
  if (allowed) {
    if (bytes > 0) refusal = null;
    return;
  }
  refusal = { reason, bytes: Math.max(0, Math.round(bytes)), at: clockNow(), day: ledger.state().day };
}

export function lastVolunteerRefusal(): VolunteerRefusal | null {
  return refusal ? { ...refusal } : null;
}

/**
 * After carrying: the bytes actually moved for someone else (counted even past a limit, so Settings is honest).
 * B3.3 (device: the SOS reserve went back to 0 after a force-stop): an SOS record is written at once; other bytes are
 * written by the short flush timer (flushVolunteerLedgerIfDirty), not only every 64 KB.
 */
export function recordVolunteerData(bytes: number, direction: Direction, sos: boolean, peer?: string): boolean {
  if (!ledger) return false;
  const ok = ledger.record(Math.max(0, Math.round(bytes)), direction, env.netClass, sos ? 'volunteer_sos' : 'volunteer', peer);
  if (ok) noteRecorded(sos);
  return ok;
}

function noteRecorded(sos: boolean): void {
  dirty = true;
  if (sos && ledger) {
    ledger.flush();
    dirty = false;
  }
}

/**
 * B3.3: one volunteer internet operation (an upload batch or one page of a foreign poll) reserves its upper bound
 * before it starts (consent, Stop All, battery, allowance and fairness are checked against that bound, so the 100 MB
 * cap is hard), then settles with the bytes that actually moved (also when it failed after sending) or releases the
 * permit when nothing moved. The ledger holds one reservation at a time; null = refused or another operation running.
 */
export function reserveVolunteerData(bytes: number, sos: boolean, peer?: string, direction: Direction = 'up'): RelayPermit | null {
  if (!ledger) return null;
  refreshBatteryIfStale();
  const paused = appVolunteerPause();
  if (paused) {
    noteDecision(false, paused, bytes, sos);
    return null;
  }
  const req = forwardRequest(bytes, direction, sos, peer);
  const permit = ledger.reserve(req);
  if (permit) {
    noteDecision(true, 'volunteer_ok', bytes, sos);
  } else {
    // B3.4 task A: why it was refused (another operation holding the reservation is not a refusal).
    const d = ledger.canForward(req);
    if (!d.allow) noteDecision(false, d.reason, bytes, sos);
  }
  return permit;
}

export function settleVolunteerData(permit: RelayPermit, up: number, down: number): boolean {
  if (!ledger) return false;
  // The SDK writes a settled reservation at once (SOS included), so nothing is left for the flush timer.
  return ledger.settle(permit, { up: Math.max(0, Math.round(up)), down: Math.max(0, Math.round(down)) });
}

export function releaseVolunteerData(permit: RelayPermit): boolean {
  return ledger ? ledger.release(permit) : false;
}

/**
 * The short flush timer (volunteerBootstrap): writes counted bytes that are not on disk yet, and probes the store again
 * after a failed write. Returns whether it wrote.
 */
export function flushVolunteerLedgerIfDirty(): boolean {
  if (!ledger) return false;
  if (!dirty && !(mirror?.writeFailed() ?? false)) return false;
  dirty = false;
  ledger.flush();
  return true;
}

const RADIO_PAUSE_REASONS = new Set(['storage_corrupt', 'storage_write_failed', 'no_consent', 'consent_withdrawn', 'consent_outdated', 'stopped_by_user', 'battery_unknown', 'battery_low', 'power_saver']);

/**
 * B3.4 review finding (volunteer card): does this pause or refusal reason stop radio carriage too? The data reasons
 * (allowance, Wi-Fi cap, emergency reserve, rate limits) stop only internet helping.
 */
export function reasonPausesRadio(reason: string | null): boolean {
  return reason !== null && RADIO_PAUSE_REASONS.has(reason);
}

/**
 * Carriage of other people's frames over the local radio (DTN, Smart Courier, the BitChat tunnel, own-group downlink
 * re-broadcast). It uses no data, so the data allowance does not apply; consent, Stop All and the battery minimum do.
 */
export function volunteerRadioAllowed(): boolean {
  if (!ledger) return false;
  refreshBatteryIfStale();
  if (appVolunteerPause()) return false;
  const st = ledger.state();
  const reason = st.pausedReason;
  if (reason === null) return true;
  return !RADIO_PAUSE_REASONS.has(reason);
}

/**
 * B3.4 policy fixes (DF-1, DF-2, owner decision 2 'Stop All keeps, battery keeps'): consent recorded in the ledger for
 * the current disclosure version (not withdrawn, not reset by corrupt storage). Stop All, the battery minimum, Power
 * Saver and the data allowances are pauses and do not matter here: this decides whether already-accepted encrypted
 * frames held for others may be KEPT, never whether they may be forwarded now.
 */
export function volunteerConsentValid(): boolean {
  if (!ledger) return false;
  const st = ledger.state();
  return st.consent.given && st.consent.version === CONNECTIVITY_CONSENT_VERSION && st.storageStatus !== 'recovered_from_corrupt';
}

/** Consent recorded in the ledger for the current disclosure version, and Stop All not pressed. */
export function volunteerConsentActive(): boolean {
  if (!ledger) return false;
  const st = ledger.state();
  return st.consent.given && st.consent.version === CONNECTIVITY_CONSENT_VERSION && !st.stopped && st.storageStatus !== 'recovered_from_corrupt';
}

export function volunteerState(): RelayState | null {
  return ledger ? ledger.state() : null;
}

/**
 * Calls `fn` whenever volunteer forwarding pauses or resumes, consent or Stop All change, or the day changes (the
 * ledger's subscribe), also when subscribed before the ledger has loaded. Returns unsubscribe.
 */
export function subscribeVolunteer(fn: (s: RelayState) => void): () => void {
  let inner: (() => void) | null = null;
  let closed = false;
  // PS / DF-6: the app-layer pause (Power Saver) changes outside the ledger; subscribers hear it too.
  const onAppPause = () => {
    if (!closed && ledger) fn(ledger.state());
  };
  appPauseListeners.add(onAppPause);
  const offReady = onVolunteerLedgerReady((l) => {
    if (closed || inner) return;
    inner = l.subscribe(fn);
  });
  return () => {
    closed = true;
    appPauseListeners.delete(onAppPause);
    offReady();
    inner?.();
  };
}

/**
 * The internet bridge's view of the ledger (InternetBridge VolunteerGate). The own-group downlink re-broadcast needs
 * 'help my groups' and the radio gate.
 */
export function bridgeVolunteerGate(helpMyGroups: () => boolean): {
  allow(bytes: number, direction: Direction, sos: boolean, peer?: string): boolean;
  record(bytes: number, direction: Direction, sos: boolean, peer?: string): void;
  relayDownlink(): boolean;
  reserve(bytes: number, direction: Direction, sos: boolean, peer?: string): object | null;
  settle(permit: object, up: number, down: number): void;
  release(permit: object): void;
  keep(): boolean;
} {
  return {
    // B3.4 DF-1: a queued upload for someone else stays queued through a pause; only invalid consent removes it.
    keep: () => volunteerConsentValid(),
    allow: (bytes, direction, sos, peer) => allowVolunteerData(bytes, direction, sos, peer).allow,
    record: (bytes, direction, sos, peer) => {
      recordVolunteerData(bytes, direction, sos, peer);
    },
    relayDownlink: () => helpMyGroups() && volunteerRadioAllowed(),
    // B3.3: upload batches and foreign-poll pages are reserved, then settled with the bytes that moved.
    reserve: (bytes, direction, sos, peer) => reserveVolunteerData(bytes, sos, peer, direction),
    settle: (permit, up, down) => {
      settleVolunteerData(permit as RelayPermit, up, down);
    },
    release: (permit) => {
      releaseVolunteerData(permit as RelayPermit);
    },
  };
}
