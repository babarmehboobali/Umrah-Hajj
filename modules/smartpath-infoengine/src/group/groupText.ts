// SmartPath Apps — confidential. Group text sender and receiver over the engine's stateless practical path (section 6).
// Never used: contexts, setDefaults, ACK, ping, stream, QuantumSync, dataSelected.
import type { InfoEngine, InfoEngineSession } from '../infoengine';
import { utf8DecodeStrict, utf8Encode } from './bytes';
import { IE_EPOCH_ROTATE_MS, IE_LIMITS, IE_MAX_TEXT_BYTES, IE_SEQ_ROTATE } from './constants';
import { groupProfileCaps } from './caps';
import { encodeIeField, isValidBodyId, parseIeField, type IeFieldV1 } from './field';
import { groupSid, newEpoch, type GroupSid } from './sid';
import type { GroupOpenFailure, GroupTransport } from './transport';

export type GroupTextSkip = 'body-id' | 'text-size' | 'seal-error';

const MAX_FRAME_PAYLOAD = 4096;

function configure(session: InfoEngineSession): void {
  session.configurePractical();
  session.setLimits({ ...IE_LIMITS });
}

function closeQuietly(session: InfoEngineSession | null): void {
  try {
    session?.close();
  } catch {
    // a failed close leaves nothing to undo
  }
}

export class GroupTextSender {
  private readonly engine: InfoEngine;
  private readonly transport: GroupTransport;
  private readonly selfMemberId: number;
  private readonly randomBytes: (n: number) => Uint8Array;
  private readonly now: () => number;
  private readonly profileApproved: boolean;
  private session: InfoEngineSession | null = null;
  private sid: GroupSid | null = null;
  private seq = 0;
  private skip: GroupTextSkip | null = null;

  constructor(o: { engine: InfoEngine; transport: GroupTransport; selfMemberId: number; randomBytes: (n: number) => Uint8Array; now: () => number; profileApproved: boolean }) {
    this.engine = o.engine;
    this.transport = o.transport;
    this.selfMemberId = o.selfMemberId;
    this.randomBytes = o.randomBytes;
    this.now = o.now;
    this.profileApproved = o.profileApproved === true;
  }

  get lastSkip(): GroupTextSkip | null {
    return this.skip;
  }

  /** Never throws; null with lastSkip set when no `_ie` should be attached. */
  seal(bodyId: string, text: string): IeFieldV1 | null {
    this.skip = null;
    if (!isValidBodyId(bodyId)) {
      this.skip = 'body-id';
      return null;
    }
    let bytes: Uint8Array;
    try {
      bytes = utf8Encode(text);
    } catch {
      this.skip = 'text-size';
      return null;
    }
    if (typeof text !== 'string' || bytes.length < 1 || bytes.length > IE_MAX_TEXT_BYTES) {
      this.skip = 'text-size';
      return null;
    }
    try {
      const t = this.now();
      if (!this.session || !this.sid || t - this.sid.epochMs >= IE_EPOCH_ROTATE_MS || this.seq + 1 > IE_SEQ_ROTATE) this.rotate(t);
      const session = this.session!;
      const sid = this.sid!;
      const seq = ++this.seq; // burned before sealing; gaps are harmless
      const wire = session
        .newPacket()
        .dataPractical(bytes, 0 /*TEXT*/, 0 /*Family.TEXT*/, 0 /*LinkClass.SLOW*/)
        .seal(this.transport.sealer(this.selfMemberId, 'chat|' + bodyId), sid.bytes, 0, BigInt(seq));
      return encodeIeField(sid.epoch, seq, wire);
    } catch {
      this.skip = 'seal-error';
      this.retire(); // the next seal starts a new epoch
      return null;
    }
  }

  private rotate(t: number): void {
    this.retire();
    const sid = groupSid(this.selfMemberId, newEpoch(t, this.randomBytes));
    const session = this.engine.createSession();
    try {
      configure(session);
      if (this.profileApproved) session.applyPeerCapabilities(groupProfileCaps(this.engine));
    } catch (e) {
      closeQuietly(session);
      throw e;
    }
    this.session = session;
    this.sid = sid;
    this.seq = 0;
  }

