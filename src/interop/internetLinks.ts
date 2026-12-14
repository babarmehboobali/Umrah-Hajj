/**
 * v11.5.0 — public INTERNET links (Nostr relays phone-direct; Telegram/Matrix/Delta Chat/Briar via OUR OWN Worker).
 *
 * PUBLIC ONLY. The only thing that ever leaves the phone here is a public post the user typed on the Linked networks
 * screen and pressed "Post publicly" for. Group chats, direct messages, SOS, location and profile data are never sent
 * (the Worker also refuses every mirror except "public"). The poster is an anonymous per-install nick, not the profile
 * name.
 *
 * Availability is honest and config-driven:
 *  - Nostr is available when the user's switch is on and at least one relay connection is open.
 *  - A Worker-bridged network is available only when GET /v1/links/status says it is live (its account/secret is set
 *    AND the owner enabled it after a verified round-trip). Otherwise it stays "Not available yet", and it can switch on
 *    later server-side without an app update.
 */
import { noteLinkedPeer } from '@/features/nearby/linkedFeed';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { LINKS_CONFIG } from '@/config/links';
import { getLinksBridgeConfig, type MeshBridgeConfig } from '@/config/bridge';
import { signBridgeRequest } from '@/mesh/InternetBridge';
import { useAppStore } from '@/store/useAppStore';
import { sanitizeForeignText, MAX_PUBLIC_TEXT_CHARS } from './bitchat/adapter';
import { buildLinkSend, type BridgeNetwork, type LinkInbound, type LinkOutbound } from './bridge/linkProtocol';
import { useForeignContactsStore } from './contacts/foreignContacts';
import { networkActive, type InteropFlags } from './flags';
import { finalizeEvent, getPublicKey, NostrRelayClient, textNote, type NostrEvent, type WsLike } from './nostr/nip01';
import { useInteropStore } from './useInteropStore';

export const NOSTR_SEED_SLOT = 'umrah.interop.nostr.v1';
export const STATUS_REFRESH_MS = 5 * 60_000;
export const INBOX_POLL_MS = 30_000;
export const FEED_MAX = 50;
export const NOSTR_LOOKBACK_S = 6 * 3600;
export const RECONNECT_MIN_MS = 15_000;
export const RECONNECT_MAX_MS = 5 * 60_000;

export type WorkerNet = Exclude<BridgeNetwork, 'nostr'>;
export const WORKER_NETS: readonly WorkerNet[] = ['telegram', 'matrix', 'deltachat', 'briar'];

export interface InternetFeedMessage {
  id: string;
  net: 'nostr' | WorkerNet;
  senderId: string;
  senderNick: string;
  text: string;
  timestampMs: number;
  mine: boolean;
}

export interface InternetLinkState {
  nostrRelaysOpen: number;
  nostrRx: number;
  nostrTx: number;
  /** Worker-side live networks (from GET /v1/links/status). */
  workerLive: Record<WorkerNet, boolean>;
  workerStatusAt: number | null;
  nick: string | null;
  messages: InternetFeedMessage[];
}

const NONE_LIVE: Record<WorkerNet, boolean> = { telegram: false, matrix: false, deltachat: false, briar: false };

export const useInternetLinkStore = create<InternetLinkState>()(() => ({
  nostrRelaysOpen: 0,
  nostrRx: 0,
  nostrTx: 0,
  workerLive: { ...NONE_LIVE },
  workerStatusAt: null,
  nick: null,
  messages: [],
}));

/** Is this internet network usable right now (switch on AND really connected/live)? Pure, for the UI and tests. */
export function internetNetAvailable(net: 'nostr' | WorkerNet, s: Pick<InternetLinkState, 'nostrRelaysOpen' | 'workerLive'>): boolean {
  return net === 'nostr' ? s.nostrRelaysOpen > 0 : s.workerLive[net] === true;
}

export function nickFor(pubkeyHex: string, prefix: string = LINKS_CONFIG.nickPrefix): string {
  return `${prefix}-${pubkeyHex.slice(0, 4)}`;
}

