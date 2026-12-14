/**
 * Text reliability batch 1 (group lane, deterministic, host only). A public group text is sent while no phone is in
 * range, then the link returns (a) while an outbox flush is in flight, (b) inside the 2 s cooldown right after a flush,
 * (b2) with no recent flush, (c) after a cold reconnect that retired the old radio session. Each scenario records the
 * stages in order: (3) queue wake, (4) frame handed to a usable link, (5) recipient persisted, (6) matching ACK applied
 * and the sender's tick shows Delivered. The first stage that is not reached within the budget fails the test.
 *
 * Production logic: real P2PMeshController (createAndStartGroup), real outbox store, real native peer-state handler
 * (captured from the mocked native module), real ACK ingress (processFrame). The radio below `transmit` and the remote
 * recipient are simulated: a frame handed to a usable link is persisted by the recipient, which then sends an ACK.
 * Scenario R covers the recipient's own ordering of persistence and ACK with the real receive path.
 *
 * Text reliability gate (owner corrections M1/M2, 2026-12-07): this file is a copy of that harness plus the gate
 * regressions below it.
 */
(globalThis as any).__DEV__ = false;
let peerListener: ((ev: Record<string, unknown>) => void) | undefined;
const native = {
  isAvailable: () => true,
  startMesh: jest.fn(async () => ({ ok: true, errors: {} })),
  stopMesh: jest.fn(async () => {}),
  broadcastPayload: jest.fn(async () => 0),
  sendPayloadTo: jest.fn(async () => 0),
  noteEngineRunning: jest.fn(async () => {}),
  setWifiDirectEnabled: jest.fn(async () => ({ ok: true })),
  addBeaconListener: () => ({ remove: () => {} }),
  addPayloadListener: () => ({ remove: () => {} }),
  addPeerStateListener: (cb: (ev: Record<string, unknown>) => void) => { peerListener = cb; return { remove: () => {} }; },
  addRadioErrorListener: () => ({ remove: () => {} }),
  addRadioStateListener: () => ({ remove: () => {} }),
  updateBeaconPayload: jest.fn(async () => {}),
  setDutyCycleMode: jest.fn(async () => {}),
  setCommunityRelayEnabled: jest.fn(async () => {}),
  getRadioState: jest.fn(async () => null),
  getLinks: jest.fn(async () => ({})),
};
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: native }), { virtual: true });
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('@noble/hashes/crypto', () => jest.requireActual('../node_modules/@noble/hashes/crypto.js'));
jest.mock('expo-battery', () => ({ getBatteryLevelAsync: jest.fn(async () => 0.8), getBatteryStateAsync: jest.fn(async () => 1), addBatteryLevelListener: jest.fn(() => ({ remove: jest.fn() })), addBatteryStateListener: jest.fn(() => ({ remove: jest.fn() })), BatteryState: { CHARGING: 2, FULL: 3 } }), { virtual: true });
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: false, isInternetReachable: false })), addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })) }), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }), { virtual: true });

import '../src/polyfills';
import { createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { makeAckBody, makeFrame, wireBindingFor, WIRE_BINDING_KEY, type MeshChannel, type WireFrame } from '../src/mesh/MeshProtocol';
import { tickState } from '../src/mesh/ChatModel';
import { useMeshStore } from '../src/store/useMeshStore';
import { useMeshLinkStore } from '../src/store/useMeshLinkStore';
import { persistStateStorage } from '../src/store/persistStorage';
import { mediaStore } from '../src/engines/MediaStore';

const ctl = p2pMeshController as any;
const OTHER = 4343;
let key = '';
type Body = Record<string, any>;

async function ownFrame(ch: MeshChannel, body: Body, from = OTHER): Promise<WireFrame> {
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify({ ...body, [WIRE_BINDING_KEY]: wireBindingFor(ch) })), key, from);
  return makeFrame(env.nonceHex, from, ch, env);
}

const STAGES = ['wake', 'transmitted', 'persisted', 'receipt', 'delivered'] as const;
type Stage = typeof STAGES[number];

