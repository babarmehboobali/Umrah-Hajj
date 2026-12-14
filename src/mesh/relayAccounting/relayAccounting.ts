/**
 * SmartPath volunteer relay accounting and policy. Spec: relay/accounting/README.md.
 *
 * Decides whether this phone may forward a frame for someone else (volunteer forwarding) and keeps the daily
 * allowance that the owner's clarification of 2026-12-02 sets (documentation/directives/RELAY_CONSENT_CLARIFICATION.md):
 * unmetered Wi-Fi unlimited, metered Wi-Fi and mobile data 100 MB per day combined up plus down, minimum battery 40 %,
 * all limits adjustable, personal traffic never counted, Stop All, fairness and abuse limits even on unlimited Wi-Fi.
 *
 * One shared engine for RoamMesh and Hajj & Umrah Offline Chat: no React Native imports, clock and storage injected.
 * Plain TypeScript with erasable syntax only (Node's type stripping can run it directly).
 */

export const ACCOUNTING_BLOB_VERSION = 2;
export const DEFAULT_STORAGE_KEY = 'smartpath.relay.accounting';
/** Decimal megabyte: the unit Android's data-usage screens use, and the smaller (conservative) reading of "100 MB". */
export const MB = 1_000_000;

export type NetClass = 'unmetered_wifi' | 'metered_wifi' | 'cellular' | 'unknown';
export type Direction = 'up' | 'down';
/**
 * personal: this phone's own messages, calls, receipts and SOS. volunteer: any frame of another phone (own group via
 * the internet gateway, foreign groups, friend carriage, DTN courier). volunteer_sos: authenticated SOS or emergency
 * location from another phone, classified by the caller.
 */
export type TrafficKind = 'personal' | 'volunteer' | 'volunteer_sos';
type VolunteerKind = Exclude<TrafficKind, 'personal'>;

export const NET_CLASSES: readonly NetClass[] = ['unmetered_wifi', 'metered_wifi', 'cellular', 'unknown'];
export const DIRECTIONS: readonly Direction[] = ['up', 'down'];
export const TRAFFIC_KINDS: readonly TrafficKind[] = ['personal', 'volunteer', 'volunteer_sos'];

export interface RelayLimits {
  /** Volunteer bytes per local day on metered Wi-Fi, cellular and unknown networks, up plus down. */
  meteredDailyBytes: number;
  /** Volunteer bytes per local day on unmetered Wi-Fi; null is unlimited (the owner's default). */
  unmeteredDailyBytes: number | null;
  /** Metered reserve for emergency bytes that exceed the ordinary allowance. */
  sosMeteredDailyBytes: number;
  /** Volunteer forwarding stops below this battery percentage. */
  minBatteryPct: number;
  /** @deprecated Legacy setting accepted for compatibility. The minimum always applies. */
  allowBelowMinBatteryWhileCharging: boolean;
  /** Fairness: token bucket per originating peer, on every network class. */
  perPeerBytesPerSec: number;
  perPeerBurstBytes: number;
  /** Abuse cap: one token bucket for all volunteer traffic, on every network class. */
  globalBytesPerSec: number;
  globalBurstBytes: number;
}

export const DEFAULT_LIMITS: Readonly<RelayLimits> = Object.freeze({
  meteredDailyBytes: 100 * MB,
  unmeteredDailyBytes: null,
  sosMeteredDailyBytes: 5 * MB,
  minBatteryPct: 40,
  allowBelowMinBatteryWhileCharging: false,
  perPeerBytesPerSec: 32 * 1024,
  perPeerBurstBytes: 256 * 1024,
  globalBytesPerSec: 256 * 1024,
  globalBurstBytes: 1024 * 1024,
});

const MAX_DAILY_BYTES = 10_000_000_000_000; // 10 TB: far above any real plan, keeps numbers exact in a double.
const MAX_RATE = 10_000_000_000;

export type DenyReason =
  | 'invalid_request'
  | 'storage_corrupt'
  | 'storage_write_failed'
  | 'no_consent'
  | 'consent_withdrawn'
  | 'consent_outdated'
  | 'stopped_by_user'
  | 'battery_unknown'
  | 'battery_low'
  | 'allowance_exhausted'
  | 'unmetered_cap_reached'
  | 'sos_cap_reached'
  | 'peer_rate_limited'
  | 'global_rate_limited';

export type AllowReason = 'personal' | 'volunteer_ok' | 'volunteer_sos_ok' | 'volunteer_sos_allowance_exempt';

export type Decision = { allow: true; reason: AllowReason } | { allow: false; reason: DenyReason };

