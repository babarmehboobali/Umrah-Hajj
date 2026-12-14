/**
 * rm-ie-v1 group text sidecar runtime (SmartPath SDK documentation/SECURE_TRANSPORT_ADAPTER.md, R4, sections 6 to 9).
 *
 * Required lazily only (P2PMeshBridge.start, behind SMARTPATH_ENGINE_ENABLED, and the QA self-test). It owns the
 * group root key, one sender epoch, the receiver session LRU, the persisted replay window and the in-memory record of
 * member adverts. It never changes, delays or hides a message that carries smazB64: that text is displayed first and
 * the engine copy is verified afterwards (shadow), feeding counters only.
 */
import { Platform } from 'react-native';
import type { InfoEngine } from '@modules/smartpath-infoengine/src/infoengine';
import {
  advertFields,
  createGroupTransport,
  deriveGroupRootKey,
  EngineFrameCaps,
  engineAdvertMask,
  fitsIeBudget,
  groupLoopbackSelfTest,
  GroupTextReceiver,
  GroupTextSender,
  IE_BODY_KEY,
  isValidBodyId,
  parseIeField,
  ReplayStore,
  type GroupCrypto,
  type GroupOpenResult,
  type GroupRootKey,
  type IeFieldV1,
  type KvPort,
} from '@modules/smartpath-infoengine/src/group';
import { SMARTPATH_ENGINE_ENABLED } from '@/config/featureFlags';
import { IE_GROUP_PROFILE_V1_APPROVED } from '@/mesh/EngineFramePolicy';
import { isReservedGroupKey } from '@/mesh/reservedGroupKey';
import type { MeshGroup } from '@/types';
import { nobleGroupCrypto, secureKvPort } from './ieGroupCrypto';

/** What takeInbound hands to deliver: the outer `_ie` value of an own-group chat body that met every precondition. */
export interface InboundIe {
  readonly field: unknown;
}

export type IeDisplayResult = { kind: 'text'; text: string; wireBytes: number } | { kind: 'replay' } | { kind: 'fail'; reason: string };

export interface GroupIeRuntime {
  /** 1 only while every advert condition holds (section 8.1) and the current group key is usable; otherwise 0. */
  readonly advertMask: 0 | 1;
  helloFields(helloIndex: number): { ief?: 1 };
  readonly engineCaps: EngineFrameCaps;
  /** Seals text for this body; null (message goes without `_ie`) on any skip. Applies fitsIeBudget to {...body, _ie}. */
  sealGroupText(bodyId: string, text: string, body: Record<string, unknown>): IeFieldV1 | null;
  /** Always deletes `_ie` from the body; returns it only when bound, group text (no `to`, no capFor) and well formed. */
  takeInbound(body: Record<string, unknown>, bound: boolean): InboundIe | undefined;
  /** Shadow verification after display: deferred, never throws, counters only. */
  observe(i: InboundIe & { senderId: number; bodyId: string; expectedText: string }): void;
  /** Engine-only body: open, persist the window, then return the text (or replay / fail). Never throws. */
  openForDisplay(i: InboundIe & { senderId: number; bodyId: string }): Promise<IeDisplayResult>;
  /** Synchronous open that marks the window in memory only (no persistence). Used by observe and the QA self-test. */
  openNow(i: InboundIe & { senderId: number; bodyId: string }): GroupOpenResult;
  switchGroup(group: Pick<MeshGroup, 'groupKeyBase64'>): void;
  counters(): Readonly<Record<string, number>>;
  /** The replay window as stored (QA self-test: re-create the store from its JSON). */
  replayJSON(): string;
  close(): Promise<void>;
}

export interface BuildGroupIeRuntimeOptions {
  engine: InfoEngine;
  crypto: GroupCrypto;
  replay: ReplayStore;
  groupKeyBase64: string;
  memberId: number;
  now?: () => number;
  /** Platform, library, store and loopback checks already passed (createGroupIeRuntime). 0 keeps adverts off. */
  baseMask: 0 | 1;
  isReserved?: (k: string) => boolean;
  /** Deferral used by observe (tests may pass a synchronous one). */
  defer?: (fn: () => void) => void;
}

