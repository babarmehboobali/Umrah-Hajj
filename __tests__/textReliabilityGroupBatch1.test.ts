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

describe('group text, link returns', () => {
  test('control: with the link already usable every stage completes at once (validates the harness)', async () => {
    h.linkReturns();
    const id = await textId('sent on a live link');
    const at = await h.drive(id, 5_000);
    expectStagesWithin(at, 500);
  });

  test('(a) during an in-flight outbox flush', async () => {
    useMeshLinkStore.getState().enqueueOutbox({
      msgId: 'busy-group-photo', ch: 'photo', body: JSON.stringify({ id: 'busy-group-photo' }), createdMs: Date.now(),
      expiresMs: Date.now() + 600_000, attempts: 0, lastSentMs: 0, lastLinks: 0, recipients: [OTHER], ackedBy: [], openRecipients: false,
    });
    let release!: () => void;
    h.hold = { id: 'busy-group-photo', until: new Promise<void>(r => { release = r; }) };
    const inFlight = ctl.flushOutbox(false);
    await jest.advanceTimersByTimeAsync(200);
    const id = await textId('typed while the photo flush runs');
    expect(h.wire.filter(w => w.id === id)).toEqual([expect.objectContaining({ links: 0 })]);
    await jest.advanceTimersByTimeAsync(1_000);
    h.linkReturns();
    await jest.advanceTimersByTimeAsync(300);
    release();
    await inFlight;
    const at = await h.drive(id, 40_000, 300);
    expectStagesWithin(at, BUDGET_MS);
  });

  test('(b) inside the 2 s cooldown right after a flush', async () => {
    await ctl.flushOutbox(false); // a periodic tick just ran (nothing due)
    await jest.advanceTimersByTimeAsync(300);
    const id = await textId('typed just after a tick');
    await jest.advanceTimersByTimeAsync(700);
    h.linkReturns();
    const at = await h.drive(id, 40_000);
    expectStagesWithin(at, BUDGET_MS);
  });

  test('(b2) shortly after its own zero-link first attempt, no recent flush', async () => {
    const id = await textId('typed with no phone in range');
    await jest.advanceTimersByTimeAsync(500);
    h.linkReturns();
    const at = await h.drive(id, 40_000);
    expectStagesWithin(at, BUDGET_MS);
  });

  test('(c) after a cold reconnect that retired the old session while its flush was still in flight', async () => {
    const now = Date.now();
    useMeshLinkStore.getState().enqueueOutbox({
      msgId: 'older-group-text', ch: 'chat', body: JSON.stringify({ id: 'older-group-text', text: 'older' }), createdMs: now - 120_000,
      expiresMs: now + 3_600_000, attempts: 4, lastSentMs: now - 90_000, lastLinks: 0, recipients: [OTHER], ackedBy: [], openRecipients: false,
    });
    // The old session's native broadcast resolves only at the native UDP count deadline (30 s).
    let release!: () => void;
    h.hold = { id: 'older-group-text', until: new Promise<void>(r => { release = r; }) };
    const deadline = setTimeout(() => release(), 30_000);
    const oldFlush = ctl.flushOutbox(false);
    await jest.advanceTimersByTimeAsync(100);
    expect(h.wire.map(w => w.id)).toEqual(['older-group-text']);
    // Cold reconnect: start() retires the old session (stop(false, true)) and runs the new one for the same group.
    const generation = ctl.startGeneration;
    ctl.stop(false, true);
    ctl.running = true;
    expect(ctl.startGeneration).toBe(generation + 1);
    await jest.advanceTimersByTimeAsync(500);
    h.linkReturns();
    try {
      const at = await h.drive('older-group-text', 120_000);
      expectStagesWithin(at, BUDGET_MS);
    } finally {
      clearTimeout(deadline);
      release();
      await oldFlush;
    }
  });
});

describe('group recipient: persistence before ACK (stage 5 before stage 6)', () => {
  // Fixed (G-R1): the ACK for a group text follows its durable store write (read back), as on the private lane.
  test('(R1) the ACK for a received group text is sent only after the text is stored', async () => {
    const order: string[] = [];
    const ack = jest.spyOn(ctl, 'sendAck').mockImplementation(async (ids: unknown) => {
      const id = (ids as string[])[0]!;
      order.push(useMeshStore.getState().messages.some(m => m.id === id) ? 'ack-after-store' : 'ack-before-store');
    });
    try {
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-order', text: 'stored first?' }), 'peerA', 'nearby');
      expect(useMeshStore.getState().messages.some(m => m.id === 'recv-order')).toBe(true);
      expect(order).toEqual(['ack-after-store']);
    } finally {
      ack.mockRestore();
    }
  });

  // OPEN: AckLimiter(3000) suppresses the fresh ACK for a retry 2 s after a lost ACK. It is an ACK-flood safeguard, so it is
  // not changed in batch 1. Known-failing guard; remove `.failing` when it is resolved.
  // Stage 1 (2026-12-07, work/astra-final-integration/stage-groupack/c1b-R2.md): measured failure "Expected number of
  // calls: 2, Received: 1". Not a regression: the text is stored; the sender's next ordinary retry (15 s, at most about a
  // minute) is ACKed. Owner-facing: answering every retry within 3 s would allow ACK floods in large groups.
  test.failing('(R2) a sender retry 2 s after a lost ACK gets a fresh ACK', async () => {
    const ack = jest.spyOn(ctl, 'sendAck').mockImplementation(async () => undefined);
    try {
      const frame = await ownFrame('chat', { id: 'recv-retry', text: 'first ACK is lost' });
      await ctl.processFrame(frame, 'peerA', 'nearby');
      expect(ack).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(2_000); // the sender's forced retry after a link wake
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-retry', text: 'first ACK is lost' }), 'peerA', 'nearby');
      expect(ack).toHaveBeenCalledTimes(2);
    } finally {
      ack.mockRestore();
    }
  });
});