/** Simulated radio + recipient around the real controller. */
class Harness {
  linkUp = false;
  linkReturnAt = 0;
  hold: { id: string; until: Promise<void> } | null = null;
  wire: { id: string; links: number; at: number }[] = [];
  persisted = new Set<string>();
  acked = new Set<string>();
  forceCalls: number[] = [];
  spies: jest.SpyInstance[] = [];
  constructor() {
    const flush = ctl.flushOutbox.bind(ctl);
    this.spies.push(jest.spyOn(ctl, 'flushOutbox').mockImplementation(async (force: unknown) => {
      if (force === true) this.forceCalls.push(Date.now());
      return flush(force);
    }));
    this.spies.push(jest.spyOn(ctl, 'transmit').mockImplementation(async (ch: unknown, body: unknown) => {
      const id = (body as { id?: string }).id;
      if ((ch !== 'chat' && ch !== 'photo') || typeof id !== 'string') return 0;
      const links = this.linkUp ? 1 : 0;
      this.wire.push({ id, links, at: Date.now() });
      // Only the held call itself waits (e.g. the retired session's broadcast); a later transmit of the same id is a new call.
      if (this.hold?.id === id) { const held = this.hold; this.hold = null; await held.until; }
      if (links > 0) this.persisted.add(id); // the remote recipient stores what a usable link carried
      return links;
    }));
    this.spies.push(jest.spyOn(ctl, 'sendHello').mockImplementation(async () => undefined));
    this.spies.push(jest.spyOn(ctl, 'flushDtnRelay').mockImplementation(async () => undefined));
    this.spies.push(jest.spyOn(ctl, 'offerGroupHistory').mockImplementation(async () => undefined));
  }
  restore() { for (const s of this.spies) s.mockRestore(); }
  /** What the native module reports when a Nearby link becomes usable again. */
  linkReturns() {
    this.linkUp = true;
    this.linkReturnAt = Date.now();
    peerListener?.({ state: 'connected', transport: 'nearby', peerId: 'peerA' });
  }
  async deliverReceipts() {
    for (const id of this.persisted) {
      if (this.acked.has(id)) continue;
      this.acked.add(id);
      await ctl.processFrame(await ownFrame('ack', makeAckBody([id], OTHER, 'Other') as unknown as Body), 'peerA', 'nearby');
    }
  }
  /** First time (ms after link return) each stage was reached for `id`. */
  reached(id: string, at: Partial<Record<Stage, number>>) {
    const rel = (t: number) => t - this.linkReturnAt;
    const wake = this.forceCalls.find(t => t >= this.linkReturnAt);
    if (at.wake === undefined && wake !== undefined) at.wake = rel(wake);
    const tx = this.wire.find(w => w.id === id && w.links > 0);
    if (at.transmitted === undefined && tx) at.transmitted = rel(tx.at);
    if (at.persisted === undefined && this.persisted.has(id)) at.persisted = rel(Date.now());
    const item = useMeshLinkStore.getState().outbox.find(i => i.msgId === id);
    const delivery = useMeshLinkStore.getState().deliveries[id];
    if (at.receipt === undefined && (delivery?.ackedBy.includes(OTHER) || item?.ackedBy.includes(OTHER))) at.receipt = rel(Date.now());
    if (at.delivered === undefined && tickState(delivery as never) === 'delivered') at.delivered = rel(Date.now());
  }
  /** Drives fake time in 250 ms steps; the controller's 5 s outbox tick is driven here (its real interval is cleared). */
  async drive(id: string, horizonMs: number, startOffset = 0): Promise<Partial<Record<Stage, number>>> {
    const at: Partial<Record<Stage, number>> = {};
    for (let t = startOffset; t <= horizonMs; t += 250) {
      if (t > startOffset) await jest.advanceTimersByTimeAsync(250);
      if (t > startOffset && (t - startOffset) % 5_000 === 0) await ctl.flushOutbox(false);
      await this.deliverReceipts();
      this.reached(id, at);
      if (at.delivered !== undefined) break;
    }
    return at;
  }
}

function expectStagesWithin(at: Partial<Record<Stage, number>>, budgetMs: number) {
  for (const stage of STAGES) {
    const t = at[stage];
    if (t === undefined || t > budgetMs) {
      throw new Error(`first missing stage: ${stage} — not reached within ${budgetMs} ms after the link returned ` +
        `(reached at ${t === undefined ? 'never within the horizon' : `${t} ms`}); timeline ${JSON.stringify(at)}`);
    }
  }
}

const textId = async (text: string) => {
  const m = await p2pMeshController.sendTextMessage(text);
  expect(m).toBeTruthy();
  return m!.id;
};

