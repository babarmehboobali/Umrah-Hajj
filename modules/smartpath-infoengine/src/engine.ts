// SmartPath Apps — confidential. TypeScript side of the React Native binding: implements sdk/infoengine.d.ts over
// one synchronous native method, invoke(method, argsJson) -> resultJson (InfoEngineBridgeCore.kt).
//
// Unsealed frames never leave this file: PacketBuilder.seal hands them straight to the application's
// SecureTransport. The research interfaces that are not bridged (dataSelected, measureDevice, file
// synchronisation) throw INVALID_ARGUMENT.
import type {
  EngineMemoryStats,
  InfoEngine,
  InfoEngineFrame,
  InfoEngineSession,
  PacketBuilder,
  PeerCapabilities,
  RecordField,
  SecureTransport,
  SyncApplyResult,
  SyncEncodeResult,
} from './infoengine';

export interface NativeInvoker {
  invoke(method: string, argsJson: string): string;
}

const INVALID_ARGUMENT = 14;
const NOT_AVAILABLE = 6;

export class InfoEngineError extends Error {
  readonly status: number;
  readonly statusName: string;
  constructor(status: number, statusName: string) {
    super(`information engine: ${statusName} (${status})`);
    this.name = 'InfoEngineError';
    this.status = status;
    this.statusName = statusName;
  }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX: Record<string, number> = Object.fromEntries([...B64].map((c, i) => [c, i]));

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (b === undefined ? '=' : B64[(n >> 6) & 63]!) + (c === undefined ? '=' : B64[n & 63]!);
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0) throw new InfoEngineError(INVALID_ARGUMENT, 'INVALID_ARGUMENT');
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((text.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    let n = 0;
    for (let k = 0; k < 4; k++) {
      const ch = text[i + k]!;
      const v = ch === '=' ? 0 : B64_INDEX[ch];
      if (v === undefined) throw new InfoEngineError(INVALID_ARGUMENT, 'INVALID_ARGUMENT');
      n = (n << 6) | v;
    }
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type NativeFrame =
  | { kind: 'data'; type: string; codec: number; payload: string; fromBatch: boolean }
  | { kind: 'ack'; ranges: [string, string][] }
  | { kind: 'control'; control: string; token?: string; caps?: Record<'versions' | 'codecs' | 'maxMessageBytes' | 'flags', string> };
type NativeRecordField = { id: number; type: RecordField['type']; value?: string | boolean; mantissa?: string; scale?: number };

function unsupported(): never {
  throw new InfoEngineError(INVALID_ARGUMENT, 'INVALID_ARGUMENT');
}

export function createInfoEngine(native: NativeInvoker | null | undefined): InfoEngine {
  const call = <T>(method: string, args: Record<string, Json> = {}): T => {
    if (!native) throw new InfoEngineError(NOT_AVAILABLE, 'native module not available');
    const r = JSON.parse(native.invoke(method, JSON.stringify(args))) as { ok: true; v: T } | { ok: false; status: number; name: string };
    if (!r.ok) throw new InfoEngineError(r.status, r.name);
    return r.v;
  };
  // Optional diagnostics (C ABI 4 addendum): null instead of an error when the native module is absent, when an older
  // bridge does not know the method (INVALID_ARGUMENT) or when the library predates it (the bridge answers null).
  const optional = <T>(invoke: () => T | null): T | null => {
    if (!native) return null;
    try {
      return invoke();
    } catch (e) {
      if (e instanceof InfoEngineError && (e.status === INVALID_ARGUMENT || e.status === NOT_AVAILABLE)) return null;
      throw e;
    }
  };
  type NativeMemory = Record<keyof EngineMemoryStats, string>;
  const MEMORY_KEYS: ReadonlyArray<keyof EngineMemoryStats> = ['totalBytes', 'codecWorkspaceBytes', 'contextBytes', 'sessionBytes',
    'decodedBytes', 'reassemblyBytes', 'syncBytes', 'queueBytes', 'callBufferBytes', 'peakTotalBytes'];
  const memoryFromNative = (m: NativeMemory | null): EngineMemoryStats | null => {
    if (m === null) return null;
    const out = {} as EngineMemoryStats;
    for (const k of MEMORY_KEYS) out[k] = BigInt(m[k]);
    return out;
  };

  type LibraryInfo = { abiVersion: number; compiledCodecMask: number; practicalCodecMask: number; practicalConfigVersion: number;
    codecLibraryVersions: string; digestProviderName: string };
  let info: LibraryInfo | undefined;
  const libraryInfo = (): LibraryInfo => {
    if (info === undefined) info = call<LibraryInfo>('libraryInfo');
    return info;
  };

  const capsToNative = (c: PeerCapabilities) => ({ versions: c.versions.toString(), codecs: c.codecs.toString(),
    maxMessageBytes: c.maxMessageBytes.toString(), flags: c.flags.toString() });

  const frameFromNative = (f: NativeFrame): InfoEngineFrame => {
    switch (f.kind) {
      case 'data':
        return { kind: 'data', type: BigInt(f.type), codec: f.codec, payload: fromBase64(f.payload), fromBatch: f.fromBatch };
      case 'ack':
        return { kind: 'ack', ranges: f.ranges.map(([lo, hi]) => ({ lo: BigInt(lo), hi: BigInt(hi) })) };
      default: {
        const control = f.control as 'pad' | 'ping' | 'pong' | 'caps' | 'contextOffer' | 'contextState';
        const out: InfoEngineFrame = { kind: 'control', control };
        if (f.token !== undefined) out.token = BigInt(f.token);
        if (f.caps) out.caps = { versions: BigInt(f.caps.versions), codecs: BigInt(f.caps.codecs),
          maxMessageBytes: BigInt(f.caps.maxMessageBytes), flags: BigInt(f.caps.flags) };
        return out;
      }
    }
  };

  const recordToNative = (f: RecordField): Record<string, Json> => {
    switch (f.type) {
      case 'uint':
      case 'sint':
      case 'time':
        return { id: f.id, type: f.type, value: f.value.toString() };
      case 'decimal':
        return { id: f.id, type: f.type, mantissa: f.mantissa.toString(), scale: f.scale };
      case 'bytes':
        return { id: f.id, type: f.type, value: toBase64(f.value) };
      case 'string':
      case 'bool':
        return { id: f.id, type: f.type, value: f.value };
    }
  };

  const recordFromNative = (f: NativeRecordField): RecordField => {
    switch (f.type) {
      case 'uint':
      case 'sint':
      case 'time':
        return { id: f.id, type: f.type, value: BigInt(f.value as string) };
      case 'decimal':
        return { id: f.id, type: 'decimal', mantissa: BigInt(f.mantissa!), scale: f.scale! };
      case 'bytes':
        return { id: f.id, type: 'bytes', value: fromBase64(f.value as string) };
      case 'string':
        return { id: f.id, type: 'string', value: f.value as string };
      case 'bool':
        return { id: f.id, type: 'bool', value: f.value as boolean };
    }
  };

  const createSession = (): InfoEngineSession => {
    let handle: number | null = call<number>('sessionCreate');
    const s = (method: string, args: Record<string, Json> = {}) => {
      if (handle === null) throw new InfoEngineError(INVALID_ARGUMENT, 'INVALID_ARGUMENT');
      return call<unknown>(method, { ...args, session: handle });
    };
    const session: InfoEngineSession = {
      setLocalCodecs: (mask) => void s('setLocalCodecs', { mask }),
      configurePractical: (budget) => void s('configurePractical', { memoryBudgetBytes: budget === undefined ? null : budget.toString() }),
      codecMemoryBytes: () => BigInt(s('codecMemoryBytes') as string),
      releaseCodecMemory: () => void s('releaseCodecMemory'),
      memoryBytes: () => {
        const v = optional(() => s('memoryBytes') as string | null);
        return v === null ? null : BigInt(v);
      },
      setLimits: (l) => void s('setLimits', { ...l }),
      applyPeerCapabilities: (caps) => void s('applyPeerCapabilities', capsToNative(caps)),
      peerCodecs: () => s('peerCodecs') as number,
      addContext: (slot, content, o) => void s('addContext', { slot: slot.toString(), content: toBase64(content),
        zstdDictionary: o?.zstdDictionary ? toBase64(o.zstdDictionary) : null, dynamic: o?.dynamic ?? false }),
      addOfferedContext: (slot, flags, token16, key, content) => void s('addOfferedContext', { slot: slot.toString(), flags,
        token16: toBase64(token16), key: toBase64(key), content: toBase64(content) }),
      removeContext: (slot) => void s('removeContext', { slot: slot.toString() }),
      setDefaults: (d) => void s('setDefaults', { defaultContext: (d.defaultContext ?? 0n).toString(),
        defaultContextUtext: (d.defaultContextUtext ?? 0n).toString(), utextPageKind: d.utextPageKind ?? 0, utextPageParam: d.utextPageParam ?? 0 }),
      newPacket: () => {
        const ops: Record<string, Json>[] = [];
        const builder: PacketBuilder = {
          data: (payload, type, o) => {
            ops.push({ op: 'data', payload: toBase64(payload), type: BigInt(type).toString(), codec: o?.codec ?? 255,
              context: (o?.context ?? -1n).toString(), checkBytes: o?.checkBytes ?? 0 });
            return builder;
          },
          dataSelected: () => unsupported(),
          dataPractical: (payload, type, family, linkClass) => {
            ops.push({ op: 'practical', payload: toBase64(payload), type: BigInt(type).toString(), family, linkClass });
            return builder;
          },
          ack: (ranges) => {
            ops.push({ op: 'ack', ranges: ranges.map((r) => [r.lo.toString(), r.hi.toString()]) });
            return builder;
          },
          ping: (token) => {
            ops.push({ op: 'ping', token: token.toString() });
            return builder;
          },
          localCapabilities: () => {
            ops.push({ op: 'caps' });
            return builder;
          },
          seal: (transport: SecureTransport, sessionId, direction, sequence, o) => {
            const ad = fromBase64(call<string>('associatedData', { sessionId: toBase64(sessionId), direction, sequence: sequence.toString() }));
            const plaintext = fromBase64(s('buildPacket', { ops, padToPadme: o?.padToPadme ?? false }) as string);
            return transport.seal(ad, sequence, plaintext);
          },
        };
        return builder;
      },
      openAndDecode: (transport, sessionId, direction, sequence, wire) => {
        const ad = fromBase64(call<string>('associatedData', { sessionId: toBase64(sessionId), direction, sequence: sequence.toString() }));
        const plaintext = transport.open(ad, sequence, wire);
        if (plaintext === null) throw new InfoEngineError(18, 'AUTH_FAILED');
        return (s('decodeFrames', { plaintext: toBase64(plaintext) }) as NativeFrame[]).map(frameFromNative);
      },
      close: () => {
        if (handle !== null) call('sessionClose', { session: handle });
        handle = null;
      },
    };
    return session;
  };

  return {
    encodeRecord: (kind, fields) => {
      const r = call<string | null>('encodeRecord', { kind, fields: fields.map(recordToNative) });
      return r === null ? null : fromBase64(r);
    },
    decodeRecord: (record) => {
      const r = call<{ kind: number; fields: NativeRecordField[] }>('decodeRecord', { record: toBase64(record) });
      return { kind: r.kind, fields: r.fields.map(recordFromNative) };
    },
    isAvailable: () => {
      try {
        return native ? call<boolean>('isAvailable') : false;
      } catch {
        return false;
      }
    },
    abiVersion: () => libraryInfo().abiVersion,
    compiledCodecMask: () => libraryInfo().compiledCodecMask,
    practicalCodecMask: () => libraryInfo().practicalCodecMask,
    practicalConfigVersion: () => libraryInfo().practicalConfigVersion,
    codecLibraryVersions: () => libraryInfo().codecLibraryVersions,
    digestProviderName: () => call<{ digestProviderName: string }>('libraryInfo').digestProviderName,
    createSession,
    engineMemory: () => memoryFromNative(optional(() => call<NativeMemory | null>('engineMemory'))),
    resetMemoryPeak: () => optional(() => call<boolean>('resetMemoryPeak')) === true,
    padmeLength: (length) => call<number>('padmeLength', { length }),
    measureDevice: () => unsupported(),
    contextToken: (key, slot, flags, content) =>
      fromBase64(call<string>('contextToken', { key: toBase64(key), slot: slot.toString(), flags, content: toBase64(content) })),
    objectIdOfFile: () => unsupported(),
    syncEncodeFile: (): SyncEncodeResult => unsupported(),
    syncApplyFile: (): SyncApplyResult => unsupported(),
  };
}
