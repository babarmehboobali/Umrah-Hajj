/**
 * rm-ie-v1 test helpers (SmartPath SDK SECURE_TRANSPORT_ADAPTER.md, section 13.2). The native engine does not run in
 * Jest, so this is the mockNative stand-in of __tests__/infoEngineAdapter.test.ts grown to what the group kit needs:
 * libraryInfo, sessions, associatedData with the MX1 layout of ie_c_api.h, and a RAW-style buildPacket/decodeFrames.
 * Packet format (stand-in only): per frame, data = [0, type, codec, fromBatch, u16be len, payload], ack = [1, n, ...],
 * capabilities = [2]. Records (stand-in only) are JSON; a time before 2020 is NOT_APPLICABLE (null), as in the library.
 * Optional `memory` models the C ABI 4 addendum accounting (engineMemory / resetMemoryPeak / session memoryBytes).
 */
import { createInfoEngine, type NativeInvoker } from '@modules/smartpath-infoengine/src/engine';
import type { InfoEngine } from '@modules/smartpath-infoengine/src/infoengine';
import type { KvPort } from '@modules/smartpath-infoengine/src/group';

export interface StandInOptions {
  available?: boolean;
  abi?: number;
  config?: number;
  mask?: number;
  /** Flip a byte of every associated data (native and TS layouts disagree: the loopback must fail). */
  tamperAd?: boolean;
  /** Emit two data frames per packet (receiver must refuse: unexpected-frame). */
  doubleFrame?: boolean;
  /**
   * Whole-engine memory accounting. Omitted: the bridge predates it (the methods are unknown: INVALID_ARGUMENT).
   * 'predates': the bridge knows the methods but the library predates the accounting (null / false). 'tracked': each
   * session holds STAND_IN_SESSION_BYTES, plus STAND_IN_WORKSPACE_BYTES once configured, all returned on close.
   * 'leak': as tracked, but a closed session keeps STAND_IN_LEAK_BYTES.
   */
  memory?: 'predates' | 'tracked' | 'leak';
}

export const STAND_IN_SESSION_BYTES = 2048n;
export const STAND_IN_WORKSPACE_BYTES = 65536n;
export const STAND_IN_LEAK_BYTES = 64n;

type Handler = (a: Record<string, unknown>) => unknown;

function u64(v: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(v);
  return b;
}

export function refAd(sid: Uint8Array, dir: number, seq: bigint): Uint8Array {
  return new Uint8Array(Buffer.concat([Buffer.from('MX1\0', 'latin1'), Buffer.from([dir]), u64(seq), Buffer.from([sid.length]), Buffer.from(sid)]));
}

export interface StandInNative extends NativeInvoker {
  calls: { method: string; args: Record<string, unknown> }[];
  count: (m: string) => number;
  /** Bytes held by open sessions (and leaked by closed ones) in the 'tracked' / 'leak' memory models. */
  memoryTotal: () => bigint;
}

