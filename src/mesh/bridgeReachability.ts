/**
 * Stage 1 D5 (design note from the two-emulator run): the bridge went to "no internet" whenever Android dropped
 * VALIDATED (isInternetReachable === false), even when the bridge host itself answered. On the emulators the DNS proxy
 * stopped replying for an hour; 10.0.2.2:8787 was reachable by IP the whole time, but both apps showed
 * "Internet bridge: no internet" and "WebSocket: OFF". A captive portal or a blocked connectivity check does the same
 * on real networks.
 *
 * Now: connected but "not reachable" first probes the bridge's own GET /v1/health (no credentials, no body). A reply
 * means online; no reply means offline, and the probe is repeated with back-off (5 s, 15 s, 30 s, 1 min, 2 min, then
 * every 5 min) while the network state stays the same. Any new network state cancels the pending probe. Only used
 * where the bridge is permitted (QA device builds); release builds keep the bridge held and probe nothing.
 */
import type { BridgeNetworkType } from './InternetBridge';

export interface NetStateLike {
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
  /** 'WIFI' | 'ETHERNET' | 'CELLULAR' | 'NONE' | 'UNKNOWN' | anything else (expo-network NetworkStateType values). */
  type?: string | null;
}

export const PROBE_BACKOFF_MS = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000] as const;
export const PROBE_TIMEOUT_MS = 5_000;

export function networkTypeOf(state: NetStateLike): BridgeNetworkType {
  switch (String(state.type ?? '').toUpperCase()) {
    case 'WIFI':
    case 'ETHERNET':
      return 'wifi';
    case 'CELLULAR':
      return 'cellular';
    case 'NONE':
    case 'UNKNOWN':
    case '':
      return 'none';
    default:
      return 'other';
  }
}

/** What the OS says, before any probe. `suspect`: connected, but the OS says the internet is not reachable. */
export function classifyNetwork(state: NetStateLike): { online: boolean; type: BridgeNetworkType; suspect: boolean } {
  const type = networkTypeOf(state);
  if (!state.isConnected || type === 'none') return { online: false, type: 'none', suspect: false };
  if (state.isInternetReachable === false) return { online: false, type, suspect: true };
  return { online: true, type, suspect: false };
}

export interface ReachabilityDeps {
  /** true when the bridge answered its health check. */
  probe: () => Promise<boolean>;
  apply: (online: boolean, type: BridgeNetworkType) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

export class BridgeReachability {
  private generation = 0;
  private timer: unknown = null;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;

  constructor(private readonly deps: ReachabilityDeps) {
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  /** Feed every network state change here. */
  onNetworkState(state: NetStateLike): void {
    this.cancel();
    const gen = ++this.generation;
    const c = classifyNetwork(state);
    if (!c.suspect) {
      this.deps.apply(c.online, c.type);
      return;
    }
    void this.attempt(gen, c.type, 0);
  }

  stop(): void {
    this.cancel();
    this.generation++;
  }

  private cancel(): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }

  private async attempt(gen: number, type: BridgeNetworkType, failures: number): Promise<void> {
    let ok = false;
    try {
      ok = await this.deps.probe();
    } catch {
      ok = false;
    }
    if (gen !== this.generation) return; // a newer network state took over
    this.deps.apply(ok, ok ? type : 'none');
    if (ok) return;
    const delay = PROBE_BACKOFF_MS[Math.min(failures, PROBE_BACKOFF_MS.length - 1)]!;
    this.timer = this.setTimer(() => {
      this.timer = null;
      if (gen === this.generation) void this.attempt(gen, type, failures + 1);
    }, delay);
  }
}

/** GET <baseUrl>/v1/health with a timeout. Unauthenticated and body-less: it only shows the host answers. */
export async function probeBridgeHealth(baseUrl: string, fetchFn: typeof fetch, timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(`${baseUrl}/v1/health`, { method: 'GET', ...(ctrl ? { signal: ctrl.signal } : {}) });
    return Boolean(res && res.ok);
  } catch {
    return false;
  } finally {
    if (t) clearTimeout(t);
  }
}
