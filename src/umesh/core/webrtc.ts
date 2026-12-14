/**
 * WebRTC connector — the standard way to get a direct path across NATs: ICE with STUN, TURN only as a fallback,
 * DTLS-protected data channels. Written against the small subset of the W3C API that `react-native-webrtc` (MIT),
 * browsers and Node WebRTC bindings share; the application injects the factory, so this file has no dependency.
 *
 * The SDP (with its DTLS fingerprint) travels inside sealed UME1 signalling packets, which authenticates the peer's
 * fingerprint end to end; on top of that every byte on the channel is a MeshSession record under the session keys.
 *
 * Status: logic tested with an in-memory fake of the API (SIMULATION). It has NOT been run against a real WebRTC
 * stack, an emulator or a phone in this repository.
 */
import { fromUtf8, utf8 } from './bytes';
import type { Connector, ConnectorEvents, PathHandle } from './direct';
import type { IceServer } from './hubclient';

export interface RtcDataChannelLike {
  readyState: string;
  binaryType?: string;
  bufferedAmount?: number;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  send(data: Uint8Array): void;
  close(): void;
}

export interface RtcDescription {
  type: string;
  sdp: string;
}

export interface RtcPeerLike {
  createDataChannel(label: string, init?: { ordered?: boolean; maxRetransmits?: number }): RtcDataChannelLike;
  createOffer(): Promise<RtcDescription>;
  createAnswer(): Promise<RtcDescription>;
  setLocalDescription(d: RtcDescription): Promise<void>;
  setRemoteDescription(d: RtcDescription): Promise<void>;
  localDescription: RtcDescription | null;
  iceGatheringState: string;
  onicegatheringstatechange: (() => void) | null;
  ondatachannel: ((ev: { channel: RtcDataChannelLike }) => void) | null;
  /** Optional: lets the connector tell a relayed path from a direct one. */
  getStats?: () => Promise<Iterable<[string, Record<string, unknown>]> | { forEach(cb: (v: Record<string, unknown>) => void): void }>;
  close(): void;
}

export type RtcFactory = (config: { iceServers: IceServer[]; iceTransportPolicy: 'all' | 'relay' }) => RtcPeerLike;

export interface WebRtcConnectorOptions {
  factory: RtcFactory;
  /** ICE servers from the hub: STUN only, or with a short-lived TURN credential when `relay` is true and it was granted. */
  iceServers: (relay: boolean) => Promise<{ servers: IceServer[]; relayProvider: string | null }>;
  metered: () => boolean;
  gatherTimeoutMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

const MAX_SDP = 24 * 1024;

interface Conn {
  pc: RtcPeerLike;
  relay: boolean;
  provider: string;
  channel: RtcDataChannelLike | null;
  pathId: string;
  up: boolean;
}

export class WebRtcConnector implements Connector {
  readonly name = 'webrtc';
  private readonly o: WebRtcConnectorOptions;
  private ev: ConnectorEvents | null = null;
  private conns = new Map<string, Conn[]>();
  private seq = 0;

  constructor(o: WebRtcConnectorOptions) {
    this.o = o;
  }

  setEvents(ev: ConnectorEvents): void {
    this.ev = ev;
  }

  private async open(sid: string, relay: boolean): Promise<Conn | null> {
    const ice = await this.o.iceServers(relay);
    const hasTurn = ice.servers.some((s) => s.urls.some((u) => u.startsWith('turn')) && s.username);
    if (relay && !hasTurn) return null; // no relay credential granted: do not pretend
    const pc = this.o.factory({ iceServers: ice.servers, iceTransportPolicy: relay ? 'relay' : 'all' });
    const conn: Conn = { pc, relay, provider: relay ? ice.relayProvider ?? 'relay' : '', channel: null, pathId: `rtc${++this.seq}:${sid.slice(0, 8)}`, up: false };
    const list = this.conns.get(sid) ?? [];
    list.push(conn);
    this.conns.set(sid, list);
    return conn;
  }