export function standInNative(opts: StandInOptions = {}): StandInNative {
  const calls: { method: string; args: Record<string, unknown> }[] = [];
  let next = 1;
  const err = (status: number, name: string) => ({ __error: status, name });
  const held = new Map<number, bigint>();
  let leaked = 0n;
  let peak = 0n;
  const total = (): bigint => [...held.values()].reduce((a, b) => a + b, leaked);
  const hold = (session: number, bytes: bigint): void => {
    if (!held.has(session)) return;
    held.set(session, held.get(session)! + bytes);
    if (total() > peak) peak = total();
  };
  const handlers: Record<string, Handler> = {
    isAvailable: () => opts.available ?? true,
    libraryInfo: () => ({
      abiVersion: opts.abi ?? 4,
      compiledCodecMask: 0x3ff,
      practicalCodecMask: opts.mask ?? 0x12f,
      practicalConfigVersion: opts.config ?? 2,
      codecLibraryVersions: 'stand-in',
      digestProviderName: 'stand-in',
    }),
    sessionCreate: () => {
      const h = next++;
      held.set(h, 0n);
      hold(h, STAND_IN_SESSION_BYTES);
      return h;
    },
    sessionClose: (a) => {
      if (held.delete(Number(a.session)) && opts.memory === 'leak') leaked += STAND_IN_LEAK_BYTES;
    },
    configurePractical: (a) => {
      if (held.get(Number(a.session)) === STAND_IN_SESSION_BYTES) hold(Number(a.session), STAND_IN_WORKSPACE_BYTES);
    },
    peerCodecs: () => opts.mask ?? 0x12f,
    encodeRecord: (a) => {
      const fields = a.fields as { type: string; value?: unknown }[];
      if (fields.some((f) => f.type === 'time' && BigInt(String(f.value)) < 1577836800n)) return null;
      return Buffer.from(JSON.stringify({ kind: a.kind, fields })).toString('base64');
    },
    decodeRecord: (a) => JSON.parse(Buffer.from(String(a.record), 'base64').toString('utf8')) as unknown,
    setLimits: () => undefined,
    releaseCodecMemory: () => undefined,
    applyPeerCapabilities: () => undefined,
    associatedData: (a) => {
      const sid = Buffer.from(String(a.sessionId), 'base64');
      const seq = BigInt(String(a.sequence));
      const dir = Number(a.direction);
      if (dir > 1 || sid.length > 255 || seq < 0n || seq > 2n ** 53n - 1n) return err(14, 'INVALID_ARGUMENT');
      const ad = refAd(sid, dir, seq);
      if (opts.tamperAd) ad[4] = (ad[4] ?? 0) ^ 1;
      return Buffer.from(ad).toString('base64');
    },
    buildPacket: (a) => {
      const parts: Buffer[] = [];
      for (const op of a.ops as Record<string, unknown>[]) {
        if (op.op === 'practical' || op.op === 'data') {
          const p = Buffer.from(String(op.payload), 'base64');
          const len = Buffer.alloc(2);
          len.writeUInt16BE(p.length);
          const one = Buffer.concat([Buffer.from([0, Number(op.type), 0, 0]), len, p]);
          parts.push(one);
          if (opts.doubleFrame) parts.push(one);
        } else if (op.op === 'caps') {
          parts.push(Buffer.from([2]));
        } else {
          return err(14, 'INVALID_ARGUMENT');
        }
      }
      return Buffer.concat(parts).toString('base64');
    },
    decodeFrames: (a) => {
      const b = Buffer.from(String(a.plaintext), 'base64');
      const frames: unknown[] = [];
      let i = 0;
      while (i < b.length) {
        if (b[i] === 2) {
          frames.push({ kind: 'control', control: 'caps', caps: { versions: '1', codecs: String(opts.mask ?? 0x12f), maxMessageBytes: '65535', flags: '0' } });
          i += 1;
          continue;
        }
        if (b[i] !== 0 || i + 6 > b.length) return err(2, 'MALFORMED');
        const len = b.readUInt16BE(i + 4);
        if (i + 6 + len > b.length) return err(1, 'TRUNCATED');
        frames.push({ kind: 'data', type: String(b[i + 1]), codec: b[i + 2], payload: b.subarray(i + 6, i + 6 + len).toString('base64'), fromBatch: b[i + 3] === 1 });
        i += 6 + len;
      }
      return frames;
    },
  };
  if (opts.memory === 'predates') {
    handlers.engineMemory = () => null;
    handlers.resetMemoryPeak = () => false;
    handlers.memoryBytes = () => null;
  } else if (opts.memory) {
    handlers.engineMemory = () => {
      const t = total();
      let sessions = 0n;
      for (const v of held.values()) sessions += v < STAND_IN_SESSION_BYTES ? v : STAND_IN_SESSION_BYTES;
      const z = '0';
      return { totalBytes: String(t), codecWorkspaceBytes: String(t - sessions - leaked), contextBytes: z, sessionBytes: String(sessions + leaked),
        decodedBytes: z, reassemblyBytes: z, syncBytes: z, queueBytes: z, callBufferBytes: z, peakTotalBytes: String(peak) };
    };
    handlers.resetMemoryPeak = () => {
      peak = total();
      return true;
    };
    handlers.memoryBytes = (a) => (held.has(Number(a.session)) ? String(held.get(Number(a.session))) : null);
  }
  return {
    calls,
    memoryTotal: total,
    count: (m: string) => calls.filter((c) => c.method === m).length,
    invoke(method: string, argsJson: string): string {
      const args = JSON.parse(argsJson) as Record<string, unknown>;
      calls.push({ method, args });
      const h = handlers[method];
      if (!h) return JSON.stringify({ ok: false, status: 14, name: 'INVALID_ARGUMENT' });
      const v = h(args) as { __error?: number; name?: string } | undefined;
      if (v && typeof v === 'object' && v.__error) return JSON.stringify({ ok: false, status: v.__error, name: v.name });
      return JSON.stringify({ ok: true, v: v === undefined ? null : v });
    },
  };
}

export function standInEngine(opts: StandInOptions = {}): InfoEngine {
  return createInfoEngine(standInNative(opts));
}

/** In-memory KvPort (the mocked secureKv of section 13.2). */
export function memoryKv(initial: string | null = null): KvPort & { value: string | null; writes: string[]; failSets: boolean } {
  const kv = {
    value: initial,
    writes: [] as string[],
    failSets: false,
    async get(): Promise<string | null> {
      return kv.value;
    },
    async set(_k: string, v: string): Promise<void> {
      if (kv.failSets) throw new Error('disk full');
      kv.writes.push(v);
      kv.value = v;
    },
  };
  return kv;
}

export const KAT = {
  groupKeyBase64: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  root: '2fd6b7c4e5b9e091fc60584e5bb2e85bb8d97bf0ba16e9f50c16a6704bd0c392',
  groupTag: 'eb4aeb73a3463df9',
  memberId: 4821,
  epochMs: 1790000000000,
  rand: 'a0a1a2a3a4a5a6a7a8',
  bodyId: 'm_test0001',
  eB64: 'AaDEUGwAoKGio6Slpqeo',
  sid: '0112d501a0c4506c00a0a1a2a3a4a5a6a7a8',
  mx1AD: '4d583100000000000000000001120112d501a0c4506c00a0a1a2a3a4a5a6a7a8',
  kS: '5f210a59cdb15305d451b22dcd320be45fd1e943cbb69deffa7a91d14229fcce',
  nonce: '000000000000000000000001',
  aad: '726d2d69652d7631000f636861747c6d5f74657374303030314d583100000000000000000001120112d501a0c4506c00a0a1a2a3a4a5a6a7a8',
  plaintext: '0102030405',
  wire: '818d169db468a875a31edf25f35cbfaa3ef5816029',
  w: 'gY0WnbRoqHWjHt8l81y/qj71gWAp',
} as const;

export const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
export const unhex = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'hex'));
