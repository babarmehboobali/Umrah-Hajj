/**
 * Glue between the application and the unified mesh core. Nothing in this file runs unless UMESH_ENABLED is true.
 *
 * What it does when enabled:
 *   - creates the device identity once and keeps its 34-byte secret in the platform secure store;
 *   - turns the native module's peer events into links, and carries link bytes on the existing "mesh" channel as
 *     {"um":1,…} frames that older versions ignore;
 *   - applies the user's participation settings and the phone's battery / network state;
 *   - optionally attaches the hub client(s) compiled into config.ts. Fetching, verifying and caching the signed
 *     bootstrap document (core/bootstrap.ts) is NOT wired here yet; until it is, only compiled-in endpoints are used.
 * What it never does: read or change the application's chats, groups, friends, keys or settings.
 */
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as Battery from 'expo-battery';
import * as Network from 'expo-network';
import { UmrahP2PBridge, type NativePayloadEvent, type NativePeerStateEvent } from '@modules/umrah-p2p-bridge';
import { UMESH_ENABLED, UMESH_HUB_ENABLED } from './flags';
import { UMESH_APP_ID, UMESH_DEFAULT_HUBS, bootstrapKeys } from './config';
import { decodeLinkFrame, encodeLinkFrame } from './linkWire';
import { useUmeshStore } from './useUmeshStore';
import { chooseEndpoints } from './core/bootstrap';
import { fromB64u, toB64u, utf8 } from './core/bytes';
import { setRandomSource } from './core/crypto';
import { HubClient } from './core/hubclient';
import { DeviceIdentity, type Contact } from './core/identity';
import { MeshNode, type DeliveredMessage, type MessageStatus } from './core/node';
import type { DeviceConditions, NetworkKind } from './core/participation';
import { HubSet } from './core/providers';

const IDENTITY_SLOT = 'umesh_device_identity_v1';
const SNAPSHOT_KEY = 'umesh-node-snapshot-v1';
const TICK_MS = 5_000;

