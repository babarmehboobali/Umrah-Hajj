/**
 * v11.3.1-interop — runs the BitChat gateway on the native second BLE profile (ForeignBleLink.kt).
 *
 * Inert unless ALL of: the "Linked networks" master switch is on, BitChat is on, and this native build supports the
 * foreign profile. Turning the switch off stops the foreign advertiser/scanner/GATT server and detaches the mesh hook,
 * so our own mesh is exactly as before. Only PUBLIC BitChat traffic is handled (see gateway.ts / types.ts).
 */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { bytesToBase64, base64ToBytes } from '@/engines/BeaconProtocol';
import { BitchatAdapter } from './bitchat/adapter';
import { identityFromSeeds, type BitchatIdentity } from './bitchat/identity';
import { bitchatActive, type InteropFlags } from './flags';
import { InteropGateway, type UiForeignMessage } from './gateway';
import { BITCHAT_PROFILE, foreignBleLink, type ForeignBleLink, type ForeignLinkStatus } from './nativeLink';
import { useInteropStore } from './useInteropStore';
import { clearLinkedPeople, noteLinkedPeer, noteLinkedPeers } from '@/features/nearby/linkedFeed';
import { useForeignContactsStore } from './contacts/foreignContacts';

export const BITCHAT_SEED_SLOT = 'umrah.interop.bitchat.gw.v1';
export const ANNOUNCE_EVERY_MS = 30_000;
export const STATUS_EVERY_MS = 5_000;
export const INBOX_MAX = 50;

export interface BitchatLinkState {
  running: boolean;
  error: string | null;
  peerIdHex: string | null;
  nick: string | null;
  status: ForeignLinkStatus['profiles'][number] | null;
  messages: (UiForeignMessage & { mine?: boolean })[];
}

export const useBitchatLinkStore = create<BitchatLinkState>()(() => ({
  running: false,
  error: null,
  peerIdHex: null,
  nick: null,
  status: null,
  messages: [],
}));

/** Clear the Linked networks public feed (does not touch accepted contact threads). */
export function clearBitchatFeed(): void {
  useBitchatLinkStore.setState({ messages: [] });
}

function pushMessages(ms: BitchatLinkState['messages']) {
  if (!ms.length) return;
  useBitchatLinkStore.setState((s) => ({ messages: [...ms.reverse(), ...s.messages].slice(0, INBOX_MAX) }));
}

/**
 * Route inbound foreign PUBLIC messages into the WhatsApp-style request inbox (foreignContacts). This decides what the
 * USER sees; background relay/tunnel is unaffected. Our own posts (mine) are not fed here. Announces carry no text, so
 * they never create a request — they only ever live in the Linked networks panel.
 */
function feedContacts(ms: BitchatLinkState['messages']): void {
  const ingest = useForeignContactsStore.getState().ingest;
  for (const m of ms) {
    if ((m as { mine?: boolean }).mine) continue;
    if (!m.text || !m.text.trim()) continue;
    ingest({ network: 'bitchat', senderId: m.senderId, displayName: m.senderNick, text: m.text, timestampMs: m.timestampMs, verified: m.verified, label: m.label });
  }
}

export interface MeshHooks {
  sendInterop(body: object): Promise<number>;
  setInteropHandler(fn: ((body: unknown, now: number) => void) | null): void;
}

export interface BitchatServiceDeps {
  link: ForeignBleLink;
  mesh: MeshHooks;
  memberId: () => number;
  loadIdentity: () => Promise<BitchatIdentity>;
  now?: () => number;
  /**
   * B3.3 item 12: may this phone carry strangers' BitChat traffic right now (the volunteer ledger's radio gate:
   * consent, Stop All, battery minimum also while charging)? Asked for EVERY packet it would tunnel onto our mesh,
   * relay on the BitChat radio or write from a far gateway's tunnel, not only when the switches change. Radio carriage
   * is gated, not counted against the data allowance. Missing = never (fail closed). The user's own posts and what the
   * user sees are not volunteer carriage and are unaffected.
   */
  carryAllowed?: () => boolean;
}

