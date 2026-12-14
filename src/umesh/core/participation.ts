/**
 * Optional network participation (Phase D).
 *
 * Carrying or bridging OTHER people's sealed traffic is off until the user turns it on, metered data needs its own
 * switch, and one call (`stopped = true`) ends participation at once. The user's own messaging never depends on any
 * of these switches. This file is pure policy and accounting: it decides, the node obeys, the screens show the ledger.
 */
import { MS_PER_DAY, utcDay } from './identity';

export type ParticipationScope = 'off' | 'friends' | 'community';

export interface ParticipationSettings {
  /** Carry sealed packets for others over the local radio links. */
  localForwarding: boolean;
  /** Pass sealed packets for others through this phone's internet connection. */
  internetBridging: boolean;
  /** Bridging over unmetered Wi-Fi (needs internetBridging). */
  allowUnmeteredWifi: boolean;
  /** Bridging over metered connections — a separate, explicit permission. */
  allowMetered: boolean;
  /** Internet bytes this phone may contribute for others per UTC day / per calendar month (UTC). */
  dailyBytesLimit: number;
  monthlyBytesLimit: number;
  /** Storage the phone may spend on packets it carries for others. */
  maxRelayStorageBytes: number;
  minBatteryPct: number;
  pauseOnBatterySaver: boolean;
  pauseOnOverheat: boolean;
  /** Whose traffic is carried: nobody, devices the user paired with, or anyone. */
  scope: ParticipationScope;
  /** "Stop participation immediately": overrides everything above until cleared. */
  stopped: boolean;
}

/** What a fresh install does: nothing for third parties. */
export const DEFAULT_PARTICIPATION: Readonly<ParticipationSettings> = Object.freeze({
  localForwarding: false,
  internetBridging: false,
  allowUnmeteredWifi: true,
  allowMetered: false,
  dailyBytesLimit: 20 * 1024 * 1024,
  monthlyBytesLimit: 200 * 1024 * 1024,
  maxRelayStorageBytes: 2 * 1024 * 1024,
  minBatteryPct: 30,
  pauseOnBatterySaver: true,
  pauseOnOverheat: true,
  scope: 'off' as ParticipationScope,
  stopped: false,
});

export const PARTICIPATION_BOUNDS = {
  dailyBytes: [0, 2 * 1024 * 1024 * 1024],
  monthlyBytes: [0, 50 * 1024 * 1024 * 1024],
  storageBytes: [256 * 1024, 64 * 1024 * 1024],
  batteryPct: [5, 100],
} as const;

function clamp(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : fallback;
}

/** Accepts stored / user input and returns safe settings. Unknown or malformed input can only make it stricter. */
export function sanitizeSettings(raw: unknown): ParticipationSettings {
  const d = DEFAULT_PARTICIPATION;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const scope: ParticipationScope = r.scope === 'friends' || r.scope === 'community' ? r.scope : 'off';
  return {
    localForwarding: r.localForwarding === true,
    internetBridging: r.internetBridging === true,
    allowUnmeteredWifi: r.allowUnmeteredWifi !== false,
    allowMetered: r.allowMetered === true,
    dailyBytesLimit: clamp(r.dailyBytesLimit, PARTICIPATION_BOUNDS.dailyBytes[0], PARTICIPATION_BOUNDS.dailyBytes[1], d.dailyBytesLimit),
    monthlyBytesLimit: clamp(r.monthlyBytesLimit, PARTICIPATION_BOUNDS.monthlyBytes[0], PARTICIPATION_BOUNDS.monthlyBytes[1], d.monthlyBytesLimit),
    maxRelayStorageBytes: clamp(r.maxRelayStorageBytes, PARTICIPATION_BOUNDS.storageBytes[0], PARTICIPATION_BOUNDS.storageBytes[1], d.maxRelayStorageBytes),
    minBatteryPct: clamp(r.minBatteryPct, PARTICIPATION_BOUNDS.batteryPct[0], PARTICIPATION_BOUNDS.batteryPct[1], d.minBatteryPct),
    pauseOnBatterySaver: r.pauseOnBatterySaver !== false,
    pauseOnOverheat: r.pauseOnOverheat !== false,
    scope,
    stopped: r.stopped === true,
  };
}

export type NetworkKind = 'none' | 'unmetered' | 'metered';
export type ThermalState = 'normal' | 'warm' | 'hot';

export interface DeviceConditions {
  batteryPct: number;
  charging: boolean;
  batterySaver: boolean;
  thermal: ThermalState;
  network: NetworkKind;
}

export const UNKNOWN_CONDITIONS: Readonly<DeviceConditions> = Object.freeze({ batteryPct: 0, charging: false, batterySaver: true, thermal: 'hot', network: 'none' });

export type PauseReason =
  | 'ok'
  | 'stopped'
  | 'not_enabled'
  | 'scope_off'
  | 'not_a_friend'
  | 'battery_low'
  | 'battery_saver'
  | 'overheating'
  | 'no_internet'
  | 'wifi_not_allowed'
  | 'metered_not_allowed'
  | 'daily_limit'
  | 'monthly_limit'
  | 'storage_full';

export interface Decision {
  allow: boolean;
  reason: PauseReason;
}

const OK: Decision = { allow: true, reason: 'ok' };
const no = (reason: PauseReason): Decision => ({ allow: false, reason });

function deviceGate(s: ParticipationSettings, c: DeviceConditions, emergency: boolean): Decision {
  if (s.stopped) return no('stopped');
  if (s.scope === 'off') return no('scope_off');
  if (s.pauseOnOverheat && c.thermal === 'hot') return no('overheating');
  // An SOS-class packet is still carried on a low battery (it is small and rare); everything else waits.
  if (!emergency) {
    if (!c.charging && c.batteryPct < s.minBatteryPct) return no('battery_low');
    if (s.pauseOnBatterySaver && c.batterySaver && !c.charging) return no('battery_saver');
  }
  return OK;
}

