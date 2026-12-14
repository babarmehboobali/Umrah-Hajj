/**
 * Provider adapters. The mesh node and the direct-session layer talk to "the internet side" through two narrow
 * interfaces; who stands behind them (the Cloudflare hub, the same hub code on an Oracle VM, another VPS, a
 * community-run server) is configuration, taken from the signed bootstrap document.
 */
import type { HubHealth, IceServer } from './hubclient';
import type { BridgePort, UplinkResult } from './node';

export type ProviderKind = 'cloudflare' | 'oracle' | 'vps' | 'community';

export interface ProviderAdapter extends BridgePort {
  readonly name: string;
  health(): HubHealth;
  ice(need: 'stun' | 'relay', purpose: 'call' | 'data', exclude?: string[]): Promise<{ iceServers: IceServer[]; relay: { granted: boolean; provider?: string; reason?: string; ttlS?: number } } | null>;
  tick(): Promise<void>;
  stop(): void;
}

export interface ProviderEntry {
  adapter: ProviderAdapter;
  kind: ProviderKind;
  /** Lower is tried first when health is equal. */
  priority: number;
  enabled: boolean;
}

const RESULT_RANK: Record<UplinkResult, number> = { accepted: 5, pushed: 5, duplicate: 4, rejected: 3, quota: 2, unavailable: 1 };

/**
 * Several hubs behind one port. Receiving happens on every enabled provider (each keeps its own socket), sending
 * goes to the healthiest one first and falls over to the next. With a single provider it behaves exactly like it.
 */
export class HubSet implements BridgePort {
  private readonly entries: ProviderEntry[];
  private readonly now: () => number;
  attempts: Array<{ provider: string; result: UplinkResult }> = [];

  constructor(entries: ProviderEntry[], now: () => number) {
    this.entries = entries.slice().sort((a, b) => a.priority - b.priority);
    this.now = now;
  }

  providers(): ProviderEntry[] {
    return this.entries.slice();
  }

  setEnabled(name: string, enabled: boolean): void {
    for (const e of this.entries) if (e.adapter.name === name) e.enabled = enabled;
  }

  private order(): ProviderEntry[] {
    const t = this.now();
    const rank = (e: ProviderEntry): number => {
      const h = e.adapter.health();
      if (!e.adapter.state().online) return 3;
      if (h.quotaLimitedUntilMs > t) return 2;
      return h.circuit === 'closed' ? 0 : 1;
    };
    return this.entries.filter((e) => e.enabled).sort((a, b) => rank(a) - rank(b) || a.priority - b.priority);
  }

  state(): { online: boolean } {
    return { online: this.entries.some((e) => e.enabled && e.adapter.state().online) };
  }

  async uplink(dstTag: string, raw: Uint8Array, foreign: boolean): Promise<UplinkResult> {
    let best: UplinkResult = 'unavailable';
    for (const e of this.order()) {
      if (!e.adapter.state().online) continue;
      const r = await e.adapter.uplink(dstTag, raw, foreign);
      this.attempts.push({ provider: e.adapter.name, result: r });
      if (this.attempts.length > 200) this.attempts.shift();
      if (r === 'accepted' || r === 'pushed' || r === 'duplicate') return r;
      if (r === 'rejected') return r; // the packet itself is wrong: another hub would say the same
      if (RESULT_RANK[r] > RESULT_RANK[best]) best = r;
    }
    return best;
  }

  async fetchDelegated(delegation: Uint8Array, prove: (message: Uint8Array) => Uint8Array): Promise<Uint8Array[]> {
    const seen = new Set<string>();
    const out: Uint8Array[] = [];
    for (const e of this.order()) {
      if (!e.adapter.state().online || !e.adapter.fetchDelegated) continue;
      let got: Uint8Array[] = [];
      try {
        got = await e.adapter.fetchDelegated(delegation, prove);
      } catch {
        continue;
      }
      for (const p of got) {
        const k = Array.from(p.subarray(0, 40), (b) => b.toString(16).padStart(2, '0')).join('');
        if (!seen.has(k)) {
          seen.add(k);
          out.push(p);
        }
      }
    }
    return out;
  }

  /** ICE servers from the first provider that answers; a relay credential from whichever provider grants one. */
  async ice(need: 'stun' | 'relay', purpose: 'call' | 'data'): Promise<{ servers: IceServer[]; relayProvider: string | null; reasons: string[] }> {
    const servers: IceServer[] = [];
    const reasons: string[] = [];
    let relayProvider: string | null = null;
    for (const e of this.order()) {
      if (!e.adapter.state().online) continue;
      const r = await e.adapter.ice(relayProvider ? 'stun' : need, purpose);
      if (!r) {
        reasons.push(`${e.adapter.name}:unreachable`);
        continue;
      }
      for (const s of r.iceServers) {
        if (s.username) {
          if (!relayProvider) {
            servers.push(s);
            relayProvider = r.relay.provider ?? e.adapter.name;
          }
        } else if (!servers.some((x) => !x.username && x.urls.join() === s.urls.join())) {
          servers.push(s);
        }
      }
      if (need === 'relay' && !r.relay.granted && r.relay.reason) reasons.push(`${e.adapter.name}:${r.relay.reason}`);
      if (need === 'stun' || relayProvider) break;
    }
    return { servers, relayProvider, reasons };
  }

  async tick(): Promise<void> {
    await Promise.all(this.entries.filter((e) => e.enabled).map((e) => e.adapter.tick().catch(() => undefined)));
  }

  stop(): void {
    for (const e of this.entries) e.adapter.stop();
  }
}