function deriveRoot(crypto: GroupCrypto, key: string, isReserved: (k: string) => boolean): GroupRootKey | null {
  try {
    return deriveGroupRootKey(crypto, key, isReserved);
  } catch {
    return null; // reserved (public Nearby, friend-carry) or too short: no advert, no seal, no open
  }
}

const isMemberId = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 0xffff;

/**
 * Builds a runtime from parts. Returns null when the group key is reserved or too short, or memberId is not 1..65535.
 * createGroupIeRuntime is the production entry point; the QA self-test uses this with a throwaway key and memory store.
 */
export function buildGroupIeRuntime(o: BuildGroupIeRuntimeOptions): GroupIeRuntime | null {
  const { engine, crypto, replay, memberId } = o;
  const now = o.now ?? Date.now;
  const isReserved = o.isReserved ?? ((k: string) => isReservedGroupKey(k));
  const defer = o.defer ?? ((fn: () => void) => void setTimeout(fn, 0));
  if (!isMemberId(memberId)) return null;
  let root = deriveRoot(crypto, o.groupKeyBase64, isReserved);
  if (!root) return null;

  const counts: Record<string, number> = {};
  const count = (k: string): void => {
    counts[k] = (counts[k] ?? 0) + 1;
  };
  const engineCaps = new EngineFrameCaps();
  let closed = false;
  let sender: GroupTextSender | null = null;
  let receiver: GroupTextReceiver | null = null;

  const closeParts = (): void => {
    try {
      sender?.close();
    } catch {
      // nothing to undo
    }
    try {
      receiver?.close();
    } catch {
      // nothing to undo
    }
    sender = null;
    receiver = null;
  };
  const openParts = (r: GroupRootKey): void => {
    const transport = createGroupTransport({ crypto, root: r, replay, now });
    sender = new GroupTextSender({
      engine,
      transport,
      selfMemberId: memberId,
      randomBytes: (n) => crypto.randomBytes(n),
      now,
      profileApproved: IE_GROUP_PROFILE_V1_APPROVED,
    });
    receiver = new GroupTextReceiver({ engine, transport });
  };
  openParts(root);

  const usable = (): boolean => !closed && root !== null && sender !== null && receiver !== null;

  const openNow = (i: InboundIe & { senderId: number; bodyId: string }): GroupOpenResult => {
    const r = receiver;
    if (closed || !root || !r) return { ok: false, reason: 'not-ready' };
    try {
      const res = r.open(i.field, i.senderId, i.bodyId);
      if (res.ok && res.text.length === 0) return { ok: false, reason: 'decode' };
      return res;
    } catch {
      return { ok: false, reason: 'decode' };
    }
  };

  const runtime: GroupIeRuntime = {
    get advertMask(): 0 | 1 {
      return o.baseMask === 1 && usable() ? 1 : 0;
    },
    engineCaps,
    helloFields(helloIndex: number) {
      return advertFields(runtime.advertMask, helloIndex);
    },
    sealGroupText(bodyId, text, body) {
      try {
        const s = sender;
        if (!usable() || !s) {
          count('send-skip-disabled');
          return null;
        }
        // Invariant 4.4.1: a body carrying `_ie` always also carries smazB64 (non-empty) and origBytes.
        if (typeof body.smazB64 !== 'string' || body.smazB64.length === 0 || typeof body.origBytes !== 'number') {
          count('send-skip-no-smaz');
          return null;
        }
        if (body.to !== undefined || body.capFor !== undefined || body.e2e !== undefined) {
          count('send-skip-scope');
          return null;
        }
        const f = s.seal(bodyId, text);
        if (!f) {
          count('send-skip-' + String(s.lastSkip ?? 'seal-error'));
          return null;
        }
        if (!fitsIeBudget({ ...body, [IE_BODY_KEY]: f })) {
          count('send-skip-budget');
          return null;
        }
        count('sealed');
        return f;
      } catch {
        count('send-skip-seal-error');
        return null;
      }
    },
    takeInbound(body, bound) {
      const has = Object.prototype.hasOwnProperty.call(body, IE_BODY_KEY);
      const field = body[IE_BODY_KEY];
      delete body[IE_BODY_KEY];
      if (!has) return undefined;
      if (!usable()) return void count('skipped-disabled');
      if (!bound) return void count('skipped-binding');
      if (body.to !== undefined) return void count('skipped-dm');
      if (body.capFor !== undefined) return void count('skipped-capfor');
      if (!isValidBodyId(body.id)) return void count('skipped-body-id');
      if (!parseIeField(field)) return void count('skipped-malformed');
      return { field };
    },
    openNow,
    observe(i) {
      try {
        if (!usable()) return void count('skipped-disabled');
        defer(() => {
          try {
            const r = openNow(i);
            if (r.ok) count(r.text === i.expectedText ? 'match' : 'mismatch');
            else count(r.reason);
            if (!closed) {
              void replay.flush().catch(() => {
                count('persist-failed-shadow');
              });
            }
          } catch {
            count('observe-error');
          }
        });
      } catch {
        count('observe-error');
      }
    },
    async openForDisplay(i) {
      try {
        const r = openNow(i);
        if (!r.ok) {
          count(r.reason);
          if (r.reason === 'replay') return { kind: 'replay' };
          return { kind: 'fail', reason: r.reason };
        }
        try {
          await replay.flush(); // the window is on disk before the text is used (loss over a replayed display)
        } catch {
          count('persist-failed');
          return { kind: 'fail', reason: 'persist-failed' };
        }
        if (closed) {
          count('closed');
          return { kind: 'fail', reason: 'closed' };
        }
        count('engine-display');
        return { kind: 'text', text: r.text, wireBytes: r.wireBytes };
      } catch {
        count('display-error');
        return { kind: 'fail', reason: 'display-error' };
      }
    },
    switchGroup(group) {
      if (closed) return;
      closeParts();
      engineCaps.clear();
      root = deriveRoot(crypto, group.groupKeyBase64, isReserved);
      if (root) openParts(root);
      count('group-switch');
    },
    counters() {
      return { ...counts, advertMask: runtime.advertMask };
    },
    replayJSON() {
      return replay.toJSON();
    },
    async close() {
      if (closed) return;
      closed = true;
      engineCaps.clear();
      try {
        await replay.flush();
      } catch {
        // dirty marks stay in memory only; the next launch starts from the last good write
      }
      closeParts();
    },
  };
  return runtime;
}