/** May this device take custody of a packet for someone else (local radio)? */
export function canCarryForeign(s: ParticipationSettings, c: DeviceConditions, neighbourIsFriend: boolean, emergency = false): Decision {
  if (!s.localForwarding) return no(s.stopped ? 'stopped' : 'not_enabled');
  const gate = deviceGate(s, c, emergency);
  if (!gate.allow) return gate;
  if (s.scope === 'friends' && !neighbourIsFriend) return no('not_a_friend');
  return OK;
}

/** May this device spend `bytes` of its internet connection on someone else's packet? */
export function canBridgeForeign(
  s: ParticipationSettings,
  c: DeviceConditions,
  ledger: Pick<RelayLedger, 'internetBytesToday' | 'internetBytesMonth'>,
  bytes: number,
  neighbourIsFriend: boolean,
  emergency = false,
): Decision {
  if (!s.internetBridging) return no(s.stopped ? 'stopped' : 'not_enabled');
  const gate = deviceGate(s, c, emergency);
  if (!gate.allow) return gate;
  if (s.scope === 'friends' && !neighbourIsFriend) return no('not_a_friend');
  if (c.network === 'none') return no('no_internet');
  if (c.network === 'unmetered' && !s.allowUnmeteredWifi) return no('wifi_not_allowed');
  if (c.network === 'metered' && !s.allowMetered) return no('metered_not_allowed');
  if (ledger.internetBytesToday() + bytes > s.dailyBytesLimit) return no('daily_limit');
  if (ledger.internetBytesMonth() + bytes > s.monthlyBytesLimit) return no('monthly_limit');
  return OK;
}

/** Month index in UTC (year * 12 + month). */
export function utcMonth(ms: number): number {
  const d = new Date(ms);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

export interface LedgerSnapshot {
  v: 1;
  day: number;
  month: number;
  bytesToday: number;
  bytesMonth: number;
  carried: number;
  forwarded: number;
  delivered: number;
  refused: number;
}

export interface ParticipationStats {
  /** Packets accepted for carrying on behalf of others (since install). */
  carriedForOthers: number;
  /** Carried packets handed on (to a next carrier, the recipient, or the hub). */
  forwardedForOthers: number;
  /** Carried packets for which a genuine delivery receipt was later seen. */
  confirmedDelivered: number;
  refused: number;
  storageBytes: number;
  storageLimitBytes: number;
  internetBytesToday: number;
  internetBytesMonth: number;
  remainingTodayBytes: number;
  remainingMonthBytes: number;
  carrying: Decision;
  bridging: Decision;
  /** True while anything for others is being carried or bridged right now. */
  active: boolean;
}

/** Counts what this device contributed. Numbers only — never contents, senders or recipients. */
export class RelayLedger {
  private day: number;
  private month: number;
  private bytesToday = 0;
  private bytesMonth = 0;
  private carried = 0;
  private forwarded = 0;
  private delivered = 0;
  private refused = 0;
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
    this.day = utcDay(now());
    this.month = utcMonth(now());
  }

  private roll(): void {
    const t = this.now();
    const d = utcDay(t);
    if (d !== this.day) {
      this.day = d;
      this.bytesToday = 0;
    }
    const m = utcMonth(t);
    if (m !== this.month) {
      this.month = m;
      this.bytesMonth = 0;
    }
  }

  internetBytesToday(): number {
    this.roll();
    return this.bytesToday;
  }
  internetBytesMonth(): number {
    this.roll();
    return this.bytesMonth;
  }
  /** Counted when the bytes are committed to the network, whether or not the far end confirms. */
  noteInternetBytes(bytes: number): void {
    this.roll();
    this.bytesToday += Math.max(0, bytes);
    this.bytesMonth += Math.max(0, bytes);
  }
  noteCarried(): void {
    this.carried += 1;
  }
  noteForwarded(): void {
    this.forwarded += 1;
  }
  noteDelivered(): void {
    this.delivered += 1;
  }
  noteRefused(): void {
    this.refused += 1;
  }
  counters(): { carried: number; forwarded: number; delivered: number; refused: number } {
    return { carried: this.carried, forwarded: this.forwarded, delivered: this.delivered, refused: this.refused };
  }
  msUntilDailyReset(): number {
    return (this.day + 1) * MS_PER_DAY - this.now();
  }

  snapshot(): LedgerSnapshot {
    this.roll();
    return { v: 1, day: this.day, month: this.month, bytesToday: this.bytesToday, bytesMonth: this.bytesMonth, carried: this.carried, forwarded: this.forwarded, delivered: this.delivered, refused: this.refused };
  }

  /** Restores counters after a restart. Usage can only be restored upwards, so a restart never refunds an allowance. */
  restore(raw: unknown): boolean {
    const s = raw as Partial<LedgerSnapshot> | null;
    if (!s || s.v !== 1) return false;
    const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
    this.roll();
    if (s.day === this.day) this.bytesToday = Math.max(this.bytesToday, num(s.bytesToday));
    if (s.month === this.month) this.bytesMonth = Math.max(this.bytesMonth, num(s.bytesMonth));
    this.carried = Math.max(this.carried, num(s.carried));
    this.forwarded = Math.max(this.forwarded, num(s.forwarded));
    this.delivered = Math.max(this.delivered, num(s.delivered));
    this.refused = Math.max(this.refused, num(s.refused));
    return true;
  }
}