beforeAll(async () => {
  jest.useRealTimers();
  const group = await createAndStartGroup('Text reliability batch 1', {});
  key = group.groupKeyBase64;
  expect(ctl.running).toBe(true);
  // Let start()'s 1.5 s hello and 2.5 s startup flush fire, then drive the outbox tick by hand under fake time.
  await new Promise(resolve => setTimeout(resolve, 2_700));
  for (const t of ctl.timers) clearInterval(t);
  ctl.timers = [];
  expect(peerListener).toBeDefined();
}, 20_000);
afterAll(() => stopMeshSession());

let h: Harness;
beforeEach(() => {
  jest.useFakeTimers();
  useMeshLinkStore.setState({ outbox: [], deliveries: {} });
  useMeshLinkStore.getState().heardMember({ memberId: OTHER, lastHeardMs: Date.now() });
  clearTimeout(ctl.outboxWakeTimer);
  ctl.outboxWakeTimer = undefined;
  ctl.outboxWake = undefined;
  ctl.flushing = false;
  ctl.lastFlushMs = 0;
  ctl.ackLimiter = new (ctl.ackLimiter.constructor)(3000);
  h = new Harness();
});
afterEach(() => {
  h.restore();
  jest.useRealTimers();
});

// Budget: a link that is usable again should carry the queued text by the controller's own 2 s wake (one second of
// slack for the ACK round trip). Today's fall-back is the 15 s retry interval (30–60 s after three attempts).
const BUDGET_MS = 3_000;

// ==================================================================================================================
// TEXT RELIABILITY GATE, owner corrections M1 and M2 (2026-12-07), group lane. Harness above: copied unchanged from
// __tests__/textReliabilityGroupBatch1.test.ts (real controller, real receive path, real stores; the radio below
// `transmit` is simulated and reports how many links each ACK reached). Required regressions T6, T7 and T8 for the
// group lane and the verifier probe C4-G1. Tests marked [guard] already pass before the change and must keep passing.
// The batch 1 guard (R2) for an ACK that DID reach a link and was then lost stays `test.failing` (owner decision).
// ==================================================================================================================
import { __setSecureDbOpener, secureStorageStatus } from '../src/store/secureKv';
import AsyncStorage from '@react-native-async-storage/async-storage';

const storedRows = (id: string) => useMeshStore.getState().messages.filter(m => m.id === id).length;
/** Records every ACK the real sendAck hands to `transmit`, with the number of links the simulated radio reports. */
function ackTransmits(linksFor: () => number) {
  const calls: { ids: string[]; links: number; at: number }[] = [];
  const spy = h.spies[1] as jest.SpyInstance;
  const previous = spy.getMockImplementation()!;
  spy.mockImplementation(async (ch: unknown, body: unknown, ...rest: unknown[]) => {
    if (ch !== 'ack') return previous(ch, body, ...rest);
    const links = linksFor();
    calls.push({ ids: (body as { for?: string[] }).for ?? [], links, at: Date.now() });
    return links;
  });
  return calls;
}
const copy = (id: string, text: string) => ownFrame('chat', { id, text });

describe('M1 group: only an ACK that reached a link starts the 3 s ACK spacing', () => {
  test('M1-G1 (C4-G1) an ACK handed to zero links does not suppress the ACK for the sender retry 2 s later', async () => {
    let links = 0;
    const calls = ackTransmits(() => links);
    await ctl.processFrame(await copy('g-zero-link-ack', 'ack had no link'), 'peerA', 'nearby');
    expect(storedRows('g-zero-link-ack')).toBe(1);
    expect(calls).toEqual([expect.objectContaining({ links: 0 })]);
    await jest.advanceTimersByTimeAsync(2_000);
    links = 1; // the link is back; the sender's forced retry arrives
    await ctl.processFrame(await copy('g-zero-link-ack', 'ack had no link'), 'peerA', 'nearby');
    expect(calls.filter(c => c.links > 0)).toHaveLength(1);
    expect(storedRows('g-zero-link-ack')).toBe(1);
  });

  test('M1-G2 (C4-G2) [guard] [T6] an ACK that reached a link spaces repeated copies (one per 3 s); a delayed copy is answered again; one row', async () => {
    const calls = ackTransmits(() => 1);
    for (let i = 0; i < 5; i++) {
      await ctl.processFrame(await copy('g-dup-gate', 'dup'), 'peerA', 'nearby');
      await jest.advanceTimersByTimeAsync(400);
    }
    expect(storedRows('g-dup-gate')).toBe(1);
    expect(calls).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(60_000);
    await ctl.processFrame(await copy('g-dup-gate', 'dup'), 'peerA', 'nearby'); // delayed copy
    expect(storedRows('g-dup-gate')).toBe(1);
    expect(calls).toHaveLength(2);
    expect(calls.every(c => c.ids.length === 1 && c.ids[0] === 'g-dup-gate')).toBe(true);
  });

  test('M1-G3 [guard] [T6] an ACK for an id this phone never sent changes no delivery state', async () => {
    ackTransmits(() => 1);
    await ctl.processFrame(await copy('g-late', 'once'), 'peerA', 'nearby');
    const before = JSON.stringify(useMeshLinkStore.getState().deliveries);
    await ctl.processFrame(await ownFrame('ack', makeAckBody(['never-sent-id'], OTHER, 'Other') as unknown as Body), 'peerA', 'nearby');
    expect(JSON.stringify(useMeshLinkStore.getState().deliveries)).toBe(before);
    expect(storedRows('g-late')).toBe(1);
  });
});