/** Parse GET /v1/links/status defensively; anything unexpected = nothing live. */
export function parseLinkStatus(raw: unknown): Record<WorkerNet, boolean> {
  const out = { ...NONE_LIVE };
  if (!raw || typeof raw !== 'object') return out;
  const nets = (raw as { nets?: unknown }).nets;
  if (!nets || typeof nets !== 'object') return out;
  for (const n of WORKER_NETS) out[n] = (nets as Record<string, unknown>)[n] === true;
  return out;
}

/** Accept a relay event for our public channel? (kind 1, carries our hashtag, not ours, sane text) */
export function acceptNostrEvent(e: NostrEvent, ownPubkey: string, hashtag = LINKS_CONFIG.nostrHashtag): string | null {
  if (e.kind !== 1 || e.pubkey === ownPubkey) return null;
  if (!e.tags.some((t) => t[0] === 't' && typeof t[1] === 'string' && t[1].toLowerCase() === hashtag)) return null;
  const text = sanitizeForeignText(e.content, MAX_PUBLIC_TEXT_CHARS);
  return text.length > 0 ? text : null;
}

export function buildPublicNote(text: string, secHex: string, nowMs: number, auxRand?: Uint8Array): NostrEvent {
  const clean = sanitizeForeignText(text, MAX_PUBLIC_TEXT_CHARS);
  return finalizeEvent(
    textNote(clean, Math.floor(nowMs / 1000), [['t', LINKS_CONFIG.nostrHashtag], ['client', LINKS_CONFIG.clientName]]),
    secHex,
    auxRand,
  );
}

function pushFeed(ms: InternetFeedMessage[]): void {
  if (!ms.length) return;
  useInternetLinkStore.setState((s) => {
    const seen = new Set(s.messages.map((m) => m.id));
    const fresh = ms.filter((m) => !seen.has(m.id));
    if (!fresh.length) return s;
    return { messages: [...fresh, ...s.messages].sort((a, b) => b.timestampMs - a.timestampMs).slice(0, FEED_MAX) };
  });
}

function feedContacts(ms: InternetFeedMessage[]): void {
  const ingest = useForeignContactsStore.getState().ingest;
  for (const m of ms) {
    if (m.mine || !m.text.trim()) continue;
    // People nearby (t476u/t477u): internet-linked authors, labelled "via <network>", view/mention only.
    noteLinkedPeer(m.net, m.senderId, m.senderNick, 'internet', m.timestampMs);
    ingest({ network: m.net, senderId: m.senderId, displayName: m.senderNick, text: m.text, timestampMs: m.timestampMs, verified: m.net === 'nostr', label: `via ${m.net === 'nostr' ? 'Nostr' : m.net}` });
  }
}