/** Gateway identity: separate keys from our app identity, kept in SecureStore so BitChat sees a stable peer. */
export async function loadOrCreateGatewayIdentity(): Promise<BitchatIdentity> {
  try {
    const stored = await SecureStore.getItemAsync(BITCHAT_SEED_SLOT);
    if (stored) {
      const raw = base64ToBytes(stored);
      if (raw.length === 64) return identityFromSeeds(raw.slice(0, 32), raw.slice(32, 64));
    }
    const fresh = Crypto.getRandomBytes(64);
    await SecureStore.setItemAsync(BITCHAT_SEED_SLOT, bytesToBase64(fresh), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    return identityFromSeeds(fresh.slice(0, 32), fresh.slice(32, 64));
  } catch {
    const fresh = Crypto.getRandomBytes(64); // session-only identity if secure storage is unavailable
    return identityFromSeeds(fresh.slice(0, 32), fresh.slice(32, 64));
  }
}

export class BitchatService {
  private gateway: InteropGateway | null = null;
  private adapter: BitchatAdapter | null = null;
  private announceTimer: ReturnType<typeof setInterval> | null = null;
  private statusTimer: ReturnType<typeof setInterval> | null = null;
  private starting: Promise<void> | null = null;
  private flags: InteropFlags | null = null;
  private generation = 0;

  constructor(private readonly deps: BitchatServiceDeps) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  private carryAllowed(): boolean {
    try {
      return this.deps.carryAllowed?.() === true;
    } catch {
      return false;
    }
  }

  get running(): boolean {
    return this.gateway !== null;
  }

  /** Called on every flag change. Starts/stops the foreign profile as needed. */
  async apply(flags: InteropFlags): Promise<void> {
    this.flags = flags;
    const want = bitchatActive(flags) && this.deps.link.available;
    if (this.gateway) this.gateway.setFlags(flags);
    if (want && !this.gateway && !this.starting) {
      this.starting = this.start().finally(() => {
        this.starting = null;
      });
      await this.starting;
    } else if (!want && (this.gateway || this.starting)) {
      if (this.starting) await this.starting;
      await this.stop();
    }
  }

  private async start(): Promise<void> {
    const gen = ++this.generation;
    const id = await this.deps.loadIdentity();
    if (gen !== this.generation || !this.flags) return;
    const adapter = new BitchatAdapter(id);
    const gateway = new InteropGateway(adapter, this.deps.memberId(), this.flags, undefined, this.now());
    const nick = `umrah-${adapter.selfPeerIdHex.slice(0, 4)}`;
    const r = await this.deps.link.start(BITCHAT_PROFILE, (_peer, raw) => this.onRadio(raw));
    if (gen !== this.generation) return;
    if (!r.ok) {
      useBitchatLinkStore.setState({ running: false, error: r.error ?? 'start_failed' });
      return;
    }
    this.adapter = adapter;
    this.gateway = gateway;
    this.deps.mesh.setInteropHandler((body, now) => this.onTunnel(body, now));
    useBitchatLinkStore.setState({ running: true, error: null, peerIdHex: adapter.selfPeerIdHex, nick });
    const announce = () => {
      if (!this.adapter) return;
      for (const f of this.adapter.buildAnnounce(nick, this.now())) void this.deps.link.write('bitchat', f);
    };
    announce();
    this.announceTimer = setInterval(announce, ANNOUNCE_EVERY_MS);
    const poll = async () => {
      try {
        const st = await this.deps.link.status();
        useBitchatLinkStore.setState({ status: st.profiles.find((p) => p.id === 'bitchat') ?? null });
      } catch {
        /* ignore */
      }
    };
    void poll();
    this.statusTimer = setInterval(() => void poll(), STATUS_EVERY_MS);
  }

  async stop(): Promise<void> {
    this.generation++;
    if (this.announceTimer) clearInterval(this.announceTimer);
    if (this.statusTimer) clearInterval(this.statusTimer);
    this.announceTimer = null;
    this.statusTimer = null;
    this.gateway = null;
    this.adapter = null;
    this.deps.mesh.setInteropHandler(null);
    try {
      await this.deps.link.stop('bitchat');
    } catch {
      /* ignore */
    }
    useBitchatLinkStore.setState({ running: false, status: null });
    clearLinkedPeople();
  }

  onRadio(raw: Uint8Array): void {
    const g = this.gateway;
    if (!g) return;
    const now = this.now();
    const res = g.onRadioFrame(raw, now);
    // People nearby: announces + authors of public posts, labelled "via <network>" (never auto-friended).
    noteLinkedPeers(res.peers, now);
    for (const m of res.ui) if (!(m as { mine?: boolean }).mine) noteLinkedPeer(m.network, m.senderId, m.senderNick, m.via, now);
    pushMessages(res.ui);
    feedContacts(res.ui);
    // B3.3 item 12: tunnelling and relaying strangers' packets is volunteer carriage, checked per packet.
    const carry = (res.tunnel.length > 0 || (res.relay?.length ?? 0) > 0) && this.carryAllowed();
    if (!carry) return;
    for (const t of res.tunnel) void this.deps.mesh.sendInterop(t);
    // Relay their public packets on their own radio (TTL decremented, deduped, rate-limited in the gateway).
    for (const f of res.relay ?? []) void this.deps.link.write('bitchat', f);
  }

  onTunnel(body: unknown, now: number): void {
    const g = this.gateway;
    if (!g) return;
    const res = g.onTunnel(body, now);
    noteLinkedPeers(res.peers, now);
    for (const m of res.ui) noteLinkedPeer(m.network, m.senderId, m.senderNick, m.via, now);
    pushMessages(res.ui);
    feedContacts(res.ui);
    // B3.3 item 12: writing a far gateway's tunnelled packets onto the BitChat radio is volunteer carriage.
    if (res.frames.length > 0 && this.carryAllowed()) for (const f of res.frames) void this.deps.link.write('bitchat', f);
    // res.forward is not re-sent: our normal mesh relay already re-floods the 'interop' frame within its hop budget.
  }

  /** Explicit user action: post `text` to the nearby BitChat public chat. Returns false if not allowed/active. */
  async postPublic(text: string): Promise<boolean> {
    const g = this.gateway;
    if (!g) return false;
    const now = this.now();
    const built = g.postPublic(text, now);
    if (!built) return false;
    let n = 0;
    for (const f of built.frames) n += await this.deps.link.write('bitchat', f);
    let tunnelled = false;
    if (built.tunnel) {
      try {
        tunnelled = (await this.deps.mesh.sendInterop(built.tunnel)) > 0;
      } catch {
        tunnelled = false;
      }
    }
    // Relay audit H3: shown as posted only when it really went out (a BLE write or the mesh tunnel accepted it).
    const sent = n > 0 || tunnelled;
    if (sent) {
      pushMessages([
        { network: 'bitchat', foreignId: built.tunnel?.fid ?? String(now), senderId: this.adapter?.selfPeerIdHex ?? '', senderNick: useBitchatLinkStore.getState().nick ?? 'me', text, timestampMs: now, verified: true, label: 'you → BitChat', via: 'radio', mine: true },
      ]);
    }
    return sent;
  }
}

let service: BitchatService | null = null;
let unsub: (() => void) | null = null;

/** Wires the service to the persisted switches. Safe to call more than once. */
/**
 * Relay audit H2 / B3.2: the BitChat tunnel carries strangers' BitChat traffic over our mesh (volunteer forwarding),
 * so it runs only while `tunnelAllowed()` (consent, no Stop All, battery minimum) says so, whatever the switch says.
 */
export function gateTunnel(f: InteropFlags, tunnelAllowed: () => boolean): InteropFlags {
  return { ...f, bitchat: { ...f.bitchat, tunnel: f.bitchat.tunnel && tunnelAllowed() } };
}

export function startInteropServices(
  mesh: MeshHooks,
  memberId: () => number,
  tunnelAllowed: () => boolean = () => false,
  subscribeExtra?: (reapply: () => void) => () => void,
): BitchatService {
  if (service) return service;
  service = new BitchatService({ link: foreignBleLink, mesh, memberId, loadIdentity: loadOrCreateGatewayIdentity, carryAllowed: tunnelAllowed });
  const s = service;
  const reapply = () => void s.apply(gateTunnel(useInteropStore.getState().flags, tunnelAllowed));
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

export function stopInteropServices(): void {
  unsub?.();
  unsub = null;
  void service?.stop();
  service = null;
}

export function bitchatService(): BitchatService | null {
  return service;
}