/** Pause reasons that apply to volunteer forwarding as a whole (not to one frame). */
export type PauseReason = Exclude<DenyReason, 'invalid_request' | 'peer_rate_limited' | 'global_rate_limited'>;

export interface ForwardRequest {
  bytes: number;
  direction: Direction;
  netClass: NetClass;
  batteryPct: number;
  charging: boolean;
  kind: TrafficKind;
  /** Originating phone (its install id); frames without one share an anonymous bucket. */
  peer?: string;
}

declare const relayPermitBrand: unique symbol;
/** An in-memory permit issued by one ledger. */
export type RelayPermit = { readonly [relayPermitBrand]: true };

export interface RelayActualBytes {
  up: number;
  down: number;
}

export interface Environment {
  netClass: NetClass;
  batteryPct: number;
  charging: boolean;
}

export interface ConsentState {
  given: boolean;
  /** Disclosure version the user agreed to (or last agreed to, after a withdrawal). */
  version: string | null;
  givenAt: number | null;
  withdrawnAt: number | null;
}

export interface UsageBreakdown {
  up: number;
  down: number;
  total: number;
}

export interface Usage {
  /** Local calendar day the counters belong to, YYYY-MM-DD. */
  day: string;
  metered: UsageBreakdown;
  unmetered: UsageBreakdown;
  /** Other people's SOS on metered networks; already included in metered. */
  sosMetered: number;
}

export interface RelayState {
  day: string;
  /** Today's volunteer bytes on metered Wi-Fi, cellular and unknown networks (includes SOS). */
  meteredUsedBytes: number;
  meteredLimitBytes: number;
  /** Remaining ordinary metered allowance, excluding the emergency reserve. */
  meteredRemainingBytes: number;
  unmeteredUsedBytes: number;
  unmeteredLimitBytes: number | null;
  /** null when unmetered is unlimited. */
  unmeteredRemainingBytes: number | null;
  sosMeteredUsedBytes: number;
  /** @deprecated Use sosReserveLimitBytes for the reserve cap. */
  sosMeteredLimitBytes: number;
  sosReserveUsedBytes: number;
  sosReserveLimitBytes: number;
  sosReserveRemainingBytes: number;
  consent: ConsentState;
  consentRequiredVersion: string;
  stopped: boolean;
  stoppedAt: number | null;
  environment: Environment | null;
  /** Whether ordinary volunteer forwarding may run in the current environment. */
  volunteerActive: boolean;
  /** Why volunteer forwarding is paused, or null when it is active. */
  pausedReason: PauseReason | null;
  /** Whether volunteer SOS and emergency location may run in the current environment. */
  sosActive: boolean;
  sosPausedReason: PauseReason | null;
  storageStatus: 'ok' | 'recovered_from_corrupt' | 'write_failed';
  limits: RelayLimits;
}

export interface AccountingStorage {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: string): void;
}

export interface AccountingClock {
  /** Epoch milliseconds. */
  now(): number;
}

export type MigrationHook = (blob: Record<string, unknown>, fromVersion: number) => Record<string, unknown> | null;

export interface RelayAccountingOptions {
  /** Synchronous key-value store (MMKV, or an in-memory mirror of AsyncStorage that writes through). */
  storage: AccountingStorage;
  /** Version of the consent disclosure the app shows now; consent to another version is not valid. */
  consentVersion: string;
  clock?: AccountingClock;
  /** Day key of an epoch time, YYYY-MM-DD; defaults to the device's local calendar day. */
  dayKeyOf?: (ms: number) => string;
  storageKey?: string;
  /** App defaults over DEFAULT_LIMITS; values the user sets in Settings take precedence. */
  limits?: Partial<RelayLimits>;
  /** Write the blob after this many unpersisted volunteer bytes (state changes are always written at once). */
  persistEveryBytes?: number;
  /** Called for blob versions without a built-in migration. Return a newer blob, or null to reject. */
  migrate?: MigrationHook;
  /** Upper bound on per-peer buckets kept in memory. */
  maxTrackedPeers?: number;
}

interface LegacyUsageCounters {
  meteredUp: number;
  meteredDown: number;
  unmeteredUp: number;
  unmeteredDown: number;
  sosMetered: number;
}

interface UsageCounters extends LegacyUsageCounters {
  sosReserveUsedBytes: number;
}

interface Reservation {
  permit: RelayPermit | null;
  netClass: NetClass;
  kind: VolunteerKind;
  peer: string | undefined;
}