  private bind(sid: string, conn: Conn, ch: RtcDataChannelLike): void {
    conn.channel = ch;
    try {
      ch.binaryType = 'arraybuffer';
    } catch {
      // fixed by the implementation
    }
    const up = (): void => {
      if (conn.up) return;
      conn.up = true;
      void this.classify(conn).then((kind) => {
        const handle: PathHandle = {
          id: conn.pathId, kind, provider: kind === 'relayed' ? conn.provider || 'relay' : '', metered: this.o.metered(),
          send: (frame) => ch.send(frame),
          close: () => ch.close(),
        };
        this.ev?.onPathUp(sid, handle);
      });
    };
    ch.onopen = up;
    ch.onmessage = (e) => {
      const d = e.data;
      const bytes = d instanceof ArrayBuffer ? new Uint8Array(d) : d instanceof Uint8Array ? d : null;
      if (bytes) this.ev?.onPathData(sid, conn.pathId, bytes);
    };
    ch.onclose = () => {
      if (conn.up) this.ev?.onPathDown(sid, conn.pathId, 'channel_closed');
      conn.up = false;
    };
    if (ch.readyState === 'open') up();
  }

  /** Relayed when the connection was forced through TURN, or when the selected candidate pair says so. */
  private async classify(conn: Conn): Promise<'direct' | 'relayed'> {
    if (conn.relay) return 'relayed';
    try {
      const stats = conn.pc.getStats ? await conn.pc.getStats() : null;
      if (!stats) return 'direct';
      const all: Array<Record<string, unknown>> = [];
      if (typeof (stats as { forEach?: unknown }).forEach === 'function') (stats as { forEach(cb: (v: Record<string, unknown>) => void): void }).forEach((v) => all.push(v));
      const pair = all.find((s) => s.type === 'candidate-pair' && (s.selected === true || s.nominated === true) && s.state === 'succeeded');
      const local = pair ? all.find((s) => s.id === pair.localCandidateId) : undefined;
      if (local && local.candidateType === 'relay') return 'relayed';
    } catch {
      // statistics are a hint only
    }
    return 'direct';
  }

  private gathered(pc: RtcPeerLike): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        resolve();
      };
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') finish();
      };
      (this.o.setTimer ?? ((fn, ms) => setTimeout(fn, ms)))(finish, this.o.gatherTimeoutMs ?? 4000);
    });
  }

  private describe(pc: RtcPeerLike): Uint8Array | null {
    const sdp = pc.localDescription?.sdp;
    if (!sdp || sdp.length > MAX_SDP) return null;
    return utf8(sdp);
  }

  async offer(sid: string, o: { relay: boolean }): Promise<Uint8Array | null> {
    const conn = await this.open(sid, o.relay);
    if (!conn) return null;
    this.bind(sid, conn, conn.pc.createDataChannel('um', { ordered: true }));
    await conn.pc.setLocalDescription(await conn.pc.createOffer());
    await this.gathered(conn.pc);
    return this.describe(conn.pc);
  }

  async answer(sid: string, remote: Uint8Array, o: { relay: boolean }): Promise<Uint8Array | null> {
    if (remote.length > MAX_SDP) return null;
    const conn = await this.open(sid, o.relay);
    if (!conn) return null;
    conn.pc.ondatachannel = (e) => this.bind(sid, conn, e.channel);
    await conn.pc.setRemoteDescription({ type: 'offer', sdp: fromUtf8(remote) });
    await conn.pc.setLocalDescription(await conn.pc.createAnswer());
    await this.gathered(conn.pc);
    return this.describe(conn.pc);
  }

  async complete(sid: string, remote: Uint8Array): Promise<void> {
    if (remote.length > MAX_SDP) return;
    // The answer belongs to the newest connection that is still waiting for one.
    const conn = (this.conns.get(sid) ?? []).filter((c) => !c.up).pop();
    if (conn) await conn.pc.setRemoteDescription({ type: 'answer', sdp: fromUtf8(remote) });
  }

  close(sid: string): void {
    for (const c of this.conns.get(sid) ?? []) {
      try {
        c.channel?.close();
        c.pc.close();
      } catch {
        // already closed
      }
    }
    this.conns.delete(sid);
  }
}
