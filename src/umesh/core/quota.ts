/**
 * MeshQuota (device side) — keeps this device's use of shared, limited infrastructure inside configured budgets,
 * with zero cost as the default mode. The hub enforces its own budgets independently (cloudflare/…/quota.js); this
 * is the client half: it stops asking before the hub has to refuse, and it protects relay capacity for calls.
 */
import { utcDay } from './identity';
import { utcMonth } from './participation';

export interface ProviderBudget {
  /** Relayed (TURN) bytes this device may use through this provider. 0 = never use its relay. */
  relayBytesPerDay: number;
  relayBytesPerMonth: number;
  /** Bytes this device may put into the provider's mailbox / file store per day. */
  storedBytesPerDay: number;
}

export interface QuotaPolicy {
  /** Zero-cost-first: only providers with costClass ≤ this may be used automatically (0 = radio/direct, 1 = free allowances). */
  maxAutomaticCostClass: 0 | 1 | 2;
  /** Share of every relay budget kept for calls and control traffic; file data may only use the rest. */
  relayReserveForCalls: number;
  /** Largest file that may ever be sent through a relay (bigger ones wait for a direct path or use the file store). */
  relayFileMaxBytes: number;
  warnAt: number[];
}

export const DEFAULT_QUOTA_POLICY: Readonly<QuotaPolicy> = Object.freeze({
  maxAutomaticCostClass: 1,
  relayReserveForCalls: 0.5,
  relayFileMaxBytes: 5 * 1024 * 1024,
  warnAt: [0.6, 0.8, 0.95],
});

export const DEFAULT_PROVIDER_BUDGET: Readonly<ProviderBudget> = Object.freeze({
  relayBytesPerDay: 100 * 1024 * 1024,
  relayBytesPerMonth: 1024 * 1024 * 1024,
  storedBytesPerDay: 20 * 1024 * 1024,
});

export type QuotaDecision = { allow: true } | { allow: false; reason: 'provider_unknown' | 'cost_class' | 'daily_budget' | 'monthly_budget' | 'reserved_for_calls' | 'file_too_large_for_relay' | 'breaker_open' };

interface Usage {
  day: number;
  month: number;
  relayDay: number;
  relayMonth: number;
  storedDay: number;
  reserved: number;
  breakerUntil: number;
  warned: number;
}

export interface QuotaSnapshot {
  v: 1;
  providers: Record<string, Usage>;
}

export class DeviceQuota {
  private readonly now: () => number;
  private readonly policy: QuotaPolicy;
  private budgets = new Map<string, { budget: ProviderBudget; costClass: 0 | 1 | 2 }>();
  private usage = new Map<string, Usage>();
  private readonly onWarning: ((provider: string, fraction: number) => void) | null;

  constructor(now: () => number, policy: Partial<QuotaPolicy> = {}, onWarning?: (provider: string, fraction: number) => void) {
    this.now = now;
    this.policy = { ...DEFAULT_QUOTA_POLICY, ...policy };
    this.onWarning = onWarning ?? null;
  }

  setProvider(name: string, costClass: 0 | 1 | 2, budget: Partial<ProviderBudget> = {}): void {
    this.budgets.set(name, { budget: { ...DEFAULT_PROVIDER_BUDGET, ...budget }, costClass });
  }

  private u(name: string): Usage {
    const t = this.now();
    let x = this.usage.get(name);
    if (!x) {
      x = { day: utcDay(t), month: utcMonth(t), relayDay: 0, relayMonth: 0, storedDay: 0, reserved: 0, breakerUntil: 0, warned: 0 };
      this.usage.set(name, x);
    }
    if (x.day !== utcDay(t)) {
      x.day = utcDay(t);
      x.relayDay = 0;
      x.storedDay = 0;
      x.warned = 0;
    }
    if (x.month !== utcMonth(t)) {
      x.month = utcMonth(t);
      x.relayMonth = 0;
    }
    return x;
  }