interface Blob {
  v: number;
  day: string;
  lastSeenMs: number;
  usage: UsageCounters;
  consent: ConsentState;
  stopped: boolean;
  stoppedAt: number | null;
  /** Only the limits the user changed; the rest follow the app defaults. */
  userLimits: Partial<RelayLimits>;
  corruptRecoveredAt: number | null;
}

interface Bucket {
  tokens: number;
  at: number;
}

/** A clock that goes back further than this is a correction, not a time-zone change (zones span 26 hours). */
const CLOCK_CORRECTION_MS = 36 * 3600 * 1000;

const pad2 = (n: number): string => (n < 10 ? '0' : '') + n;

export function localDayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function isMetered(netClass: NetClass): boolean {
  return netClass !== 'unmetered_wifi';
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const isTime = (x: unknown): x is number | null => x === null || isCount(x);
const isNonNegInt = (x: unknown, max: number): boolean => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates a partial limits object; returns an error message or null. Unknown keys are errors. */
export function validateLimits(limits: Partial<RelayLimits>): string | null {
  if (!isObj(limits)) return 'limits must be an object';
  for (const [k, v] of Object.entries(limits)) {
    switch (k) {
      case 'meteredDailyBytes':
      case 'sosMeteredDailyBytes':
        if (!isNonNegInt(v, MAX_DAILY_BYTES)) return `${k} must be an integer from 0 to ${MAX_DAILY_BYTES}`;
        break;
      case 'unmeteredDailyBytes':
        if (v !== null && !isNonNegInt(v, MAX_DAILY_BYTES)) return `${k} must be null (unlimited) or an integer from 0 to ${MAX_DAILY_BYTES}`;
        break;
      case 'minBatteryPct':
        if (!isNonNegInt(v, 100)) return `${k} must be an integer from 0 to 100`;
        break;
      case 'allowBelowMinBatteryWhileCharging':
        if (typeof v !== 'boolean') return `${k} must be a boolean`;
        break;
      case 'perPeerBytesPerSec':
      case 'perPeerBurstBytes':
      case 'globalBytesPerSec':
      case 'globalBurstBytes':
        if (!isNonNegInt(v, MAX_RATE) || (v as number) < 1) return `${k} must be an integer from 1 to ${MAX_RATE}`;
        break;
      default:
        return `unknown limit ${k}`;
    }
  }
  return null;
}

function validConsent(x: unknown): x is ConsentState {
  return (
    isObj(x) &&
    typeof x.given === 'boolean' &&
    (x.version === null || typeof x.version === 'string') &&
    isTime(x.givenAt) &&
    isTime(x.withdrawnAt)
  );
}

function validLegacyUsage(x: unknown): x is LegacyUsageCounters {
  return isObj(x) && isCount(x.meteredUp) && isCount(x.meteredDown) && isCount(x.unmeteredUp) && isCount(x.unmeteredDown) && isCount(x.sosMetered);
}

function validUsage(x: unknown): x is UsageCounters {
  if (!isObj(x) || !isCount(x.sosReserveUsedBytes) || !validLegacyUsage(x)) return false;
  return x.sosReserveUsedBytes <= Math.min(x.sosMetered, x.meteredUp + x.meteredDown);
}

function validBlob(x: Record<string, unknown>): x is Record<string, unknown> & Blob {
  return (
    x.v === ACCOUNTING_BLOB_VERSION &&
    typeof x.day === 'string' &&
    DAY_RE.test(x.day) &&
    isCount(x.lastSeenMs) &&
    validUsage(x.usage) &&
    validConsent(x.consent) &&
    typeof x.stopped === 'boolean' &&
    isTime(x.stoppedAt) &&
    isObj(x.userLimits) &&
    validateLimits(x.userLimits as Partial<RelayLimits>) === null &&
    isTime(x.corruptRecoveredAt)
  );
}

const zeroUsage = (): UsageCounters => ({
  meteredUp: 0,
  meteredDown: 0,
  unmeteredUp: 0,
  unmeteredDown: 0,
  sosMetered: 0,
  sosReserveUsedBytes: 0,
});

export class RelayAccounting {
  private readonly storage: AccountingStorage;
  private readonly clock: AccountingClock;
  private readonly dayKeyOf: (ms: number) => string;
  private readonly key: string;
  private readonly appLimits: RelayLimits;
  private readonly consentVersion: string;
  private readonly persistEveryBytes: number;
  private readonly migrate: MigrationHook | undefined;
  private readonly maxPeers: number;

  private blob: Blob;
  private env: Environment | null = null;
  private writeFailed = false;
  private dirtyBytes = 0;
  private reservation: Reservation | null = null;
  private readonly personalPermits = new WeakSet<RelayPermit>();
  private readonly peers = new Map<string, Bucket>();
  private global: Bucket;
  private listeners = new Set<(s: RelayState) => void>();
  private lastSignature = '';

  constructor(opts: RelayAccountingOptions) {
    if (!opts || !opts.storage || typeof opts.storage.getItem !== 'function' || typeof opts.storage.setItem !== 'function') {
      throw new TypeError('storage with getItem and setItem is required');
    }
    if (typeof opts.consentVersion !== 'string' || opts.consentVersion === '') throw new TypeError('consentVersion is required');
    const appErr = validateLimits(opts.limits ?? {});
    if (appErr) throw new RangeError(appErr);
    this.storage = opts.storage;
    this.clock = opts.clock ?? { now: () => Date.now() };
    this.dayKeyOf = opts.dayKeyOf ?? localDayKey;
    this.key = opts.storageKey ?? DEFAULT_STORAGE_KEY;
    this.appLimits = { ...DEFAULT_LIMITS, ...(opts.limits ?? {}) };
    this.consentVersion = opts.consentVersion;
    this.persistEveryBytes = Math.max(0, opts.persistEveryBytes ?? 64 * 1024);
    this.migrate = opts.migrate;
    this.maxPeers = Math.max(1, opts.maxTrackedPeers ?? 512);
    const now = this.clock.now();
    this.global = { tokens: this.appLimits.globalBurstBytes, at: now };
    this.blob = this.load(now);
    this.global.tokens = this.limits().globalBurstBytes;
    this.rollover();
    this.lastSignature = this.signature();
  }

  // ---------------------------------------------------------------- persistence

  private freshBlob(now: number): Blob {
    return {
      v: ACCOUNTING_BLOB_VERSION,
      day: this.dayKeyOf(now),
      lastSeenMs: now,
      usage: zeroUsage(),
      consent: { given: false, version: null, givenAt: null, withdrawnAt: null },
      stopped: false,
      stoppedAt: null,
      userLimits: {},
      corruptRecoveredAt: null,
    };
  }

  private load(now: number): Blob {
    let raw: string | null | undefined;
    try {
      raw = this.storage.getItem(this.key);
    } catch {
      return this.recoverFromCorrupt(now, undefined);
    }
    if (raw === null || raw === undefined) {
      const b = this.freshBlob(now);
      this.blob = b;
      this.persist();
      return b;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return this.recoverFromCorrupt(now, raw);
    }
    if (!isObj(parsed)) return this.recoverFromCorrupt(now, raw);
    let cur: Record<string, unknown> | null = parsed;
    for (let guard = 0; cur && typeof cur.v === 'number' && cur.v < ACCOUNTING_BLOB_VERSION && guard < 64; guard++) {
      const from: number = cur.v;
      let next: Record<string, unknown> | null = null;
      try {
        next = from === 1 ? this.migrateV1(cur) : this.migrate?.(cur, from) ?? null;
      } catch {
        next = null;
      }
      if (!next || typeof next.v !== 'number' || next.v <= from) cur = null;
      else cur = next;
    }
    if (!cur || !validBlob(cur)) return this.recoverFromCorrupt(now, raw);
    const b: Blob = {
      v: ACCOUNTING_BLOB_VERSION,
      day: cur.day,
      lastSeenMs: cur.lastSeenMs,
      usage: { ...cur.usage },
      consent: { ...cur.consent },
      stopped: cur.stopped,
      stoppedAt: cur.stoppedAt,
      userLimits: { ...cur.userLimits },
      corruptRecoveredAt: cur.corruptRecoveredAt,
    };
    if (cur !== parsed) {
      this.blob = b;
      this.persist();
    }
    return b;
  }

  private migrateV1(blob: Record<string, unknown>): Record<string, unknown> | null {
    const { usage, userLimits } = blob;
    if (!validLegacyUsage(usage) || !isObj(userLimits) || validateLimits(userLimits) !== null) return null;
    const limits = { ...this.appLimits, ...userLimits } as RelayLimits;
    const meteredTotal = usage.meteredUp + usage.meteredDown;
    // V1 totals preserve byte counts but cannot tell when the ordinary allowance was crossed.
    const migrated: UsageCounters = {
      ...usage,
      sosReserveUsedBytes: Math.min(usage.sosMetered, Math.max(0, meteredTotal - limits.meteredDailyBytes)),
    };
    if (isCount(blob.corruptRecoveredAt)) {
      // V1 represented exhaustion in separate counters; carry that state into both new pools.
      migrated.meteredUp += Math.max(0, limits.meteredDailyBytes - meteredTotal) + limits.sosMeteredDailyBytes;
      migrated.sosMetered = Math.max(migrated.sosMetered, limits.sosMeteredDailyBytes);
      migrated.sosReserveUsedBytes = limits.sosMeteredDailyBytes;
    }
    return { ...blob, v: 2, usage: migrated };
  }

  /**
   * Fail closed: unreadable state means unknown consent, unknown Stop All and unknown usage. Volunteer forwarding stays
   * off until the user consents again, and today's metered allowance is treated as used up. Personal traffic is unaffected.
   */
  private recoverFromCorrupt(now: number, raw: string | undefined): Blob {
    if (raw !== undefined) {
      try {
        this.storage.setItem(this.key + '.corrupt', raw);
      } catch {
        /* diagnostics only */
      }
    }
    const b = this.freshBlob(now);
    const lim = this.appLimits;
    b.usage.meteredUp = lim.meteredDailyBytes + lim.sosMeteredDailyBytes;
    b.usage.sosMetered = lim.sosMeteredDailyBytes;
    b.usage.sosReserveUsedBytes = lim.sosMeteredDailyBytes;
    if (lim.unmeteredDailyBytes !== null) b.usage.unmeteredUp = lim.unmeteredDailyBytes;
    b.corruptRecoveredAt = now;
    this.blob = b;
    this.persist();
    return b;
  }

  private persist(): void {
    try {
      this.storage.setItem(this.key, JSON.stringify(this.blob));
      this.writeFailed = false;
      this.dirtyBytes = 0;
    } catch {
      this.writeFailed = true;
    }
  }

  /** Writes pending counters now (call when the app goes to the background). */
  flush(): void {
    this.persist();
    this.notify();
  }

  // ---------------------------------------------------------------- day boundary

  /**
   * Resets the counters when the local calendar day moves forward. A day key that moves back by less than 36 hours is
   * a westward time-zone change and keeps today's counters (no extra allowance); a larger jump back is a clock
   * correction and starts a fresh day, so a clock that was once wrong cannot freeze the allowance for years.
   */
  private rollover(): void {
    const now = this.clock.now();
    const day = this.dayKeyOf(now);
    const b = this.blob;
    let changed = false;
    if (day > b.day || (day < b.day && now < b.lastSeenMs - CLOCK_CORRECTION_MS)) {
      b.day = day;
      b.usage = zeroUsage();
      changed = true;
    }
    if (now > b.lastSeenMs || changed) b.lastSeenMs = now;
    if (changed) this.persist();
  }

  /** Re-evaluates the day boundary and notifies listeners; call from a timer (for example once a minute). */
  tick(): void {
    this.rollover();
    this.notify();
  }

  // ---------------------------------------------------------------- limits

  limits(): RelayLimits {
    return { ...this.appLimits, ...this.blob.userLimits, allowBelowMinBatteryWhileCharging: false };
  }

  /** Validates and applies user limits atomically (all or nothing); persists at once. Throws RangeError when invalid. */
  setLimits(patch: Partial<RelayLimits>): RelayLimits {
    const err = validateLimits(patch);
    if (err) throw new RangeError(err);
    this.rollover();
    this.blob.userLimits = { ...this.blob.userLimits, ...patch };
    this.persist();
    this.clampBuckets();
    this.notify();
    return this.limits();
  }

  /** Drops the user's limits and returns to the app defaults. */
  resetLimits(): RelayLimits {
    this.blob.userLimits = {};
    this.persist();
    this.clampBuckets();
    this.notify();
    return this.limits();
  }

  private clampBuckets(): void {
    const lim = this.limits();
    this.global.tokens = Math.min(this.global.tokens, lim.globalBurstBytes);
    for (const b of this.peers.values()) b.tokens = Math.min(b.tokens, lim.perPeerBurstBytes);
  }

  // ---------------------------------------------------------------- consent and Stop All

  consent(): ConsentState {
    return { ...this.blob.consent };
  }

  giveConsent(version: string = this.consentVersion): ConsentState {
    if (typeof version !== 'string' || version === '') throw new TypeError('consent version is required');
    this.rollover();
    this.blob.consent = { given: true, version, givenAt: this.clock.now(), withdrawnAt: null };
    this.blob.corruptRecoveredAt = null;
    this.persist();
    this.notify();
    return this.consent();
  }

  withdrawConsent(): ConsentState {
    this.rollover();
    this.blob.consent = { ...this.blob.consent, given: false, withdrawnAt: this.clock.now() };
    this.persist();
    this.notify();
    return this.consent();
  }

  /** Immediate Stop All Volunteer Relaying. Persists across restarts and day changes until resume(). */
  stopAll(): void {
    this.rollover();
    if (!this.blob.stopped) {
      this.blob.stopped = true;
      this.blob.stoppedAt = this.clock.now();
    }
    this.persist();
    this.notify();
  }

  /** Clears Stop All (only the user's explicit action should call this). Consent and the other limits still apply. */
  resume(): void {
    this.rollover();
    this.blob.stopped = false;
    this.blob.stoppedAt = null;
    this.persist();
    this.notify();
  }

  // ---------------------------------------------------------------- environment and decisions

  /** Latest network class and battery reading; call on every NetInfo or battery change. */
  setEnvironment(env: Environment): void {
    if (validEnv(env)) this.env = { netClass: env.netClass, batteryPct: env.batteryPct, charging: env.charging };
    else this.env = null;
    this.rollover();
    this.notify();
  }

  private consentReason(): PauseReason | null {
    const c = this.blob.consent;
    if (!c.given) return c.withdrawnAt !== null ? 'consent_withdrawn' : 'no_consent';
    if (c.version !== this.consentVersion) return 'consent_outdated';
    return null;
  }

  private meteredRemaining(lim: RelayLimits): number {
    const u = this.blob.usage;
    const ordinaryUsed = u.meteredUp + u.meteredDown - u.sosReserveUsedBytes;
    return Math.max(0, lim.meteredDailyBytes - ordinaryUsed);
  }

  private sosReserveRemaining(lim: RelayLimits): number {
    return Math.max(0, lim.sosMeteredDailyBytes - this.blob.usage.sosReserveUsedBytes);
  }

  /**
   * Environment-level gate for volunteer traffic. `bytes` is the frame size for a per-frame check, or 0 for the
   * pause state (paused when the allowance cannot cover one byte).
   */
  private gate(env: Environment | null, kind: VolunteerKind, bytes: number): PauseReason | 'sos_exempt' | null {
    if (this.blob.corruptRecoveredAt !== null && !this.blob.consent.given) return 'storage_corrupt';
    if (this.writeFailed) return 'storage_write_failed';
    const cr = this.consentReason();
    if (cr) return cr;
    if (this.blob.stopped) return 'stopped_by_user';
    if (!env || !validEnv(env)) return 'battery_unknown';
    const lim = this.limits();
    if (env.batteryPct < lim.minBatteryPct) return 'battery_low';
    if (isMetered(env.netClass)) {
      const remaining = this.meteredRemaining(lim);
      const required = Math.max(1, bytes);
      if (remaining >= required) return null;
      if (kind === 'volunteer') return 'allowance_exhausted';
      const overflow = required - remaining;
      return overflow <= this.sosReserveRemaining(lim) ? 'sos_exempt' : 'sos_cap_reached';
    } else if (lim.unmeteredDailyBytes !== null) {
      const u = this.blob.usage;
      const used = u.unmeteredUp + u.unmeteredDown;
      const over = used + Math.max(1, bytes) > lim.unmeteredDailyBytes;
      if (over) return 'unmetered_cap_reached';
    }
    return null;
  }

  canForward(req: ForwardRequest): Decision {
    if (req && req.kind === 'personal') return { allow: true, reason: 'personal' };
    if (!validRequest(req)) return { allow: false, reason: 'invalid_request' };
    const { netClass, batteryPct, charging, kind, bytes, peer } = req;
    this.env = { netClass, batteryPct, charging };
    this.rollover();
    this.notify();
    // A listener can update live state. Use the requested network for the byte policy.
    const env = this.env && { ...this.env, netClass };
    const g = this.gate(env, kind as VolunteerKind, bytes);
    if (g !== null && g !== 'sos_exempt') return { allow: false, reason: g };
    const lim = this.limits();
    const now = this.clock.now();
    const pb = this.peerBucket(peer ?? '', now);
    if (pb.tokens < Math.min(bytes, lim.perPeerBurstBytes)) return { allow: false, reason: 'peer_rate_limited' };
    refill(this.global, lim.globalBytesPerSec, lim.globalBurstBytes, now);
    if (this.global.tokens < Math.min(bytes, lim.globalBurstBytes)) return { allow: false, reason: 'global_rate_limited' };
    if (g === 'sos_exempt') return { allow: true, reason: 'volunteer_sos_allowance_exempt' };
    return { allow: true, reason: kind === 'volunteer_sos' ? 'volunteer_sos_ok' : 'volunteer_ok' };
  }

  /** Reserve one volunteer operation's combined upload and download bound until it settles or is released. */
  reserve(req: ForwardRequest): RelayPermit | null {
    const permit = {} as RelayPermit;
    if (req?.kind === 'personal') {
      this.personalPermits.add(permit);
      return permit;
    }
    if (this.reservation || !validRequest(req)) return null;
    const request = { ...req };
    this.reservation = { permit, netClass: request.netClass, kind: request.kind as VolunteerKind, peer: request.peer };
    let allowed = false;
    try {
      allowed = this.canForward(request).allow;
      return allowed ? permit : null;
    } finally {
      if (!allowed) this.reservation = null;
    }
  }

  /** Record actual bytes once and release the reservation, including after an abort or a transport error. */
  settle(permit: RelayPermit, actual: RelayActualBytes): boolean {
    if (!actual) return false;
    const { up, down } = actual;
    if (!Number.isSafeInteger(up) || up < 0 || !Number.isSafeInteger(down) || down < 0
      || !Number.isSafeInteger(up + down)) return false;
    if (this.personalPermits.delete(permit)) return true;
    const held = this.reservation;
    if (!held || held.permit === null || held.permit !== permit) return false;
    // Consume the permit before reporting state while keeping new admissions blocked.
    held.permit = null;
    try {
      this.recordUsage(up, down, held.netClass, held.kind, held.peer, true);
      return true;
    } finally {
      this.reservation = null;
    }
  }

  /** Release a permit when the operation transmitted and received zero bytes. */
  release(permit: RelayPermit): boolean {
    if (this.personalPermits.delete(permit)) return true;
    if (!this.reservation || this.reservation.permit === null || this.reservation.permit !== permit) return false;
    this.reservation = null;
    return true;
  }

  /**
   * Accounts bytes actually sent or received for volunteer forwarding. Personal traffic is ignored (returns false).
   * Volunteer bytes are always counted, even past a limit, so the display shows what was really used.
   */
  record(bytes: number, direction: Direction, netClass: NetClass, kind: TrafficKind, peer?: string): boolean {
    if (kind === 'personal') return false;
    if (!(kind === 'volunteer' || kind === 'volunteer_sos')) return false;
    if (!isCount(bytes) || !DIRECTIONS.includes(direction)) return false;
    this.recordUsage(direction === 'up' ? bytes : 0, direction === 'down' ? bytes : 0, netClass, kind, peer, false);
    return true;
  }

  private recordUsage(
    up: number, down: number, netClass: NetClass, kind: VolunteerKind, peer: string | undefined, persistNow: boolean,
  ): void {
    // isMetered treats anything other than known unmetered Wi-Fi as metered.
    const metered = isMetered(netClass);
    this.rollover();
    const u = this.blob.usage;
    const lim = this.limits();
    const bytes = up + down;
    let crossed = false;
    if (metered) {
      const remaining = this.meteredRemaining(lim);
      const reserveRemaining = this.sosReserveRemaining(lim);
      const overflow = kind === 'volunteer_sos' ? Math.max(0, bytes - remaining) : 0;
      u.meteredUp += up;
      u.meteredDown += down;
      if (kind === 'volunteer_sos') {
        u.sosMetered += bytes;
        u.sosReserveUsedBytes += overflow;
      }
      crossed = (remaining > 0 && bytes >= remaining) || (reserveRemaining > 0 && overflow >= reserveRemaining);
    } else {
      u.unmeteredUp += up;
      u.unmeteredDown += down;
    }
    const now = this.clock.now();
    const pb = this.peerBucket(peer ?? '', now);
    pb.tokens -= bytes;
    refill(this.global, lim.globalBytesPerSec, lim.globalBurstBytes, now);
    this.global.tokens -= bytes;
    this.dirtyBytes += bytes;
    if (persistNow || crossed || this.dirtyBytes >= this.persistEveryBytes) this.persist();
    this.notify();
  }

  private peerBucket(peer: string, now: number): Bucket {
    const lim = this.limits();
    let b = this.peers.get(peer);
    if (b) this.peers.delete(peer);
    else b = { tokens: lim.perPeerBurstBytes, at: now };
    refill(b, lim.perPeerBytesPerSec, lim.perPeerBurstBytes, now);
    this.peers.set(peer, b);
    // Evict the least recently used peer. An evicted peer comes back with a full bucket, which the global cap bounds.
    while (this.peers.size > this.maxPeers) {
      const oldest = this.peers.keys().next().value as string;
      this.peers.delete(oldest);
    }
    return b;
  }

  // ---------------------------------------------------------------- display

  usage(): Usage {
    this.rollover();
    const u = this.blob.usage;
    return {
      day: this.blob.day,
      metered: { up: u.meteredUp, down: u.meteredDown, total: u.meteredUp + u.meteredDown },
      unmetered: { up: u.unmeteredUp, down: u.unmeteredDown, total: u.unmeteredUp + u.unmeteredDown },
      sosMetered: u.sosMetered,
    };
  }

  state(): RelayState {
    this.rollover();
    const u = this.blob.usage;
    const lim = this.limits();
    const metered = u.meteredUp + u.meteredDown;
    const unmetered = u.unmeteredUp + u.unmeteredDown;
    const v = this.gate(this.env, 'volunteer', 0);
    const s = this.gate(this.env, 'volunteer_sos', 0);
    const pausedReason = v === 'sos_exempt' ? null : v;
    const sosPausedReason = s === 'sos_exempt' ? null : s;
    return {
      day: this.blob.day,
      meteredUsedBytes: metered,
      meteredLimitBytes: lim.meteredDailyBytes,
      meteredRemainingBytes: this.meteredRemaining(lim),
      unmeteredUsedBytes: unmetered,
      unmeteredLimitBytes: lim.unmeteredDailyBytes,
      unmeteredRemainingBytes: lim.unmeteredDailyBytes === null ? null : Math.max(0, lim.unmeteredDailyBytes - unmetered),
      sosMeteredUsedBytes: u.sosMetered,
      sosMeteredLimitBytes: lim.sosMeteredDailyBytes,
      sosReserveUsedBytes: u.sosReserveUsedBytes,
      sosReserveLimitBytes: lim.sosMeteredDailyBytes,
      sosReserveRemainingBytes: this.sosReserveRemaining(lim),
      consent: this.consent(),
      consentRequiredVersion: this.consentVersion,
      stopped: this.blob.stopped,
      stoppedAt: this.blob.stoppedAt,
      environment: this.env ? { ...this.env } : null,
      volunteerActive: pausedReason === null,
      pausedReason,
      sosActive: sosPausedReason === null,
      sosPausedReason,
      storageStatus: this.writeFailed ? 'write_failed' : this.blob.corruptRecoveredAt !== null ? 'recovered_from_corrupt' : 'ok',
      limits: lim,
    };
  }

  /**
   * Called with the new state whenever volunteer or SOS forwarding pauses or resumes, or the day changes (for
   * example the allowance runs out, the phone joins unmetered Wi-Fi, or the daily reset passes). Returns unsubscribe.
   */
  subscribe(listener: (s: RelayState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private signature(): string {
    const v = this.gate(this.env, 'volunteer', 0);
    const s = this.gate(this.env, 'volunteer_sos', 0);
    return `${this.blob.day}|${v === 'sos_exempt' ? '' : v}|${s === 'sos_exempt' ? '' : s}`;
  }

  private notify(): void {
    const sig = this.signature();
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;
    if (this.listeners.size === 0) return;
    const st = this.state();
    for (const l of this.listeners) {
      try {
        l(st);
      } catch {
        /* a failing listener must not break accounting */
      }
    }
  }
}

function refill(b: Bucket, rate: number, burst: number, now: number): void {
  if (now > b.at) {
    b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * rate);
    b.at = now;
  } else {
    b.tokens = Math.min(burst, b.tokens);
  }
}

function validEnv(env: unknown): env is Environment {
  return (
    isObj(env) &&
    NET_CLASSES.includes(env.netClass as NetClass) &&
    typeof env.batteryPct === 'number' &&
    Number.isFinite(env.batteryPct) &&
    env.batteryPct >= 0 &&
    env.batteryPct <= 100 &&
    typeof env.charging === 'boolean'
  );
}

function validRequest(req: unknown): req is ForwardRequest {
  return (
    isObj(req) &&
    isCount(req.bytes) &&
    Number.isInteger(req.bytes) &&
    DIRECTIONS.includes(req.direction as Direction) &&
    TRAFFIC_KINDS.includes(req.kind as TrafficKind) &&
    (req.peer === undefined || typeof req.peer === 'string') &&
    NET_CLASSES.includes(req.netClass as NetClass) &&
    typeof req.charging === 'boolean' &&
    typeof req.batteryPct === 'number'
  );
}

export function createRelayAccounting(opts: RelayAccountingOptions): RelayAccounting {
  return new RelayAccounting(opts);
}
