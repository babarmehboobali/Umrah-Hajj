/**
 * InteropGateway — the translation gateway that sits beside our relay. Pure logic (no RN imports); the transport
 * layer feeds it raw foreign frames and tunnel bodies and writes back whatever it returns.
 *
 * Safety rules enforced here (see docs/interop/INTEROP_DESIGN.md §5):
 *  1. Feature flag: when off, every entry point is a no-op.
 *  2. Only PUBLIC foreign traffic is handled; our group/private frames never reach this class.
 *  3. Dedup by the foreign packet id across BOTH directions (LRU, 5 min) → no echo between radio and tunnel.
 *  4. Loop prevention: a tunnel body lists the gateways that already injected it; we never inject twice, never
 *     tunnel what we injected, and hl (foreign hops left) only ever decreases.
 *  5. Rate limits: per foreign sender and global token buckets, separate (tighter) budget for announces.
 *  6. Every foreign message is labelled (network + verified flag) for the UI's separate public room.
 */
import type { AdapterEvent, ForeignMeshAdapter, ForeignPublicMessage, ForeignTunnelBody } from './types';
import { isForeignTunnelBody } from './types';
import { InteropFlags, bitchatActive } from './flags';

export const DEDUP_MAX = 2000;
export const DEDUP_TTL_MS = 5 * 60_000;
export const MAX_GATEWAYS_PER_TUNNEL = 8;