describe('T7 group: storage failure followed by successful retransmission', () => {
  test('T7-a [guard] no ACK while the store write fails; after recovery one row and exactly one ACK; a copy 1 s later is not ACKed again', async () => {
    const calls = ackTransmits(() => 1);
    const write = jest.spyOn(persistStateStorage, 'setItem').mockImplementation(async () => false);
    try {
      await ctl.processFrame(await copy('g-store-fails', 'disk full'), 'peerA', 'nearby');
      expect(calls).toHaveLength(0);
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await copy('g-store-fails', 'disk full'), 'peerA', 'nearby');
      expect(calls).toHaveLength(0); // still failing: still no ACK
      write.mockRestore();
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await copy('g-store-fails', 'disk full'), 'peerA', 'nearby');
      expect(calls).toEqual([expect.objectContaining({ ids: ['g-store-fails'], links: 1 })]);
      expect(storedRows('g-store-fails')).toBe(1);
      await jest.advanceTimersByTimeAsync(1_000);
      await ctl.processFrame(await copy('g-store-fails', 'disk full'), 'peerA', 'nearby');
      expect(calls).toHaveLength(1);
      expect(storedRows('g-store-fails')).toBe(1);
    } finally {
      write.mockRestore();
    }
  });

  test('T7-b storage failure, then the first ACK after recovery reaches no link: the next retry 2 s later is ACKed once', async () => {
    let links = 0;
    const calls = ackTransmits(() => links);
    const write = jest.spyOn(persistStateStorage, 'setItem').mockImplementation(async () => false);
    try {
      await ctl.processFrame(await copy('g-store-then-zero-link', 'disk full, then no link'), 'peerA', 'nearby');
      expect(calls).toHaveLength(0);
      write.mockRestore();
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await copy('g-store-then-zero-link', 'disk full, then no link'), 'peerA', 'nearby');
      expect(calls).toEqual([expect.objectContaining({ links: 0 })]);
      await jest.advanceTimersByTimeAsync(2_000);
      links = 1;
      await ctl.processFrame(await copy('g-store-then-zero-link', 'disk full, then no link'), 'peerA', 'nearby');
      expect(calls.filter(c => c.links > 0)).toHaveLength(1);
      expect(storedRows('g-store-then-zero-link')).toBe(1);
    } finally {
      write.mockRestore();
    }
  });
});

describe('C5 group: restart recovery', () => {
  test('C5-G1 [guard] recipient restart after a durable store with a lost ACK: the sender retry gives one row and a fresh ACK', async () => {
    const calls = ackTransmits(() => 1);
    await ctl.processFrame(await copy('g-restart', 'before crash'), 'peerA', 'nearby');
    expect(calls).toHaveLength(1); // reached a link, lost in the air
    ctl.seenMessages = new (ctl.seenMessages.constructor)(2000, 6 * 60 * 60 * 1000);
    ctl.storedForAck = new (ctl.storedForAck.constructor)(2000, 6 * 60 * 60 * 1000);
    ctl.ackLimiter = new (ctl.ackLimiter.constructor)(3000);
    await useMeshStore.persist.rehydrate();
    await jest.advanceTimersByTimeAsync(4_000);
    await ctl.processFrame(await copy('g-restart', 'before crash'), 'peerA', 'nearby');
    expect(storedRows('g-restart')).toBe(1);
    expect(calls).toHaveLength(2);
  });
});