describe('group recipient: batch 1b guards for ACK after durable store', () => {
  const stored = (id: string) => useMeshStore.getState().messages.filter(m => m.id === id).length;

  test('no ACK while the store write fails; the sender retry after recovery is stored once and ACKed', async () => {
    const ack = jest.spyOn(ctl, 'sendAck').mockImplementation(async () => undefined);
    const write = jest.spyOn(persistStateStorage, 'setItem').mockImplementation(async () => false);
    try {
      const frame = await ownFrame('chat', { id: 'recv-write-fails', text: 'disk full' });
      await ctl.processFrame(frame, 'peerA', 'nearby');
      expect(ack).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-write-fails', text: 'disk full' }), 'peerA', 'nearby');
      expect(ack).not.toHaveBeenCalled(); // still failing: still no ACK
      write.mockRestore();
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-write-fails', text: 'disk full' }), 'peerA', 'nearby');
      expect(ack).toHaveBeenCalledTimes(1);
      expect(ack).toHaveBeenCalledWith(['recv-write-fails']);
      expect(stored('recv-write-fails')).toBe(1);
    } finally {
      write.mockRestore();
      ack.mockRestore();
    }
  });

  test('no ACK when the store hand-off throws; the retry is processed again, stored once and ACKed', async () => {
    const ack = jest.spyOn(ctl, 'sendAck').mockImplementation(async () => undefined);
    const addMessage = useMeshStore.getState().addMessage;
    useMeshStore.setState({ addMessage: () => { throw new Error('store unavailable'); } });
    try {
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-throws', text: 'not kept' }), 'peerA', 'nearby').catch(() => undefined);
      expect(ack).not.toHaveBeenCalled();
      expect(stored('recv-throws')).toBe(0);
      useMeshStore.setState({ addMessage });
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-throws', text: 'not kept' }), 'peerA', 'nearby');
      expect(ack).toHaveBeenCalledTimes(1);
      expect(stored('recv-throws')).toBe(1);
    } finally {
      useMeshStore.setState({ addMessage });
      ack.mockRestore();
    }
  });

  // Batch 1c (review P-G3): a view-once photo body whose save fails before the store hand-off is forgotten by the dedup
  // cache too, so the sender's retry after recovery is stored once and ACKed once (never ACKed while not stored).
  test('no ACK when the view-once save fails; the retry after recovery is stored once and ACKed once', async () => {
    const ack = jest.spyOn(ctl, 'sendAck').mockImplementation(async () => undefined);
    const save = jest.spyOn(mediaStore, 'saveBinary').mockRejectedValueOnce(new Error('disk full')).mockResolvedValue('file:///vo.jpg' as never);
    const vo = { b64: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldY', w: 10, h: 10 };
    try {
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-vo-save-fails', text: '', vo }), 'peerA', 'nearby').catch(() => undefined);
      expect(ack).not.toHaveBeenCalled();
      expect(stored('recv-vo-save-fails')).toBe(0);
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-vo-save-fails', text: '', vo }), 'peerA', 'nearby');
      expect(save).toHaveBeenCalledTimes(2);
      expect(stored('recv-vo-save-fails')).toBe(1);
      expect(ack).toHaveBeenCalledTimes(1);
      expect(ack).toHaveBeenCalledWith(['recv-vo-save-fails']);
      await jest.advanceTimersByTimeAsync(4_000);
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-vo-save-fails', text: '', vo }), 'peerA', 'nearby');
      expect(save).toHaveBeenCalledTimes(2); // a later copy stops at dedup: no second save, no second row
      expect(stored('recv-vo-save-fails')).toBe(1);
    } finally {
      save.mockRestore();
      ack.mockRestore();
    }
  });

  test('repeated copies: one stored message, ACKs still limited to one per 3 s (no ACK storm)', async () => {
    const ack = jest.spyOn(ctl, 'sendAck').mockImplementation(async () => undefined);
    try {
      for (let i = 0; i < 4; i++) {
        await ctl.processFrame(await ownFrame('chat', { id: 'recv-dup', text: 'once' }), 'peerA', 'nearby');
        await jest.advanceTimersByTimeAsync(500);
      }
      expect(stored('recv-dup')).toBe(1);
      expect(ack).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(3_000);
      await ctl.processFrame(await ownFrame('chat', { id: 'recv-dup', text: 'once' }), 'peerA', 'nearby');
      expect(ack).toHaveBeenCalledTimes(2); // a later retry (first ACK lost) is answered again
      expect(stored('recv-dup')).toBe(1);
    } finally {
      ack.mockRestore();
    }
  });
});