export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(private readonly capacity: number, private readonly perMinute: number, now: number) {
    this.tokens = capacity;
    this.last = now;
  }
  take(now: number): boolean {
    const dt = Math.max(0, now - this.last);
    this.last = now;
    this.tokens = Math.min(this.capacity, this.tokens + (dt * this.perMinute) / 60_000);
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

export interface RateLimits {
  perSenderMsgsPerMin: number;
  perSenderBurst: number;
  globalMsgsPerMin: number;
  globalBurst: number;
  perSenderAnnouncesPerMin: number;
  maxTrackedSenders: number;
}

export const DEFAULT_RATE_LIMITS: RateLimits = {
  perSenderMsgsPerMin: 6,
  perSenderBurst: 3,
  globalMsgsPerMin: 40,
  globalBurst: 10,
  perSenderAnnouncesPerMin: 2,
  maxTrackedSenders: 500,
};

export interface UiForeignMessage extends ForeignPublicMessage {
  label: string;
  /** 'radio' = heard directly; 'tunnel' = carried to us by our own mesh from a far gateway */
  via: 'radio' | 'tunnel';
}

export interface RadioResult {
  ui: UiForeignMessage[];
  /** bodies to send on our mesh channel 'interop' (inside our normal sealed envelope) */
  tunnel: ForeignTunnelBody[];
  /** 1.1.2 / 11.6.0: foreign peers heard (announce), for People nearby — labelled, never auto-friended. */
  peers?: ForeignPeerSeen[];
  /** 1.1.2 / 11.6.0: frames to re-broadcast on the foreign radio (store-and-relay, TTL decremented, deduped). */
  relay?: Uint8Array[];
}

export interface ForeignPeerSeen {
  network: string;
  senderId: string;
  nick: string;
  via: 'radio' | 'tunnel';
}

/** Re-broadcast budget for relaying foreign packets on their own radio (frames per minute, burst). */
export const RELAY_PER_MIN = 60;
export const RELAY_BURST = 10;

export interface TunnelResult {
  ui: UiForeignMessage[];
  /** foreign peers carried to us by our mesh (announce tunnels) */
  peers?: ForeignPeerSeen[];
  /** frames to write to the foreign radio */
  frames: Uint8Array[];
  /** the body to keep relaying on our mesh (with us added to gw), or null to stop */
  forward: ForeignTunnelBody | null;
}

const EMPTY_RADIO: RadioResult = { ui: [], tunnel: [] };

export class InteropGateway {
  private seen = new Map<string, number>();
  private injected = new Set<string>();
  private senderBuckets = new Map<string, TokenBucket>();
  private announceBuckets = new Map<string, TokenBucket>();
  private global: TokenBucket;
  private relayBucket: TokenBucket;

  constructor(
    private readonly adapter: ForeignMeshAdapter & { ingestTunnel(b: ForeignTunnelBody, now: number): AdapterEvent[] },
    private readonly selfMemberId: number,
    private flags: InteropFlags,
    private readonly limits: RateLimits = DEFAULT_RATE_LIMITS,
    now = Date.now(),
  ) {
    this.global = new TokenBucket(limits.globalBurst, limits.globalMsgsPerMin, now);
    this.relayBucket = new TokenBucket(RELAY_BURST, RELAY_PER_MIN, now);
  }

  /** Relay a foreign packet on its own radio: only with the relay (tunnel) switch on, hop budget left, within budget. */
  private relayFrames(t: ForeignTunnelBody | null, now: number): Uint8Array[] {
    if (!t || !this.flags.bitchat.tunnel || t.hl < 1) return [];
    if (!this.relayBucket.take(now)) return [];
    return this.adapter.reemit(t, now) ?? [];
  }

  setFlags(f: InteropFlags): void {
    this.flags = f;
  }

  private get active(): boolean {
    return this.adapter.network === 'bitchat' && bitchatActive(this.flags);
  }

  /** true if new (and records it) */
  private markSeen(id: string, now: number): boolean {
    for (const [k, t] of this.seen) {
      if (now - t <= DEDUP_TTL_MS && this.seen.size <= DEDUP_MAX) break;
      this.seen.delete(k);
    }
    if (this.seen.has(id)) return false;
    this.seen.set(id, now);
    return true;
  }

  private bucket(map: Map<string, TokenBucket>, key: string, cap: number, rate: number, now: number): TokenBucket {
    let b = map.get(key);
    if (!b) {
      if (map.size >= this.limits.maxTrackedSenders) {
        const first = map.keys().next().value;
        if (first !== undefined) map.delete(first);
      }
      b = new TokenBucket(cap, rate, now);
      map.set(key, b);
    }
    return b;
  }

  private allowMessage(sender: string, now: number): boolean {
    const b = this.bucket(this.senderBuckets, sender, this.limits.perSenderBurst, this.limits.perSenderMsgsPerMin, now);
    return b.take(now) && this.global.take(now);
  }

  private allowAnnounce(sender: string, now: number): boolean {
    return this.bucket(this.announceBuckets, sender, 1, this.limits.perSenderAnnouncesPerMin, now).take(now);
  }

  private label(m: ForeignPublicMessage, via: 'radio' | 'tunnel'): UiForeignMessage {
    return { ...m, label: this.adapter.label, via };
  }

  /** Raw bytes from the foreign GATT characteristic. */
  onRadioFrame(raw: Uint8Array, now: number): RadioResult {
    if (!this.active) return EMPTY_RADIO;
    const out: RadioResult = { ui: [], tunnel: [], peers: [], relay: [] };
    for (const ev of this.adapter.ingest(raw, now)) {
      if (ev.kind === 'message') {
        if (!this.markSeen(ev.msg.foreignId, now)) continue;
        if (!this.allowMessage(ev.msg.senderId, now)) continue;
        if (this.flags.bitchat.showInbound) out.ui.push(this.label(ev.msg, 'radio'));
        if (this.flags.bitchat.tunnel && ev.tunnel) out.tunnel.push(ev.tunnel);
        out.relay!.push(...this.relayFrames(ev.tunnel, now));
      } else if (ev.kind === 'peer') {
        if (ev.tunnel && !this.markSeen(ev.tunnel.fid, now)) continue;
        if (!this.allowAnnounce(ev.senderId, now)) continue;
        out.peers!.push({ network: ev.network, senderId: ev.senderId, nick: ev.nick, via: 'radio' });
        if (!ev.tunnel || !this.flags.bitchat.tunnel) continue;
        out.tunnel.push(ev.tunnel);
        out.relay!.push(...this.relayFrames(ev.tunnel, now));
      }
    }
    if (!out.peers!.length) delete out.peers;
    if (!out.relay!.length) delete out.relay;
    return out;
  }

  /** A body received on our mesh channel 'interop'. */
  onTunnel(body: unknown, now: number): TunnelResult {
    const none: TunnelResult = { ui: [], frames: [], forward: null };
    if (!this.active || !this.flags.bitchat.tunnel || !isForeignTunnelBody(body)) return none;
    if (body.gw.includes(this.selfMemberId) || this.injected.has(body.fid)) return none; // loop
    if (!this.markSeen(body.fid, now)) return none; // already heard on radio or via another path
    const res: TunnelResult = { ui: [], frames: [], forward: null };
    for (const ev of this.adapter.ingestTunnel(body, now)) {
      if (ev.kind === 'message') {
        if (!this.allowMessage(ev.msg.senderId, now)) return none;
        if (this.flags.bitchat.showInbound) res.ui.push(this.label(ev.msg, 'tunnel'));
      } else if (ev.kind === 'peer') {
        if (!this.allowAnnounce(ev.senderId, now)) return none;
        (res.peers ??= []).push({ network: ev.network, senderId: ev.senderId, nick: ev.nick, via: 'tunnel' });
      } else return none;
    }
    const frames = this.adapter.reemit(body, now);
    if (frames && frames.length) {
      res.frames = frames;
      this.injected.add(body.fid);
      if (this.injected.size > DEDUP_MAX) {
        const first = this.injected.values().next().value;
        if (first !== undefined) this.injected.delete(first);
      }
    }
    if (body.gw.length < MAX_GATEWAYS_PER_TUNNEL) {
      res.forward = { ...body, gw: frames && frames.length ? [...body.gw, this.selfMemberId] : body.gw };
    }
    return res;
  }

  /** Explicit user action only ("Post to nearby public chat"). Never called with group/private content. */
  postPublic(text: string, now: number): { frames: Uint8Array[]; tunnel: ForeignTunnelBody | null } | null {
    if (!this.active || !this.flags.bitchat.allowUserPosts) return null;
    const built = this.adapter.buildPublicMessage(text, now);
    if (!built) return null;
    this.markSeen(built.tunnel.fid, now);
    this.injected.add(built.tunnel.fid);
    const tunnel = this.flags.bitchat.tunnel ? { ...built.tunnel, gw: [this.selfMemberId] } : null;
    return { frames: built.frames, tunnel };
  }
}