describe('C2/C3 group media: ACK only after the photo or voice message is saved and durably stored', () => {
  test('C2-G2 a group photo whose save fails is neither stored nor ACKed; the retry after recovery is stored once and ACKed once', async () => {
    const calls = ackTransmits(() => 1);
    const save = jest.spyOn(mediaStore, 'saveBinary').mockRejectedValueOnce(new Error('disk full')).mockResolvedValue('file:///g-photo.jpg' as never);
    const photo = { id: 'g-photo-fail', jpg: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldY', w: 1, h: 1 };
    try {
      await ctl.processFrame(await ownFrame('photo', photo), 'peerA', 'nearby').catch(() => undefined);
      expect(storedRows('g-photo-fail')).toBe(0);
      expect(calls).toHaveLength(0);
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await ownFrame('photo', photo), 'peerA', 'nearby');
      expect(storedRows('g-photo-fail')).toBe(1);
      expect(calls).toEqual([expect.objectContaining({ ids: ['g-photo-fail'], links: 1 })]);
      await jest.advanceTimersByTimeAsync(1_000);
      await ctl.processFrame(await ownFrame('photo', photo), 'peerA', 'nearby'); // a copy inside 3 s: no second ACK or row
      expect(storedRows('g-photo-fail')).toBe(1);
      expect(calls).toHaveLength(1);
    } finally { save.mockRestore(); }
  });

  test('C2-G2v a group voice message whose save fails is neither stored nor ACKed; the retry after recovery is stored once and ACKed once', async () => {
    const calls = ackTransmits(() => 1);
    const save = jest.spyOn(mediaStore, 'saveText').mockRejectedValueOnce(new Error('disk full')).mockResolvedValue('file:///g-voice.opus64' as never);
    const voice = { id: 'g-voice-fail', opusBase64: 'T3B1c0hlYWQ=', durationSec: 1, opusBytes: 8 };
    try {
      await ctl.processFrame(await ownFrame('voice', voice), 'peerA', 'nearby').catch(() => undefined);
      expect(storedRows('g-voice-fail')).toBe(0);
      expect(calls).toHaveLength(0);
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await ownFrame('voice', voice), 'peerA', 'nearby');
      expect(storedRows('g-voice-fail')).toBe(1);
      expect(calls).toEqual([expect.objectContaining({ ids: ['g-voice-fail'], links: 1 })]);
    } finally { save.mockRestore(); }
  });

  test('C2-G2s a group photo that is saved and stored is ACKed once, and only after the store', async () => {
    const order: string[] = [];
    const calls = ackTransmits(() => { order.push(storedRows('g-photo-ok') ? 'ack-after-store' : 'ack-before-store'); return 1; });
    const save = jest.spyOn(mediaStore, 'saveBinary').mockResolvedValue('file:///g-photo-ok.jpg' as never);
    try {
      await ctl.processFrame(await ownFrame('photo', { id: 'g-photo-ok', jpg: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldY', w: 1, h: 1 }), 'peerA', 'nearby');
      expect(storedRows('g-photo-ok')).toBe(1);
      expect(calls).toHaveLength(1);
      expect(order).toEqual(['ack-after-store']);
    } finally { save.mockRestore(); }
  });
});

describe('T8 group: encrypted-storage failure without plaintext fallback', () => {
  test('T8-G with no working encrypted storage a received group text is never written in plaintext and is not ACKed', async () => {
    const calls = ackTransmits(() => 1);
    __setSecureDbOpener(async () => { throw new Error('sqlcipher missing: encrypted storage unavailable on this phone'); });
    try {
      await ctl.processFrame(await copy('g-plain', 'where is this kept?'), 'peerA', 'nearby');
      expect(secureStorageStatus().mode).toBe('locked'); // P0-A / A2: locked, never a plaintext fallback
      const name = useMeshStore.persist.getOptions().name!;
      const plain = async () => String(await AsyncStorage.getItem(name) ?? '');
      expect(await plain()).not.toContain('g-plain');
      expect(calls).toHaveLength(0);
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await copy('g-plain', 'where is this kept?'), 'peerA', 'nearby'); // the sender retries
      expect(await plain()).not.toContain('g-plain');
      expect(calls).toHaveLength(0);
    } finally {
      __setSecureDbOpener(null);
    }
  });
});