  private retire(): void {
    closeQuietly(this.session);
    this.session = null;
    this.sid = null;
    this.seq = 0;
  }

  close(): void {
    this.retire();
  }
}

export type GroupOpenResult =
  | { ok: true; text: string; wireBytes: number }
  | { ok: false; reason: GroupOpenFailure | 'malformed' | 'decode' | 'unexpected-frame' };

export class GroupTextReceiver {
  private readonly engine: InfoEngine;
  private readonly transport: GroupTransport;
  private readonly maxSessions: number;
  private readonly sessions = new Map<string, InfoEngineSession>();

  constructor(o: { engine: InfoEngine; transport: GroupTransport; maxSessions?: number /*32*/ }) {
    this.engine = o.engine;
    this.transport = o.transport;
    this.maxSessions = o.maxSessions !== undefined && Number.isInteger(o.maxSessions) && o.maxSessions >= 1 ? o.maxSessions : 32;
  }

  private sessionFor(sid: GroupSid): InfoEngineSession {
    const hit = this.sessions.get(sid.hex);
    if (hit) {
      this.sessions.delete(sid.hex);
      this.sessions.set(sid.hex, hit);
      return hit;
    }
    const s = this.engine.createSession();
    try {
      configure(s);
    } catch (e) {
      closeQuietly(s);
      throw e;
    }
    this.sessions.set(sid.hex, s);
    while (this.sessions.size > this.maxSessions) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) break;
      closeQuietly(this.sessions.get(oldest) ?? null);
      this.sessions.delete(oldest);
    }
    return s;
  }

  /** Synchronous; never throws. The replay window is marked only when the AEAD tag verifies. */
  open(field: unknown, senderId: number, bodyId: string): GroupOpenResult {
    const f = parseIeField(field);
    if (!f) return { ok: false, reason: 'malformed' };
    if (typeof senderId !== 'number' || !Number.isInteger(senderId) || senderId < 1 || senderId > 0xffff) return { ok: false, reason: 'malformed' };
    if (!isValidBodyId(bodyId)) return { ok: false, reason: 'malformed' };
    let sid: GroupSid;
    try {
      sid = groupSid(senderId, f.epoch);
    } catch {
      return { ok: false, reason: 'malformed' };
    }
    let session: InfoEngineSession;
    try {
      session = this.sessionFor(sid);
    } catch {
      return { ok: false, reason: 'decode' };
    }
    let opener: ReturnType<GroupTransport['opener']>;
    try {
      opener = this.transport.opener(senderId, 'chat|' + bodyId);
    } catch {
      return { ok: false, reason: 'auth' };
    }
    let frames;
    try {
      frames = session.openAndDecode(opener, sid.bytes, 0, BigInt(f.seq), f.wire);
    } catch (e) {
      const status = typeof e === 'object' && e !== null ? (e as { status?: unknown }).status : undefined;
      return { ok: false, reason: status === 18 ? opener.failure ?? 'auth' : 'decode' };
    } finally {
      try {
        session.releaseCodecMemory();
      } catch {
        // best effort
      }
    }
    if (!Array.isArray(frames) || frames.length !== 1) return { ok: false, reason: 'unexpected-frame' };
    const fr = frames[0]!;
    if (fr.kind !== 'data' || fr.type !== 0n || fr.fromBatch !== false || !(fr.payload instanceof Uint8Array) || fr.payload.length > MAX_FRAME_PAYLOAD) {
      return { ok: false, reason: 'unexpected-frame' };
    }
    const text = utf8DecodeStrict(fr.payload);
    if (text === null) return { ok: false, reason: 'decode' };
    const again = utf8Encode(text);
    if (again.length !== fr.payload.length || again.some((v, i) => v !== fr.payload[i])) return { ok: false, reason: 'decode' };
    return { ok: true, text, wireBytes: f.wire.length };
  }

  close(): void {
    for (const s of this.sessions.values()) closeQuietly(s);
    this.sessions.clear();
  }
}