export interface CreateGroupIeRuntimeDeps {
  engine?: InfoEngine;
  kv?: KvPort;
  crypto?: GroupCrypto;
  now?: () => number;
}

/**
 * Production entry point (awaited in P2PMeshBridge.start). Null unless the build flag is on, the phone is Android,
 * the engine is available and matches GROUP_PROFILE_V1, the key is not reserved, the replay store loaded and the
 * startup loopback passed. Never throws.
 */
export async function createGroupIeRuntime(group: MeshGroup, memberId: number, deps: CreateGroupIeRuntimeDeps = {}): Promise<GroupIeRuntime | null> {
  try {
    if (!SMARTPATH_ENGINE_ENABLED) return null;
    if (Platform.OS !== 'android') return null;
    if (!isMemberId(memberId)) return null;
    const engine =
      deps.engine ?? (require('@modules/smartpath-infoengine') as typeof import('@modules/smartpath-infoengine')).getInfoEngine();
    if (!engine.isAvailable()) return null;
    if (engineAdvertMask(engine) !== 1) return null;
    const crypto = deps.crypto ?? nobleGroupCrypto;
    const now = deps.now ?? Date.now;
    if (!deriveRoot(crypto, group.groupKeyBase64, (k) => isReservedGroupKey(k))) return null;
    const replay = await ReplayStore.load(deps.kv ?? secureKvPort, now());
    if (!replay.ready) return null;
    if (!groupLoopbackSelfTest(engine, crypto).ok) return null;
    return buildGroupIeRuntime({ engine, crypto, replay, groupKeyBase64: group.groupKeyBase64, memberId, now, baseMask: 1 });
  } catch {
    return null;
  }
}
