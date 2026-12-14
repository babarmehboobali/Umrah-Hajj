/**
 * Direct sessions: how two paired devices get a MeshSession over the best paths available, peer-to-peer first.
 *
 * A `Connector` knows one way of making a path (WebRTC data channel, a LAN socket, …). The `DirectManager` runs the
 * offer / answer exchange — sealed inside UME1 packets, so it can travel through the hub inbox or the local mesh —
 * resolves simultaneous offers, feeds paths into the session, and falls back to a relay (TURN) only when the direct
 * attempt failed and the hub granted a credential within budget.
 */
import { Reader, UmeshFormatError, Writer, fromUtf8, utf8 } from './bytes';
import type { Contact, DeviceIdentity } from './identity';
import {
  type EphemeralKey, type PathKind, type SessionEvents, MeshSession, SIG_ANSWER, SIG_BYE, SIG_EXTRA, SIG_OFFER, decodeSignal, encodeSignal, newEphemeral, newSessionId,
} from './session';

export interface PathHandle {
  id: string;
  kind: PathKind;
  provider: string;
  metered: boolean;
  send(frame: Uint8Array): void;
  close(): void;
}

export interface ConnectorEvents {
  onPathUp(sid: string, path: PathHandle): void;
  onPathData(sid: string, pathId: string, frame: Uint8Array): void;
  onPathDown(sid: string, pathId: string, reason: string): void;
}

export interface Connector {
  readonly name: string;
  setEvents(ev: ConnectorEvents): void;
  /** Local description for the peer, or null when this connector has nothing to offer right now. `relay` asks for a relayed attempt. */
  offer(sid: string, o: { relay: boolean }): Promise<Uint8Array | null>;
  answer(sid: string, remote: Uint8Array, o: { relay: boolean }): Promise<Uint8Array | null>;
  complete(sid: string, remote: Uint8Array): Promise<void>;
  close(sid: string): void;
}

function packDescriptors(list: Array<[string, Uint8Array]>): Uint8Array {
  const w = new Writer().u8(list.length);
  for (const [name, blob] of list) w.var16(utf8(name)).var16(blob);
  return w.done();
}

function unpackDescriptors(bytes: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  try {
    const r = new Reader(bytes);
    const n = r.u8();
    for (let i = 0; i < Math.min(n, 8); i++) out.set(fromUtf8(r.var16()), r.var16());
  } catch (e) {
    if (!(e instanceof UmeshFormatError) && !(e instanceof TypeError)) throw e;
  }
  return out;
}

export const DIRECT = {
  offerTimeoutMs: 30_000,
  /** How long a direct attempt may take before a relayed one is tried. */
  directWaitMs: 8_000,
  /** While on a relayed path, how often a fresh direct attempt is made (doubles up to the maximum). */
  reprobeMinMs: 20_000,
  reprobeMaxMs: 10 * 60_000,
  maxSessions: 16,
} as const;

interface Entry {
  peer: Contact;
  sid: Uint8Array;
  sidHex: string;
  eph: EphemeralKey;
  role: 'offerer' | 'answerer';
  session: MeshSession | null;
  startedMs: number;
  relayTried: boolean;
  relayWanted: boolean;
  nextProbeMs: number;
  probeGapMs: number;
  purpose: 'call' | 'data';
  /** Paths (and their first frames) that came up before the answer did; attached when the session exists. */
  early: Array<{ path: PathHandle; frames: Uint8Array[] }>;
}

export type DirectState = 'none' | 'connecting' | 'direct' | 'relayed' | 'local';

export interface DirectManagerOptions {
  identity: DeviceIdentity;
  now: () => number;
  connectors: Connector[];
  /** Sends a signalling payload to a contact (MeshNode.send with PAYLOAD_SIGNAL). Returns false when it could not be queued. */
  sendSignal: (to: Contact, payload: Uint8Array) => boolean;
  /** May a relayed attempt be made for this purpose right now? (device-side MeshQuota / user settings) */
  allowRelay?: (purpose: 'call' | 'data') => boolean;
  events?: {
    onSession?: (peerDeviceId: string, session: MeshSession) => void;
    onState?: (peerDeviceId: string, state: DirectState) => void;
    onData?: (peerDeviceId: string, stream: number, payload: Uint8Array) => void;
  };
}

export class DirectManager {
  private readonly o: DirectManagerOptions;
  private entries = new Map<string, Entry>();
  private bySid = new Map<string, Entry>();

  constructor(o: DirectManagerOptions) {
    this.o = o;
    for (const c of o.connectors) {
      c.setEvents({
        onPathUp: (sid, path) => this.pathUp(sid, path),
        onPathData: (sid, pathId, frame) => {
          const e = this.bySid.get(sid);
          if (!e) return;
          if (e.session) e.session.onPathData(pathId, frame);
          else {
            const held = e.early.find((x) => x.path.id === pathId);
            if (held && held.frames.length < 64) held.frames.push(frame);
          }
        },
        onPathDown: (sid, pathId, reason) => this.bySid.get(sid)?.session?.removePath(pathId, reason),
      });
    }
  }