  /** May `bytes` be relayed through `provider` for this purpose? Calls may use the whole budget, files only the unreserved part. */
  mayRelay(provider: string, purpose: 'call' | 'file' | 'control', bytes: number): QuotaDecision {
    const b = this.budgets.get(provider);
    if (!b) return { allow: false, reason: 'provider_unknown' };
    if (b.costClass > this.policy.maxAutomaticCostClass) return { allow: false, reason: 'cost_class' };
    const x = this.u(provider);
    if (this.now() < x.breakerUntil) return { allow: false, reason: 'breaker_open' };
    if (purpose === 'file' && bytes > this.policy.relayFileMaxBytes) return { allow: false, reason: 'file_too_large_for_relay' };
    const share = purpose === 'file' ? 1 - this.policy.relayReserveForCalls : 1;
    const committedDay = x.relayDay + x.reserved;
    const committedMonth = x.relayMonth + x.reserved;
    if (committedDay + bytes > b.budget.relayBytesPerDay * share) return { allow: false, reason: purpose === 'file' && committedDay + bytes <= b.budget.relayBytesPerDay ? 'reserved_for_calls' : 'daily_budget' };
    if (committedMonth + bytes > b.budget.relayBytesPerMonth * share) return { allow: false, reason: purpose === 'file' && committedMonth + bytes <= b.budget.relayBytesPerMonth ? 'reserved_for_calls' : 'monthly_budget' };
    return { allow: true };
  }

  /** Sets capacity aside for a call that is about to start; returns a function that releases what was not used. */
  reserve(provider: string, bytes: number): (() => void) | null {
    if (!this.mayRelay(provider, 'call', bytes).allow) return null;
    const x = this.u(provider);
    x.reserved += bytes;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      x.reserved = Math.max(0, x.reserved - bytes);
    };
  }

  /** Counted when the bytes are sent, whatever the far end later confirms (providers report late, if at all). */
  noteRelayBytes(provider: string, bytes: number): void {
    const b = this.budgets.get(provider);
    if (!b) return;
    const x = this.u(provider);
    x.relayDay += bytes;
    x.relayMonth += bytes;
    const frac = Math.max(x.relayDay / Math.max(1, b.budget.relayBytesPerDay), x.relayMonth / Math.max(1, b.budget.relayBytesPerMonth));
    const steps = this.policy.warnAt.filter((w) => frac >= w).length;
    if (steps > x.warned) {
      x.warned = steps;
      if (this.onWarning) this.onWarning(provider, frac);
    }
  }

  mayStore(provider: string, bytes: number): QuotaDecision {
    const b = this.budgets.get(provider);
    if (!b) return { allow: false, reason: 'provider_unknown' };
    if (b.costClass > this.policy.maxAutomaticCostClass) return { allow: false, reason: 'cost_class' };
    const x = this.u(provider);
    if (this.now() < x.breakerUntil) return { allow: false, reason: 'breaker_open' };
    if (x.storedDay + bytes > b.budget.storedBytesPerDay) return { allow: false, reason: 'daily_budget' };
    return { allow: true };
  }

  noteStoredBytes(provider: string, bytes: number): void {
    if (this.budgets.has(provider)) this.u(provider).storedDay += bytes;
  }

  /** The provider said it is out of budget: stop asking until then. */
  tripBreaker(provider: string, untilMs: number): void {
    if (this.budgets.has(provider)) this.u(provider).breakerUntil = Math.max(this.u(provider).breakerUntil, untilMs);
  }

  remaining(provider: string): number {
    const b = this.budgets.get(provider);
    if (!b) return 0;
    const x = this.u(provider);
    if (this.now() < x.breakerUntil) return 0;
    const day = 1 - (x.relayDay + x.reserved) / Math.max(1, b.budget.relayBytesPerDay);
    const month = 1 - (x.relayMonth + x.reserved) / Math.max(1, b.budget.relayBytesPerMonth);
    return Math.max(0, Math.min(1, day, month));
  }

  snapshot(): QuotaSnapshot {
    const providers: Record<string, Usage> = {};
    for (const name of this.budgets.keys()) providers[name] = { ...this.u(name), reserved: 0 };
    return { v: 1, providers };
  }

  /** Restores usage after a restart; never downwards, so a restart cannot refund a budget. */
  restore(raw: unknown): void {
    const s = raw as Partial<QuotaSnapshot> | null;
    if (!s || s.v !== 1 || !s.providers || typeof s.providers !== 'object') return;
    const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
    for (const [name, saved] of Object.entries(s.providers)) {
      if (!this.budgets.has(name) || !saved) continue;
      const x = this.u(name);
      if (saved.day === x.day) {
        x.relayDay = Math.max(x.relayDay, num(saved.relayDay));
        x.storedDay = Math.max(x.storedDay, num(saved.storedDay));
      }
      if (saved.month === x.month) x.relayMonth = Math.max(x.relayMonth, num(saved.relayMonth));
      x.breakerUntil = Math.max(x.breakerUntil, num(saved.breakerUntil));
    }
  }
}