function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s);
}
function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function loadIdentity(): Promise<DeviceIdentity> {
  const stored = await SecureStore.getItemAsync(IDENTITY_SLOT);
  if (stored) {
    try {
      return DeviceIdentity.fromSecret(fromB64u(stored));
    } catch {
      // unreadable: a new identity is created below; contacts will need a fresh card
    }
  }
  const id = DeviceIdentity.create();
  await SecureStore.setItemAsync(IDENTITY_SLOT, toB64u(id.exportSecret()), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  return id;
}

async function readConditions(): Promise<DeviceConditions> {
  // Unknown values are read as the cautious ones (see UNKNOWN_CONDITIONS): no carrying on a guess.
  let batteryPct = 0;
  let charging = false;
  let batterySaver = true;
  let network: NetworkKind = 'none';
  try {
    const p = await Battery.getPowerStateAsync();
    batteryPct = Math.round((p.batteryLevel ?? 0) * 100);
    charging = p.batteryState === Battery.BatteryState.CHARGING || p.batteryState === Battery.BatteryState.FULL;
    batterySaver = p.lowPowerMode === true;
  } catch {
    // keep the cautious defaults
  }
  try {
    const n = await Network.getNetworkStateAsync();
    if (n.isConnected && n.isInternetReachable !== false) network = n.type === Network.NetworkStateType.WIFI || n.type === Network.NetworkStateType.ETHERNET ? 'unmetered' : 'metered';
  } catch {
    network = 'none';
  }
  // Thermal state has no cross-platform API in the modules this app ships; 'normal' until a native reading exists.
  return { batteryPct, charging, batterySaver, thermal: 'normal', network };
}

export interface UmeshListener {
  onMessage?: (m: DeliveredMessage) => void;
  onStatus?: (id: string, status: MessageStatus) => void;
}

class UmeshRuntime {
  private node: MeshNode | null = null;
  private hubs: HubSet | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private subs: Array<{ remove: () => void }> = [];
  private listeners = new Set<UmeshListener>();
  private starting: Promise<boolean> | null = null;
  private online = false;

  get running(): boolean {
    return this.node !== null;
  }

  /** Starts the unified mesh. Returns false (and does nothing at all) while the feature flag is off. */
  start(storage: { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> }): Promise<boolean> {
    if (!UMESH_ENABLED) return Promise.resolve(false);
    if (this.node) return Promise.resolve(true);
    if (!this.starting) this.starting = this.boot(storage).finally(() => (this.starting = null));
    return this.starting;
  }

  private async boot(storage: { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> }): Promise<boolean> {
    setRandomSource((n) => Crypto.getRandomBytes(n));
    const identity = await loadIdentity();
    const store = useUmeshStore.getState();
    const node = new MeshNode({
      identity,
      app: UMESH_APP_ID,
      now: () => Date.now(),
      settings: store.participation,
      conditions: await readConditions(),
      onDeliver: (m) => this.listeners.forEach((l) => l.onMessage?.(m)),
      onStatus: (id, st) => this.listeners.forEach((l) => l.onStatus?.(id, st)),
    });
    try {
      const snap = await storage.getItem(SNAPSHOT_KEY);
      if (snap) node.restore(JSON.parse(snap));
    } catch {
      // a damaged snapshot is ignored
    }
    if (UMESH_HUB_ENABLED) {
      const endpoints = chooseEndpoints([], null, UMESH_DEFAULT_HUBS, bootstrapKeys(), Date.now(), 0);
      const entries = endpoints.hubs.map((h) => ({
        kind: h.kind,
        priority: h.priority,
        enabled: true,
        adapter: new HubClient({
          name: h.name, baseUrl: h.url, identity, app: UMESH_APP_ID, fetchFn: fetch, WebSocketCtor: WebSocket as never, now: () => Date.now(),
          onPacket: (raw) => node.ingestFromInternet(raw), allowed: () => this.online,
          allowedOrigins: (day) => node.allowedOrigins(day),
          attest: async (input) => {
            const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, utf8(input) as unknown as BufferSource);
            return UmrahP2PBridge.requestIntegrityToken ? UmrahP2PBridge.requestIntegrityToken(toB64u(new Uint8Array(digest))) : null;
          },
        }),
      }));
      if (entries.length > 0) {
        this.hubs = new HubSet(entries, () => Date.now());
        node.setBridge(this.hubs);
      }
    }
    this.subs.push(UmrahP2PBridge.addPeerStateListener((ev) => this.onPeerState(ev)));
    const unsubscribe = useUmeshStore.subscribe((s, prev) => {
      if (s.participation !== prev.participation) node.setSettings(s.participation);
    });
    this.subs.push({ remove: unsubscribe });
    this.node = node;
    this.timer = setInterval(() => void this.tick(storage), TICK_MS);
    return true;
  }

  private async tick(storage: { setItem(k: string, v: string): Promise<void> }): Promise<void> {
    const node = this.node;
    if (!node) return;
    const c = await readConditions();
    this.online = c.network !== 'none';
    node.setConditions(c);
    node.tick();
    if (this.hubs) await this.hubs.tick();
    useUmeshStore.getState().setStats(node.stats());
    try {
      await storage.setItem(SNAPSHOT_KEY, JSON.stringify(node.snapshot()));
    } catch {
      // persistence is best effort; the next tick tries again
    }
  }

  private onPeerState(ev: NativePeerStateEvent): void {
    const node = this.node;
    if (!node) return;
    if (ev.state === 'connected') {
      // Both ends start as initiator; the handshake resolves the tie.
      node.linkUp(ev.peerId, (bytes) => void UmrahP2PBridge.sendPayloadTo(ev.peerId, 'mesh', bytesToBase64(utf8(encodeLinkFrame(bytes)))), 'I');
    } else if (ev.state === 'disconnected') {
      node.linkDown(ev.peerId);
    }
  }

  /**
   * Called by the mesh engine for every payload on the "mesh" channel, before the legacy parser.
   * true = it was a unified-mesh frame and has been consumed.
   */
  tryHandle(ev: NativePayloadEvent): boolean {
    if (!UMESH_ENABLED || !this.node || ev.channel !== 'mesh') return false;
    let text: string;
    try {
      text = new TextDecoder().decode(base64ToBytes(ev.dataBase64));
    } catch {
      return false;
    }
    const bytes = decodeLinkFrame(text);
    if (!bytes) return false;
    this.node.onLinkData(ev.peerId, bytes);
    return true;
  }

  setContacts(contacts: readonly Contact[]): void {
    this.node?.setContacts(contacts);
  }

  send(to: Contact, payload: Uint8Array, o: { internet?: boolean; emergency?: boolean; lifetimeS?: number } = {}): { ok: true; id: string } | { ok: false; reason: string } {
    if (!this.node) return { ok: false, reason: 'not_enabled' };
    return this.node.send(to, payload, o);
  }

  addListener(l: UmeshListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const s of this.subs.splice(0)) s.remove();
    this.hubs?.stop();
    this.hubs = null;
    this.node?.shutdown();
    this.node = null;
  }
}

export const umeshRuntime = new UmeshRuntime();