  session(peerDeviceId: string): MeshSession | null {
    return this.entries.get(peerDeviceId)?.session ?? null;
  }

  state(peerDeviceId: string): DirectState {
    const e = this.entries.get(peerDeviceId);
    if (!e) return 'none';
    const active = e.session?.activePath;
    const p = active ? e.session!.pathList().find((x) => x.id === active) : undefined;
    return p ? p.kind : 'connecting';
  }

  private emitState(e: Entry): void {
    if (this.o.events?.onState) this.o.events.onState(e.peer.deviceId, this.state(e.peer.deviceId));
  }

  /** Starts (or keeps) a direct session with a paired device. */
  async connect(peer: Contact, purpose: 'call' | 'data' = 'data'): Promise<boolean> {
    const existing = this.entries.get(peer.deviceId);
    if (existing) {
      if (purpose === 'call') existing.purpose = 'call';
      return true;
    }
    if (this.entries.size >= DIRECT.maxSessions) return false;
    const sid = newSessionId();
    const e = this.addEntry(peer, sid, 'offerer', purpose);
    return this.sendOffer(e, false);
  }

  private addEntry(peer: Contact, sid: Uint8Array, role: 'offerer' | 'answerer', purpose: 'call' | 'data'): Entry {
    const sidHex = Array.from(sid, (b) => b.toString(16).padStart(2, '0')).join('');
    const t = this.o.now();
    const e: Entry = { peer, sid, sidHex, eph: newEphemeral(), role, session: null, startedMs: t, relayTried: false, relayWanted: false, nextProbeMs: 0, probeGapMs: DIRECT.reprobeMinMs, purpose, early: [] };
    this.entries.set(peer.deviceId, e);
    this.bySid.set(sidHex, e);
    return e;
  }

  private async gather(e: Entry, relay: boolean, remote?: Map<string, Uint8Array>): Promise<Array<[string, Uint8Array]>> {
    const out: Array<[string, Uint8Array]> = [];
    for (const c of this.o.connectors) {
      try {
        const blob = remote ? (remote.has(c.name) ? await c.answer(e.sidHex, remote.get(c.name)!, { relay }) : null) : await c.offer(e.sidHex, { relay });
        if (blob) out.push([c.name, blob]);
      } catch {
        // one connector failing must not stop the others
      }
    }
    return out;
  }

  private async sendOffer(e: Entry, relay: boolean): Promise<boolean> {
    const descs = await this.gather(e, relay);
    if (!this.entries.has(e.peer.deviceId)) return false;
    const type = e.session ? SIG_EXTRA : SIG_OFFER;
    return this.o.sendSignal(e.peer, encodeSignal({ type, sid: e.sid, ephPk: e.eph.pk, caps: relay ? 1 : 0, descriptors: packDescriptors(descs) }));
  }

  private makeSession(e: Entry, peerEphPk: Uint8Array): MeshSession {
    const events: SessionEvents = {
      onData: (stream, payload) => this.o.events?.onData?.(e.peer.deviceId, stream, payload),
      onActivePath: () => this.emitState(e),
      onPathValidated: () => this.preferBest(e),
      onClosed: () => this.drop(e),
    };
    const s = new MeshSession({ identity: this.o.identity, peer: e.peer, role: e.role, sid: e.sid, myEphemeral: e.eph, peerEphPk, now: this.o.now, events });
    e.session = s;
    if (this.o.events?.onSession) this.o.events.onSession(e.peer.deviceId, s);
    for (const held of e.early.splice(0)) {
      this.attach(e, held.path);
      for (const f of held.frames) s.onPathData(held.path.id, f);
    }
    return s;
  }