async function loadOrCreateNostrKey(): Promise<string> {
  const valid = (h: string) => {
    try {
      return /^[0-9a-f]{64}$/.test(h) && getPublicKey(h).length === 64;
    } catch {
      return false;
    }
  };
  const fresh = () => {
    for (;;) {
      const h = Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('');
      if (valid(h)) return h;
    }
  };
  try {
    const stored = await SecureStore.getItemAsync(NOSTR_SEED_SLOT);
    if (stored && valid(stored)) return stored;
    const h = fresh();
    await SecureStore.setItemAsync(NOSTR_SEED_SLOT, h, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    return h;
  } catch {
    return fresh(); // session-only key if secure storage is unavailable
  }
}

export interface InternetLinksDeps {
  connect?: (url: string) => WsLike;
  fetchFn?: typeof fetch;
  now?: () => number;
  /** RoamMesh family policy hook; default allowed. */
  allowed?: () => boolean;
  loadKey?: () => Promise<string>;
  /** H1: /v1/links configuration; default getLinksBridgeConfig() (unconfigured while the security hold is on). */
  bridgeConfig?: () => MeshBridgeConfig;
}

export class InternetLinksService {
  private flags: InteropFlags | null = null;
  private sec: string | null = null;
  private pub: string | null = null;
  private relays = new Map<string, { client: NostrRelayClient | null; open: boolean; backoff: number; timer: ReturnType<typeof setTimeout> | null }>();
  private seen = new Set<string>();
  private statusTimer: ReturnType<typeof setInterval> | null = null;
  private inboxTimer: ReturnType<typeof setInterval> | null = null;
  private inboxCursor = 0;
  private generation = 0;
  private running = false;
  private foreground = true;

  constructor(private readonly deps: InternetLinksDeps = {}) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  private allowed(): boolean {
    return this.deps.allowed ? this.deps.allowed() : true;
  }

  private wantNostr(): boolean {
    return this.foreground && !!this.flags && networkActive(this.flags, 'nostr') && this.allowed();
  }

  private wantWorker(): boolean {
    return this.foreground && !!this.flags && this.allowed() && WORKER_NETS.some((n) => networkActive(this.flags as InteropFlags, n));
  }

  async apply(flags: InteropFlags): Promise<void> {
    this.flags = flags;
    const gen = ++this.generation;
    if (this.wantNostr() || this.wantWorker()) {
      if (!this.sec) {
        const sec = await (this.deps.loadKey ? this.deps.loadKey() : loadOrCreateNostrKey());
        if (gen !== this.generation) return;
        this.sec = sec;
        this.pub = getPublicKey(sec);
        useInternetLinkStore.setState({ nick: nickFor(this.pub) });
      }
    }
    if (this.wantNostr()) this.openRelays();
    else this.closeRelays();
    if (this.wantWorker()) this.startWorker();
    else this.stopWorker();
    this.running = this.wantNostr() || this.wantWorker();
  }

  /** Internet links only run while the app is on screen (battery/data); the offline mesh is unaffected. */
  setForeground(fg: boolean): void {
    if (fg === this.foreground) return;
    this.foreground = fg;
    if (this.flags) void this.apply(this.flags);
  }

  get isRunning(): boolean {
    return this.running;
  }

  // ------------------------------------------------------------------ Nostr (phone-direct)
  private openRelays(): void {
    for (const url of LINKS_CONFIG.nostrRelays) {
      if (!this.relays.has(url)) {
        this.relays.set(url, { client: null, open: false, backoff: RECONNECT_MIN_MS, timer: null });
        this.connectRelay(url);
      }
    }
  }

  private connectRelay(url: string): void {
    const slot = this.relays.get(url);
    if (!slot || !this.wantNostr()) return;
    const connect = this.deps.connect ?? ((u: string) => new WebSocket(u) as unknown as WsLike);
    let client: NostrRelayClient;
    try {
      client = new NostrRelayClient(url, connect, (_sub, e) => this.onNostrEvent(e), () => this.onRelayClosed(url));
    } catch {
      return;
    }
    slot.client = client;
    client
      .open()
      .then(() => {
        if (!this.relays.has(url) || !this.wantNostr()) {
          client.close();
          return;
        }
        slot.open = true;
        slot.backoff = RECONNECT_MIN_MS;
        client.subscribe('pub', { kinds: [1], '#t': [LINKS_CONFIG.nostrHashtag], since: Math.floor(this.now() / 1000) - NOSTR_LOOKBACK_S, limit: 30 });
        this.publishRelayCount();
      })
      .catch(() => this.onRelayClosed(url));
  }

  private onRelayClosed(url: string): void {
    const slot = this.relays.get(url);
    if (!slot) return;
    slot.open = false;
    slot.client = null;
    this.publishRelayCount();
    if (slot.timer || !this.wantNostr()) return;
    const wait = slot.backoff;
    slot.backoff = Math.min(slot.backoff * 2, RECONNECT_MAX_MS);
    slot.timer = setTimeout(() => {
      slot.timer = null;
      this.connectRelay(url);
    }, wait);
  }

  private closeRelays(): void {
    for (const [, slot] of this.relays) {
      if (slot.timer) clearTimeout(slot.timer);
      slot.timer = null;
      slot.client?.close();
    }
    this.relays.clear();
    this.publishRelayCount();
  }

  private publishRelayCount(): void {
    let n = 0;
    for (const [, s] of this.relays) if (s.open) n++;
    useInternetLinkStore.setState({ nostrRelaysOpen: n });
  }

  onNostrEvent(e: NostrEvent): void {
    if (this.seen.has(e.id)) return;
    const text = acceptNostrEvent(e, this.pub ?? '');
    if (!text) return;
    this.remember(e.id);
    useInternetLinkStore.setState((s) => ({ nostrRx: s.nostrRx + 1 }));
    const m: InternetFeedMessage = { id: `nostr:${e.id}`, net: 'nostr', senderId: e.pubkey, senderNick: nickFor(e.pubkey, 'nostr'), text, timestampMs: e.created_at * 1000, mine: false };
    pushFeed([m]);
    feedContacts([m]);
  }

  private remember(id: string): void {
    this.seen.add(id);
    if (this.seen.size > 2000) {
      const first = this.seen.values().next().value;
      if (first !== undefined) this.seen.delete(first);
    }
  }

  // ------------------------------------------------------------------ Worker-bridged networks
  private startWorker(): void {
    if (this.statusTimer) return;
    void this.refreshStatus();
    this.statusTimer = setInterval(() => void this.refreshStatus(), STATUS_REFRESH_MS);
    this.inboxTimer = setInterval(() => void this.pollInbox(), INBOX_POLL_MS);
  }

  private stopWorker(): void {
    if (this.statusTimer) clearInterval(this.statusTimer);
    if (this.inboxTimer) clearInterval(this.inboxTimer);
    this.statusTimer = null;
    this.inboxTimer = null;
    useInternetLinkStore.setState({ workerLive: { ...NONE_LIVE } });
  }

  private signedGet(path: string, params: Record<string, string>): { url: string; headers: Record<string, string> } | null {
    const cfg = (this.deps.bridgeConfig ?? getLinksBridgeConfig)();
    if (!cfg.isConfigured) return null;
    const install = useAppStore.getState().getOrCreateBridgeInstallId();
    const ts = this.now();
    const sig = signBridgeRequest(cfg.appKey, 'GET', path, params, ts, install, '');
    const q = new URLSearchParams(params).toString();
    return { url: `${cfg.baseUrl}${path}${q ? `?${q}` : ''}`, headers: { 'x-umb-install': install, 'x-umb-ts': String(ts), 'x-umb-sig': sig } };
  }

  async refreshStatus(): Promise<void> {
    const req = this.signedGet('/v1/links/status', {});
    if (!req) return;
    try {
      const r = await (this.deps.fetchFn ?? fetch)(req.url, { headers: req.headers });
      const live = r.ok ? parseLinkStatus(await r.json()) : { ...NONE_LIVE };
      if (!this.wantWorker()) return;
      useInternetLinkStore.setState({ workerLive: live, workerStatusAt: this.now() });
    } catch {
      /* offline: keep the last known status */
    }
  }

  async pollInbox(): Promise<void> {
    const s = useInternetLinkStore.getState();
    if (!this.flags || !WORKER_NETS.some((n) => s.workerLive[n] && networkActive(this.flags as InteropFlags, n))) return;
    const req = this.signedGet('/v1/links/inbox', { mirror: 'public', after: String(this.inboxCursor) });
    if (!req) return;
    try {
      const r = await (this.deps.fetchFn ?? fetch)(req.url, { headers: req.headers });
      if (!r.ok) return;
      const body = (await r.json()) as { messages?: LinkInbound[]; cursor?: number };
      if (typeof body.cursor === 'number') this.inboxCursor = body.cursor;
      const ms: InternetFeedMessage[] = [];
      for (const m of body.messages ?? []) {
        if (!m || m.net === 'nostr' || !WORKER_NETS.includes(m.net as WorkerNet)) continue;
        if (!networkActive(this.flags, m.net)) continue;
        const text = sanitizeForeignText(String(m.text ?? ''), MAX_PUBLIC_TEXT_CHARS);
        if (!text) continue;
        ms.push({ id: `${m.net}:${m.msgId}`, net: m.net as WorkerNet, senderId: String(m.extId ?? m.fromName).slice(0, 128), senderNick: String(m.fromName ?? m.net).slice(0, 64), text, timestampMs: Number(m.ts) || this.now(), mine: false });
      }
      pushFeed(ms);
      feedContacts(ms);
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------ explicit user post
  /** Posts `text` publicly to every available internet link. Returns how many links accepted it. */
  async postPublic(text: string): Promise<number> {
    if (!this.flags || !this.allowed() || !this.sec || !this.pub) return 0;
    const clean = sanitizeForeignText(text, MAX_PUBLIC_TEXT_CHARS);
    if (!clean) return 0;
    const now = this.now();
    let ok = 0;
    let id = `mine:${now}`;
    if (this.wantNostr()) {
      const ev = buildPublicNote(clean, this.sec, now, Crypto.getRandomBytes(32));
      this.remember(ev.id);
      id = `nostr:${ev.id}`;
      const results = await Promise.all(
        Array.from(this.relays.values()).filter((s) => s.open && s.client).map((s) => (s.client as NostrRelayClient).publish(ev).catch(() => ({ ok: false, message: 'error' }))),
      );
      const n = results.filter((r) => r.ok).length;
      if (n > 0) {
        ok += 1;
        useInternetLinkStore.setState((s) => ({ nostrTx: s.nostrTx + 1 }));
      }
    }
    const live = useInternetLinkStore.getState().workerLive;
    const cfg = (this.deps.bridgeConfig ?? getLinksBridgeConfig)();
    if (cfg.isConfigured) {
      const install = useAppStore.getState().getOrCreateBridgeInstallId();
      const msgId = `m${now.toString(36)}${this.pub.slice(0, 10)}`;
      for (const net of WORKER_NETS) {
        if (!live[net] || !networkActive(this.flags, net)) continue;
        const m: LinkOutbound = { v: 1, net, msgId, kind: 'text', from: nickFor(this.pub), text: clean.slice(0, 1000), mirror: 'public', ts: now };
        try {
          const req = buildLinkSend(m, cfg.appKey, install, this.now());
          const r = await (this.deps.fetchFn ?? fetch)(`${cfg.baseUrl}${req.path}`, { method: req.method, headers: req.headers, body: req.body });
          if (r.ok) ok += 1;
        } catch {
          /* offline */
        }
      }
    }
    if (ok > 0) pushFeed([{ id, net: 'nostr', senderId: this.pub, senderNick: nickFor(this.pub), text: clean, timestampMs: now, mine: true }]);
    return ok;
  }

  stop(): void {
    this.generation++;
    this.closeRelays();
    this.stopWorker();
    this.running = false;
  }
}

let service: InternetLinksService | null = null;
let unsub: (() => void) | null = null;

/** Wires the service to the persisted switches. Safe to call more than once. */
export function startInternetLinks(deps: InternetLinksDeps = {}, subscribeExtra?: (reapply: () => void) => () => void): InternetLinksService {
  if (service) return service;
  service = new InternetLinksService(deps);
  const s = service;
  const reapply = () => void s.apply(useInteropStore.getState().flags);
  reapply();
  const u1 = useInteropStore.subscribe((st, prev) => {
    if (st.flags !== prev.flags) reapply();
  });
  const u2 = subscribeExtra?.(reapply);
  unsub = () => {
    u1();
    u2?.();
  };
  return s;
}

export function stopInternetLinks(): void {
  unsub?.();
  unsub = null;
  service?.stop();
  service = null;
}

export function internetLinks(): InternetLinksService | null {
  return service;
}