  /** A signalling payload from a paired device (the UME1 layer authenticated the sender). */
  async onSignal(from: Contact, payload: Uint8Array): Promise<void> {
    const m = decodeSignal(payload);
    if (!m) return;
    const mine = this.entries.get(from.deviceId);
    if (m.type === SIG_BYE) {
      if (mine && mine.sidHex === m.sid) this.close(from.deviceId, false);
      return;
    }
    const remote = unpackDescriptors(m.descriptors);
    if (m.type === SIG_OFFER && m.ephPk) {
      if (mine) {
        if (mine.sidHex === m.sid) return; // duplicate delivery of the same offer
        // Both sides offered at once: the device with the smaller id keeps its offer, the other one answers.
        if (mine.role === 'offerer' && !mine.session && this.o.identity.deviceId < from.deviceId) return;
        this.close(from.deviceId, false);
      }
      if (this.entries.size >= DIRECT.maxSessions) return;
      const e = this.addEntry(from, hexToBytes(m.sid), 'answerer', 'data');
      try {
        this.makeSession(e, m.ephPk);
      } catch {
        this.drop(e);
        return;
      }
      const descs = await this.gather(e, (m.caps & 1) === 1, remote);
      if (!this.entries.has(from.deviceId)) return;
      this.o.sendSignal(from, encodeSignal({ type: SIG_ANSWER, sid: e.sid, ephPk: e.eph.pk, caps: m.caps, descriptors: packDescriptors(descs) }));
      return;
    }
    if (!mine || mine.sidHex !== m.sid) return;
    if (m.type === SIG_ANSWER && m.ephPk && mine.role === 'offerer') {
      if (!mine.session) {
        try {
          this.makeSession(mine, m.ephPk);
        } catch {
          this.drop(mine);
          return;
        }
      }
      for (const c of this.o.connectors) {
        const blob = remote.get(c.name);
        if (blob) await c.complete(mine.sidHex, blob).catch(() => undefined);
      }
    } else if (m.type === SIG_EXTRA && mine.session) {
      // Further paths for an existing session (a relayed attempt after a failed direct one, or a network change).
      const descs = await this.gather(mine, (m.caps & 1) === 1, remote);
      if (descs.length && this.entries.has(from.deviceId)) this.o.sendSignal(from, encodeSignal({ type: SIG_ANSWER, sid: mine.sid, ephPk: mine.eph.pk, caps: m.caps, descriptors: packDescriptors(descs) }));
    }
  }

  private pathUp(sid: string, path: PathHandle): void {
    const e = this.bySid.get(sid);
    if (!e) {
      path.close();
      return;
    }
    if (!e.session) {
      // The transport connected before the answer arrived through signalling: keep it until the keys exist.
      if (e.early.length < 4) e.early.push({ path, frames: [] });
      else path.close();
      return;
    }
    this.attach(e, path);
  }

  private attach(e: Entry, path: PathHandle): void {
    if (!e.session || !e.session.addPath(path.id, path.kind, (f) => path.send(f), { provider: path.provider, metered: path.metered })) path.close();
  }

  /** A newly validated path: move to it when it is better than the one in use (direct beats relayed beats nothing). */
  private preferBest(e: Entry): void {
    const s = e.session;
    if (!s) return;
    const rank = (k: PathKind): number => (k === 'direct' ? 0 : k === 'local' ? 1 : 2);
    const paths = s.pathList().filter((p) => p.validated);
    const cur = paths.find((p) => p.id === s.activePath);
    const best = paths.sort((a, b) => rank(a.kind) - rank(b.kind) || (a.rttMs ?? 1e9) - (b.rttMs ?? 1e9))[0];
    if (best && (!cur || rank(best.kind) < rank(cur.kind))) s.setActivePath(best.id, cur ? 'migrated_to_better_path' : 'first_path');
    this.emitState(e);
  }

  /** Drives timeouts, the relay fallback and the periodic search for a direct path while relayed. */
  tick(): void {
    const t = this.o.now();
    for (const e of Array.from(this.entries.values())) {
      e.session?.tick();
      const validated = e.session ? e.session.pathList().filter((p) => p.validated) : [];
      if (validated.length === 0) {
        if (e.role === 'offerer' && !e.relayTried && t - e.startedMs >= DIRECT.directWaitMs) {
          e.relayTried = true;
          if (this.o.allowRelay ? this.o.allowRelay(e.purpose) : false) void this.sendOffer(e, true);
        }
        if (t - e.startedMs >= DIRECT.offerTimeoutMs) this.close(e.peer.deviceId, true);
        continue;
      }
      const onDirect = validated.some((p) => p.kind !== 'relayed');
      if (!onDirect && e.role === 'offerer') {
        // Relayed only: keep looking for a direct path, with a growing interval so it does not churn.
        if (e.nextProbeMs === 0) e.nextProbeMs = t + e.probeGapMs;
        else if (t >= e.nextProbeMs) {
          e.probeGapMs = Math.min(DIRECT.reprobeMaxMs, e.probeGapMs * 2);
          e.nextProbeMs = t + e.probeGapMs;
          void this.sendOffer(e, false);
        }
      } else {
        e.nextProbeMs = 0;
        e.probeGapMs = DIRECT.reprobeMinMs;
      }
    }
  }

  close(peerDeviceId: string, tellPeer = true): void {
    const e = this.entries.get(peerDeviceId);
    if (!e) return;
    if (tellPeer) this.o.sendSignal(e.peer, encodeSignal({ type: SIG_BYE, sid: e.sid }));
    const s = e.session;
    this.drop(e);
    if (s && !s.isClosed) s.close('closed');
  }

  private drop(e: Entry): void {
    if (this.entries.get(e.peer.deviceId) !== e) return;
    this.entries.delete(e.peer.deviceId);
    this.bySid.delete(e.sidHex);
    for (const held of e.early.splice(0)) held.path.close();
    for (const c of this.o.connectors) c.close(e.sidHex);
    if (this.o.events?.onState) this.o.events.onState(e.peer.deviceId, 'none');
  }
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
