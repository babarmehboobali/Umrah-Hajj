/**
 * Stage 1 (group confirmation correctness, owner directive 2026-12-07), Hajj.
 *
 * Promoted from the read-only analyst probes (work/astra-final-integration/stage-groupack/probes-hajj). Deterministic,
 * host-only, against PRODUCTION code: real P2PMeshController (createAndStartGroup), real receive path
 * (processFrame -> processOwnFrame -> deliver), real stores and persistence (persistStateStorage). Only the radio below
 * `transmit` is replaced: every 'ack' the controller hands to `transmit` is recorded.
 *
 * ACK meaning per operation:
 * - durable (edit, delete for everyone, reaction, voice caption, roll-call, location anchor, Hajj sync, rich controls):
 *   the ACK follows authentication, authorisation, the store update and a read-back of that effect from the encrypted
 *   snapshot. A failed write gives no ACK; a later legitimate resend is processed and ACKed once storage works again.
 * - SOS: a live alert. ACKed at once (never waits for storage) but only after validation and after the alert is raised.
 * - ping, test chime: ephemeral authenticated processing ACKs (unchanged).
 * `D*` tests failed before the Stage 1 change; `G*` tests are guards that passed before and after it.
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
import { makeFrame, wireBindingFor, WIRE_BINDING_KEY, type MeshChannel, type WireFrame } from '../src/mesh/MeshProtocol';
import { useMeshStore } from '../src/store/useMeshStore';
import { useMeshLinkStore } from '../src/store/useMeshLinkStore';
import { useRitualStore } from '../src/store/useRitualStore';
import { persistStateStorage } from '../src/store/persistStorage';
import { smazCompress } from '../src/engines/SmazCodec';
import { bytesToBase64 } from '../src/engines/BeaconProtocol';

const ctl = p2pMeshController as any;
const OTHER = 4343;
let key = '';
type Body = Record<string, any>;

async function ownFrame(ch: MeshChannel, body: Body, from = OTHER, withKey = (): string => key): Promise<WireFrame> {
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify({ ...body, [WIRE_BINDING_KEY]: wireBindingFor(ch) })), withKey(), from);
  return makeFrame(env.nonceHex, from, ch, env);
}
const rx = async (ch: MeshChannel, body: Body) => ctl.processFrame(await ownFrame(ch, body), 'peerA', 'nearby');
const gid = () => ctl.group.groupId as string;
const rows = (id: string) => useMeshStore.getState().messages.filter(m => m.id === id);
const persisted = async () => {
  const raw = await persistStateStorage.getItem(useMeshStore.persist.getOptions().name!);
  return typeof raw === 'string' ? JSON.parse(raw)?.state : null;
};

/** Records every group ACK (`transmit('ack', …)`) with a snapshot taken by `probe` at the moment the ACK is handed over. */
let spies: jest.SpyInstance[] = [];
function recordAcks(probe: () => string = () => '') {
  const acks: { ids: string[]; at: number; state: string }[] = [];
  spies.push(jest.spyOn(ctl, 'transmit').mockImplementation(async (ch: unknown, body: unknown) => {
    if (ch === 'ack') acks.push({ ids: (body as { for?: string[] }).for ?? [], at: Date.now(), state: probe() });
    return 1;
  }));
  return { acks, forId: (id: string) => acks.filter(a => a.ids.includes(id)) };
}
function failWrites() {
  const s = jest.spyOn(persistStateStorage, 'setItem').mockImplementation(async () => false as never);
  spies.push(s);
  return s;
}
function seedFromOther(id: string, extra: Body = {}) {
  useMeshStore.getState().addMessage({
    id, senderId: OTHER, senderName: 'Other', type: 'text', text: 'original', groupId: gid(),
    timestampMs: Date.now(), hopCount: 1, verifiedSignature: true, ...extra,
  } as never);
}
/** Simulated restart of the receiving process: in-memory dedup/ACK caches are lost; persisted stores are re-read. */
async function simulateRestart() {
  ctl.seenMessages = new (ctl.seenMessages.constructor)(2000, 6 * 60 * 60 * 1000);
  ctl.storedForAck = new (ctl.storedForAck.constructor)(2000, 6 * 60 * 60 * 1000);
  ctl.ackLimiter = new (ctl.ackLimiter.constructor)(3000);
  await useMeshStore.persist.rehydrate();
  await useRitualStore.persist.rehydrate();
}

beforeAll(async () => {
  jest.useRealTimers();
  const group = await createAndStartGroup('Stage 1 group ACK probes', {});
  key = group.groupKeyBase64;
  expect(ctl.running).toBe(true);
  await new Promise(resolve => setTimeout(resolve, 2_700));
  for (const t of ctl.timers) clearInterval(t);
  ctl.timers = [];
  expect(peerListener).toBeDefined();
}, 20_000);
afterAll(() => stopMeshSession());
beforeEach(() => {
  jest.useFakeTimers();
  useMeshLinkStore.setState({ outbox: [], deliveries: {} });
  useMeshLinkStore.getState().heardMember({ memberId: OTHER, lastHeardMs: Date.now() });
  ctl.ackLimiter = new (ctl.ackLimiter.constructor)(3000);
  spies = [];
});
afterEach(() => {
  for (const s of spies) s.mockRestore();
  jest.useRealTimers();
});

// ---------------------------------------------------------------------------------------------------------- DEFECTS
describe('Durable group operations: ACK must follow authentication, authorisation, encrypted persistence and read-back', () => {
  test('D1 roll-call: ACK is emitted before the roll-call row exists (ordering)', async () => {
    const { forId } = recordAcks(() => (rows('gp-rc-order').length ? 'after-store' : 'before-store'));
    await rx('rollcall', { id: 'gp-rc-order', senderName: 'Other', batt: 50, gate: 79, ritual: 'Tawaf' });
    expect(rows('gp-rc-order')).toHaveLength(1);
    expect(forId('gp-rc-order').map(a => a.state)).toEqual(['after-store']);
  });

  test('D2 roll-call: encrypted store write fails -> no ACK may be issued (C3)', async () => {
    const { forId } = recordAcks();
    failWrites();
    await rx('rollcall', { id: 'gp-rc-fail', senderName: 'Other', batt: 50, gate: 79, ritual: 'Tawaf' });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-rc-fail')).toHaveLength(0);
  });

  test('D3 location anchor: ACK is emitted before the anchor is in the store (ordering)', async () => {
    const anchor = { id: 'gp-anchor-1', kind: 'meeting_point', label: 'Gate 79', floor: 'G', coord: { lat: 21.42, lng: 39.82 }, pinnedBy: 'Other', timestampMs: Date.now() };
    const has = () => useMeshStore.getState().anchors.some(a => a.id === 'gp-anchor-1');
    const { forId } = recordAcks(() => (has() ? 'after-store' : 'before-store'));
    await rx('anchor', { ...anchor, id: 'anc_gp-anchor-1', anchor });
    expect(has()).toBe(true);
    expect(forId('anc_gp-anchor-1').map(a => a.state)).toEqual(['after-store']);
  });

  test('D4 location anchor: encrypted store write fails -> no ACK may be issued (C3)', async () => {
    const anchor = { id: 'gp-anchor-2', kind: 'meeting_point', label: 'Gate 80', floor: 'G', coord: { lat: 21.42, lng: 39.82 }, pinnedBy: 'Other', timestampMs: Date.now() };
    const { forId } = recordAcks();
    failWrites();
    await rx('anchor', { ...anchor, id: 'anc_gp-anchor-2', anchor });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('anc_gp-anchor-2')).toHaveLength(0);
  });

  test('D5 edit (chat_ctrl): ACK is emitted before the edit is applied (ordering)', async () => {
    seedFromOther('gp-edit-src-1');
    const { forId } = recordAcks(() => (rows('gp-edit-src-1')[0]?.text === 'edited' ? 'after-apply' : 'before-apply'));
    await rx('chat_ctrl', { id: 'gp-edit-1', k: 'edit', tid: 'gp-edit-src-1', txt: 'edited', at: Date.now() });
    expect(rows('gp-edit-src-1')[0]?.text).toBe('edited');
    expect(forId('gp-edit-1').map(a => a.state)).toEqual(['after-apply']);
  });

  test('D6 edit (chat_ctrl): store write fails -> no ACK may be issued (C3)', async () => {
    seedFromOther('gp-edit-src-2');
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    failWrites();
    await rx('chat_ctrl', { id: 'gp-edit-2', k: 'edit', tid: 'gp-edit-src-2', txt: 'edited', at: Date.now() });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-edit-2')).toHaveLength(0);
  });

  test('D7 edit (chat_ctrl) that arrives before its original: ACKed although not applied -> sender stops retrying, edit is lost for good', async () => {
    const { forId } = recordAcks();
    const at = Date.now();
    await rx('chat_ctrl', { id: 'gp-edit-early', k: 'edit', tid: 'gp-edit-late-src', txt: 'edited early', at });
    const ackedBeforeOriginal = forId('gp-edit-early').length;
    // The original arrives later (other route / DTN backlog).
    await rx('chat', { id: 'gp-edit-late-src', smazB64: bytesToBase64(smazCompress('original')) });
    const applied = rows('gp-edit-late-src')[0]?.text === 'edited early';
    // Correct: either the edit is not ACKed (so the sender keeps it pending and retries) or it was durably kept and applied.
    expect(ackedBeforeOriginal === 0 || applied).toBe(true);
  });

  test('D8 delete-for-everyone (chat_ctrl): ACK is emitted before the tombstone is applied (ordering)', async () => {
    seedFromOther('gp-del-src-1');
    const { forId } = recordAcks(() => (rows('gp-del-src-1')[0]?.deletedForAll ? 'after-apply' : 'before-apply'));
    await rx('chat_ctrl', { id: 'gp-del-1', k: 'del', tid: 'gp-del-src-1', at: Date.now() });
    expect(rows('gp-del-src-1')[0]?.deletedForAll).toBe(true);
    expect(forId('gp-del-1').map(a => a.state)).toEqual(['after-apply']);
  });

  test('D9 delete-for-everyone (chat_ctrl): store write fails -> no ACK may be issued (C3)', async () => {
    seedFromOther('gp-del-src-2');
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    failWrites();
    await rx('chat_ctrl', { id: 'gp-del-2', k: 'del', tid: 'gp-del-src-2', at: Date.now() });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-del-2')).toHaveLength(0);
  });

  test('D10 reaction (chat_ctrl): ACK is emitted before the reaction is applied (ordering)', async () => {
    seedFromOther('gp-react-src');
    const { forId } = recordAcks(() => (rows('gp-react-src')[0]?.reactions?.[OTHER] ? 'after-apply' : 'before-apply'));
    await rx('chat_ctrl', { id: 'gp-react-1', k: 'react', tid: 'gp-react-src', em: '👍', at: Date.now() });
    expect(rows('gp-react-src')[0]?.reactions?.[OTHER]).toBe('👍');
    expect(forId('gp-react-1').map(a => a.state)).toEqual(['after-apply']);
  });

  test('D11 voice caption (chat + capFor): ACK is emitted before the caption is stored (ordering)', async () => {
    seedFromOther('gp-voice-src-1', { type: 'voice', text: undefined, voiceDurationSec: 2 });
    const { forId } = recordAcks(() => (rows('gp-voice-src-1')[0]?.text === 'caption text' ? 'after-store' : 'before-store'));
    await rx('chat', { id: 'gp-cap-1', capFor: 'gp-voice-src-1', capAuto: 1, smazB64: bytesToBase64(smazCompress('caption text')) });
    expect(rows('gp-voice-src-1')[0]?.text).toBe('caption text');
    expect(forId('gp-cap-1').map(a => a.state)).toEqual(['after-store']);
  });

  test('D12 voice caption: store write fails -> no ACK may be issued (C3)', async () => {
    seedFromOther('gp-voice-src-2', { type: 'voice', text: undefined, voiceDurationSec: 2 });
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    failWrites();
    await rx('chat', { id: 'gp-cap-2', capFor: 'gp-voice-src-2', smazB64: bytesToBase64(smazCompress('caption text')) });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-cap-2')).toHaveLength(0);
  });

  test('D13 Hajj sync: store write fails -> no ACK may be issued (C3)', async () => {
    const { forId } = recordAcks();
    failWrites();
    await rx('hajj_sync', { id: 'gp-hj-fail', day: 10, senderName: 'Other' });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-hj-fail')).toHaveLength(0);
  });

  test('D14 Hajj sync: a legitimate sender retry after a receiver restart creates a DUPLICATE visible system message (C4)', async () => {
    recordAcks();
    const notice = () => useMeshStore.getState().messages.filter(m => m.type === 'system' && /Dhul Hijjah Day 11\./.test(m.text ?? '') && m.text?.startsWith('Other ')).length;
    // The notice id is `hajj_${Date.now()}`: step the clock so it cannot collide with an earlier test's notice.
    await jest.advanceTimersByTimeAsync(5_000);
    const before = notice();
    await rx('hajj_sync', { id: 'gp-hj-dup', day: 11, senderName: 'Other' });
    await jest.advanceTimersByTimeAsync(50);
    expect(notice() - before).toBe(1);
    // The first ACK was lost in the air; the receiving phone restarts; the sender retries 15 s later (same body id).
    await simulateRestart();
    await jest.advanceTimersByTimeAsync(15_000);
    await rx('hajj_sync', { id: 'gp-hj-dup', day: 11, senderName: 'Other' });
    await jest.advanceTimersByTimeAsync(50);
    expect(notice() - before).toBe(1);
  });
});

describe('SOS: the ACK is shown to the SOS sender as "Acknowledged by <name>"', () => {
  test('D15 an authenticated but malformed SOS (rejected by isSosPayload, no alert raised) is still ACKed', async () => {
    const { forId } = recordAcks();
    await rx('sos', { id: 'gp-sos-bad', name: 'Other' }); // no memberId, no battery -> isSosPayload false
    expect(useMeshLinkStore.getState().incomingSos['gp-sos-bad']).toBeUndefined(); // no alert on this phone
    expect(forId('gp-sos-bad')).toHaveLength(0); // must not tell the sender "acknowledged"
  });
});

// ---------------------------------------------------------------------------------------------------------- GUARDS
describe('Guards (expected to PASS at HEAD and after any fix)', () => {
  test('G1 authentication precedes any ACK: a frame sealed with another group key is neither ACKed nor stored', async () => {
    const { acks } = recordAcks();
    const otherKey = bytesToBase64(new Uint8Array(32).fill(7));
    await ctl.processFrame(await ownFrame('rollcall', { id: 'gp-forged', senderName: 'X', batt: 1, gate: 1 }, OTHER, () => otherKey), 'peerA', 'nearby');
    expect(acks).toHaveLength(0);
    expect(rows('gp-forged')).toHaveLength(0);
  });

  test('G2 ping is ephemeral: answered at once with an authenticated processing ACK, even while storage fails', async () => {
    const { forId } = recordAcks();
    failWrites();
    await rx('ping', { id: 'gp-ping-1', senderName: 'Other' });
    expect(forId('gp-ping-1')).toHaveLength(1);
  });

  test('G3 a well-formed SOS is ACKed and raises the alert (priority path intact)', async () => {
    const { forId } = recordAcks();
    await rx('sos', { id: 'gp-sos-ok', name: 'Other', memberId: OTHER, battery: 40, startedMs: Date.now(), seq: 0 });
    expect(useMeshLinkStore.getState().incomingSos['gp-sos-ok']).toBeDefined();
    expect(forId('gp-sos-ok')).toHaveLength(1);
  });

  test('G4 a group text is still ACKed only after durable store + read-back (G-R1 unchanged)', async () => {
    const { forId } = recordAcks(() => (rows('gp-text-1').length ? 'after-store' : 'before-store'));
    await rx('chat', { id: 'gp-text-1', smazB64: bytesToBase64(smazCompress('hello')) });
    expect(forId('gp-text-1').map(a => a.state)).toEqual(['after-store']);
  });
});

// ---------------------------------------------------------------------------------------------- STAGE 1 ADDITIONS
describe('Stage 1 additions: authorisation, C3 resend, C4 duplicates', () => {
  test('D16 an unauthorised edit (not the author) is neither applied nor ACKed', async () => {
    seedFromOther('gp-edit-src-x');
    const { acks } = recordAcks();
    const OTHER2 = 4344;
    useMeshLinkStore.getState().heardMember({ memberId: OTHER2, lastHeardMs: Date.now() });
    await ctl.processFrame(await ownFrame('chat_ctrl', { id: 'gp-edit-x', k: 'edit', tid: 'gp-edit-src-x', txt: 'forged', at: Date.now() }, OTHER2), 'peerA', 'nearby');
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('gp-edit-src-x')[0]?.text).toBe('original');
    expect(acks.filter(a => a.ids.includes('gp-edit-x'))).toHaveLength(0);
  });

  test('D17 C3 roll-call: after a failed write the legitimate resend is stored once and ACKed', async () => {
    const { forId } = recordAcks();
    const w = failWrites();
    await rx('rollcall', { id: 'gp-rc-c3', senderName: 'Other', batt: 50, gate: 79 });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-rc-c3')).toHaveLength(0);
    w.mockRestore();
    await jest.advanceTimersByTimeAsync(15_000);
    await rx('rollcall', { id: 'gp-rc-c3', senderName: 'Other', batt: 50, gate: 79 });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-rc-c3')).toHaveLength(1);
    expect(rows('gp-rc-c3')).toHaveLength(1);
    expect((await persisted()).messages.filter((m: { id: string }) => m.id === 'gp-rc-c3')).toHaveLength(1);
  });

  test('D18 C3 edit: after a failed write the legitimate resend is ACKed only once the edit is on disk', async () => {
    seedFromOther('gp-edit-src-c3');
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    const w = failWrites();
    const at = Date.now();
    await rx('chat_ctrl', { id: 'gp-edit-c3', k: 'edit', tid: 'gp-edit-src-c3', txt: 'edited', at });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-edit-c3')).toHaveLength(0);
    w.mockRestore();
    await jest.advanceTimersByTimeAsync(15_000);
    await rx('chat_ctrl', { id: 'gp-edit-c3', k: 'edit', tid: 'gp-edit-src-c3', txt: 'edited', at });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-edit-c3')).toHaveLength(1);
    expect((await persisted()).messages.find((m: { id: string }) => m.id === 'gp-edit-src-c3')?.text).toBe('edited');
  });

  test('D19 C4 reaction: a resend after a failed write does not toggle the reaction off; ACK once it is on disk', async () => {
    seedFromOther('gp-react-src-c3');
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    const w = failWrites();
    await rx('chat_ctrl', { id: 'gp-react-c3', k: 'react', tid: 'gp-react-src-c3', em: '👍', at: Date.now() });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-react-c3')).toHaveLength(0);
    w.mockRestore();
    await jest.advanceTimersByTimeAsync(15_000);
    await rx('chat_ctrl', { id: 'gp-react-c3', k: 'react', tid: 'gp-react-src-c3', em: '👍', at: Date.now() });
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('gp-react-src-c3')[0]?.reactions?.[OTHER]).toBe('👍');
    expect((await persisted()).messages.find((m: { id: string }) => m.id === 'gp-react-src-c3')?.reactions?.[OTHER]).toBe('👍');
    expect(forId('gp-react-c3')).toHaveLength(1);
  });

  test('D20 an edit that arrived before its original is applied and ACKed on the sender retry after the original', async () => {
    const { forId } = recordAcks();
    const at = Date.now();
    await rx('chat_ctrl', { id: 'gp-edit-early2', k: 'edit', tid: 'gp-edit-late2', txt: 'edited early', at });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-edit-early2')).toHaveLength(0);
    await rx('chat', { id: 'gp-edit-late2', smazB64: bytesToBase64(smazCompress('original')) });
    await jest.advanceTimersByTimeAsync(15_000);
    await rx('chat_ctrl', { id: 'gp-edit-early2', k: 'edit', tid: 'gp-edit-late2', txt: 'edited early', at });
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('gp-edit-late2')[0]?.text).toBe('edited early');
    expect(forId('gp-edit-early2')).toHaveLength(1);
  });

  test('D21 an early delete is persisted in its group and ACKs only after durable application', async () => {
    const { forId } = recordAcks();
    const at = Date.now();
    const ctrl = { id: 'gp-del-early', k: 'del', tid: 'gp-del-late', at };
    const pendingKey = JSON.stringify([gid(), ctrl.tid, OTHER]);
    const w = failWrites();
    await rx('chat_ctrl', ctrl);
    await jest.advanceTimersByTimeAsync(50);
    expect((await persisted())?.tombstones?.[pendingKey]).toBeUndefined();
    expect(forId(ctrl.id)).toHaveLength(0);
    w.mockRestore();
    await jest.advanceTimersByTimeAsync(15_000);
    await rx('chat_ctrl', ctrl);
    await jest.advanceTimersByTimeAsync(50);
    expect((await persisted()).tombstones?.[pendingKey]).toMatchObject({ commandId: ctrl.id, by: OTHER, at });
    expect(forId(ctrl.id)).toHaveLength(0);

    await rx('chat', { id: ctrl.tid, smazB64: bytesToBase64(smazCompress('late original')) });
    await jest.advanceTimersByTimeAsync(50);
    const snapshot = await persisted();
    expect(snapshot.tombstones?.[pendingKey]).toBeUndefined();
    expect(snapshot.messages.find((m: { id: string }) => m.id === ctrl.tid)).toMatchObject({ deletedForAll: true });
    expect(forId(ctrl.id)).toHaveLength(0);
    await rx('chat_ctrl', ctrl);
    expect(forId(ctrl.id)).toHaveLength(1);
  });

  test('D22 a malformed anchor (no id, no coordinates) is not ACKed', async () => {
    const { forId } = recordAcks();
    await rx('anchor', { id: 'anc_bad', anchor: { label: 'no id' } });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('anc_bad')).toHaveLength(0);
  });

  test('D23 two different Hajj syncs received in the same millisecond each keep their own notice', async () => {
    recordAcks();
    jest.setSystemTime(Date.now() + 60_000);
    const notice = () => useMeshStore.getState().messages.filter(m => m.type === 'system' && /Dhul Hijjah Day 12\./.test(m.text ?? '')).length;
    const before = notice();
    const fixed = Date.now();
    const now = jest.spyOn(Date, 'now').mockReturnValue(fixed);
    spies.push(now);
    await rx('hajj_sync', { id: 'gp-hj-a', day: 12, senderName: 'Other' });
    await rx('hajj_sync', { id: 'gp-hj-b', day: 12, senderName: 'Other' });
    now.mockRestore();
    await jest.advanceTimersByTimeAsync(50);
    expect(notice() - before).toBe(2);
  });

  test('D24 SOS ACK is handed over only after the alert is raised (ordering; still no storage wait)', async () => {
    const { forId } = recordAcks(() => (useMeshLinkStore.getState().incomingSos['gp-sos-ord'] ? 'after-alert' : 'before-alert'));
    failWrites();
    await rx('sos', { id: 'gp-sos-ord', name: 'Other', memberId: OTHER, battery: 40, startedMs: Date.now(), seq: 0 });
    expect(forId('gp-sos-ord').map(a => a.state)).toEqual(['after-alert']);
  });
});

describe('Stage 1 additions: 1.1.3 rich controls', () => {
  const seedPoll = (id: string) => useMeshStore.getState().addMessage({
    id, senderId: OTHER, senderName: 'Other', type: 'text', text: 'Q', groupId: gid(), poll: { q: 'Q', o: ['a', 'b'], votes: {} },
    timestampMs: Date.now(), hopCount: 1, verifiedSignature: true,
  } as never);

  test('D25 poll vote: no ACK while the write fails; the resend is ACKed once the vote is on disk', async () => {
    seedPoll('gp-poll-1');
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    const w = failWrites();
    await rx('chat_ctrl', { id: 'gp-vote-1', k: 'vote', tid: 'gp-poll-1', ch: [0], at: Date.now() });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-vote-1')).toHaveLength(0);
    w.mockRestore();
    await jest.advanceTimersByTimeAsync(15_000);
    await rx('chat_ctrl', { id: 'gp-vote-1', k: 'vote', tid: 'gp-poll-1', ch: [0], at: Date.now() });
    await jest.advanceTimersByTimeAsync(50);
    expect((await persisted()).messages.find((m: { id: string }) => m.id === 'gp-poll-1')?.poll?.votes?.[OTHER]).toEqual([0]);
    expect(forId('gp-vote-1')).toHaveLength(1);
  });

  test('D26 an invalid ballot or a vote for a message that is not here is not ACKed', async () => {
    seedPoll('gp-poll-2');
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    await rx('chat_ctrl', { id: 'gp-vote-bad', k: 'vote', tid: 'gp-poll-2', ch: [0, 1], at: Date.now() });
    await rx('chat_ctrl', { id: 'gp-vote-missing', k: 'vote', tid: 'gp-poll-missing', ch: [0], at: Date.now() });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('gp-vote-bad')).toHaveLength(0);
    expect(forId('gp-vote-missing')).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------------------------- REVIEW r1 FIXES
// GROUPACK fix round 1. R1-P1 / R1-P1b are the independent reviewer's probes P1 / P1b (review-r1-hajj); R1-VO1 is the
// RoamMesh reviewer's VO1 applied to the identical Hajj code; R1-LE1 is the RoamMesh reviewer's DUP4 (O1). `[guard]`
// tests passed before the fix and must keep passing.
describe('Review r1 fixes: restart-safe reactions, group view-once open, ended live share', () => {
  const OTHER2 = 4344;
  const selfId = () => ctl.profile.memberId as number;
  const react = (id: string, tid: string, em = '👍', extra: Body = {}) => rx('chat_ctrl', { id, k: 'react', tid, em, at: Date.now(), ...extra });
  const seedViewOnce = (id: string, senderId: number, extra: Body = {}) => useMeshStore.getState().addMessage({
    id, senderId, senderName: 'S', type: 'photo', groupId: gid(), viewOnce: { w: 10, h: 10 },
    timestampMs: Date.now(), hopCount: 1, verifiedSignature: true, ...extra,
  } as never);

  test('R1-P1 reaction: a legitimate resend (same msgId) after a receiver restart does not toggle the reaction off', async () => {
    seedFromOther('r1p1-src');
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    await react('r1p1-react', 'r1p1-src');
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r1p1-src')[0]?.reactions?.[OTHER]).toBe('👍');
    expect(forId('r1p1-react')).toHaveLength(1);
    await simulateRestart();
    await jest.advanceTimersByTimeAsync(3_100);
    await react('r1p1-react', 'r1p1-src');
    await jest.advanceTimersByTimeAsync(50);
    const disk = ((await persisted())?.messages ?? []).find((m: { id: string }) => m.id === 'r1p1-src');
    expect(rows('r1p1-src')[0]?.reactions?.[OTHER]).toBe('👍');
    expect(disk?.reactions?.[OTHER]).toBe('👍');
    expect(forId('r1p1-react')).toHaveLength(2);
  });

  test('R1-P1b reaction: the same sealed frame replayed by a relay after a full restart (all caches empty) does not toggle it off', async () => {
    seedFromOther('r1p1b-src');
    await jest.advanceTimersByTimeAsync(50);
    recordAcks();
    const frame = await ownFrame('chat_ctrl', { id: 'r1p1b-react', k: 'react', tid: 'r1p1b-src', em: '👍', at: Date.now() });
    await ctl.processFrame(frame, 'peerA', 'nearby');
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r1p1b-src')[0]?.reactions?.[OTHER]).toBe('👍');
    await simulateRestart();
    (zeroTrustSecurity as any).seenNonces = new Map();
    ctl.seenFrames = new (ctl.seenFrames.constructor)(8000, 30 * 60 * 1000);
    await jest.advanceTimersByTimeAsync(60_000);
    await ctl.processFrame(frame, 'relayB', 'nearby');
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r1p1b-src')[0]?.reactions?.[OTHER]).toBe('👍');
  });

  test('R1-P1c [guard] explicit removal (rm) and a changed emoji are applied as sent, also when resent after a restart', async () => {
    seedFromOther('r1p1c-src');
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    await react('r1p1c-a', 'r1p1c-src', '👍');
    await jest.advanceTimersByTimeAsync(3_100);
    await react('r1p1c-b', 'r1p1c-src', '❤️');
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r1p1c-src')[0]?.reactions?.[OTHER]).toBe('❤️');
    await jest.advanceTimersByTimeAsync(3_100);
    await react('r1p1c-rm', 'r1p1c-src', '❤️', { rm: true });
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r1p1c-src')[0]?.reactions?.[OTHER]).toBeUndefined();
    await simulateRestart();
    await jest.advanceTimersByTimeAsync(3_100);
    await react('r1p1c-rm', 'r1p1c-src', '❤️', { rm: true });
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r1p1c-src')[0]?.reactions?.[OTHER]).toBeUndefined();
    expect(forId('r1p1c-rm')).toHaveLength(2);
  });

  test('R1-VO1 a member that did not send the photo ACKs a group vo_open (processed, nothing kept), so the opener stops retrying', async () => {
    seedViewOnce('r1vo1-photo', OTHER2);
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    await rx('chat_ctrl', { id: 'r1vo1-ctrl', k: 'vo_open', tid: 'r1vo1-photo', at: Date.now(), rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('r1vo1-ctrl')).toHaveLength(1);
    expect(rows('r1vo1-photo')[0]?.viewOnce?.openedBy).toBeUndefined();
  });

  test('R1-VO2 [guard] the photo sender records the open and ACKs it', async () => {
    seedViewOnce('r1vo2-photo', selfId());
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    await rx('chat_ctrl', { id: 'r1vo2-ctrl', k: 'vo_open', tid: 'r1vo2-photo', at: Date.now(), rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r1vo2-photo')[0]?.viewOnce?.openedBy).toContain(OTHER);
    expect(forId('r1vo2-ctrl')).toHaveLength(1);
  });

  test('R1-VO3 [guard] forged open reports are neither applied nor ACKed (photo sender reporting its own photo; wrong private recipient)', async () => {
    seedViewOnce('r1vo3-own', OTHER);
    seedViewOnce('r1vo3-priv', selfId(), { toId: 9191 });
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    await rx('chat_ctrl', { id: 'r1vo3-a', k: 'vo_open', tid: 'r1vo3-own', at: Date.now(), rv: 3 });
    await rx('chat_ctrl', { id: 'r1vo3-b', k: 'vo_open', tid: 'r1vo3-priv', at: Date.now(), rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('r1vo3-a')).toHaveLength(0);
    expect(forId('r1vo3-b')).toHaveLength(0);
    expect(rows('r1vo3-priv')[0]?.viewOnce?.openedBy).toBeUndefined();
  });

  test('R1-LE1 a live-share end resent after a receiver restart is ACKed from the ended share on disk', async () => {
    useMeshStore.getState().addMessage({ id: 'r1le1-live', senderId: OTHER, senderName: 'Other', type: 'location', groupId: gid(),
      live: { until: Date.now() + 600_000, lat: 1, lng: 2, updatedMs: Date.now() }, location: { lat: 1, lng: 2 },
      timestampMs: Date.now(), hopCount: 1, verifiedSignature: true } as never);
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    const at = Date.now();
    await rx('chat_ctrl', { id: 'r1le1-end', k: 'live', tid: 'r1le1-live', end: true, at, rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r1le1-live')[0]?.live?.ended).toBe(true);
    expect(forId('r1le1-end')).toHaveLength(1);
    await simulateRestart();
    await jest.advanceTimersByTimeAsync(15_000);
    await rx('chat_ctrl', { id: 'r1le1-end', k: 'live', tid: 'r1le1-live', end: true, at, rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r1le1-live')[0]?.live?.ended).toBe(true);
    expect(forId('r1le1-end')).toHaveLength(2);
  });

  test('R1-LE2 [guard] a live control from someone other than the share sender is not ACKed, also once the share has ended', async () => {
    useMeshStore.getState().addMessage({ id: 'r1le2-live', senderId: OTHER2, senderName: 'S', type: 'location', groupId: gid(),
      live: { until: Date.now() + 600_000, lat: 1, lng: 2, updatedMs: Date.now(), ended: true }, location: { lat: 1, lng: 2 },
      timestampMs: Date.now(), hopCount: 1, verifiedSignature: true } as never);
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    await rx('chat_ctrl', { id: 'r1le2-end', k: 'live', tid: 'r1le2-live', end: true, at: Date.now(), rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(forId('r1le2-end')).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------------------------- REVIEW r2 FIXES
// GROUPACK fix round 2. R2-PIN1 / R2-PIN1b are the Hajj reviewer's probes P1 / P1b (review-r2-hajj): the pin bar lives in
// the chat store (pinnedByThread), which the pin read-back did not cover. R2-CAP1..3 are the RoamMesh reviewer's probe P1
// (review-r2-roammesh) applied to the identical Hajj caption code: a caption must never put content back into a message
// deleted for everyone. `[guard]` tests passed before the fix and must keep passing.
describe('Review r2 fixes: pin bar read-back, caption after delete for everyone', () => {
  const { useChatStore } = require('../src/store/useChatStore') as typeof import('../src/store/useChatStore');
  const chatName = () => useChatStore.persist.getOptions().name!;
  const chatDiskPin = async (thread: string) => {
    const raw = await persistStateStorage.getItem(chatName());
    return typeof raw === 'string' ? JSON.parse(raw)?.state?.pinnedByThread?.[thread] ?? null : null;
  };
  const failWritesFor = (name: string) => {
    const real = persistStateStorage.setItem.bind(persistStateStorage);
    const s = jest.spyOn(persistStateStorage, 'setItem').mockImplementation((async (n: string, v: string) => (n === name ? false : real(n, v))) as never);
    spies.push(s);
    return s;
  };
  let savedGroups: unknown;
  beforeEach(() => {
    savedGroups = useMeshStore.getState().groups;
    const g = gid();
    useMeshStore.setState((s) => ({ groups: s.groups.map((x) => (x.groupId === g ? { ...x, admins: [OTHER] } : x)) }));
  });
  afterEach(() => useMeshStore.setState({ groups: savedGroups as never }));

  test('R2-PIN1 admin pin: no ACK while the pin bar (chat store) is not on disk; the resend is ACKed once it is', async () => {
    seedFromOther('r2-pin-src');
    await jest.advanceTimersByTimeAsync(50);
    const thread = rows('r2-pin-src')[0]!.thread!;
    const { forId } = recordAcks();
    const w = failWritesFor(chatName());
    await rx('chat_ctrl', { id: 'r2-pin', k: 'pin', tid: 'r2-pin-src', at: Date.now(), rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(useChatStore.getState().pinnedByThread[thread]).toBe('r2-pin-src');
    expect(await chatDiskPin(thread)).not.toBe('r2-pin-src');
    expect(forId('r2-pin')).toHaveLength(0);
    w.mockRestore();
    await jest.advanceTimersByTimeAsync(15_000);
    await rx('chat_ctrl', { id: 'r2-pin', k: 'pin', tid: 'r2-pin-src', at: Date.now(), rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(await chatDiskPin(thread)).toBe('r2-pin-src');
    expect(forId('r2-pin')).toHaveLength(1);
  });

  test('R2-PIN1b an ACKed pin survives a reload of the chat-store record (cold start / secure-boot Retry)', async () => {
    seedFromOther('r2-pin2-src');
    await jest.advanceTimersByTimeAsync(50);
    useChatStore.setState((st) => st);
    await jest.advanceTimersByTimeAsync(50);
    const thread = rows('r2-pin2-src')[0]!.thread!;
    const { forId } = recordAcks();
    const w = failWritesFor(chatName());
    await rx('chat_ctrl', { id: 'r2-pin2', k: 'pin', tid: 'r2-pin2-src', at: Date.now(), rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    await useChatStore.persist.rehydrate();
    w.mockRestore();
    const acked = forId('r2-pin2').length;
    const pinBar = useChatStore.getState().pinnedByThread[thread] ?? null;
    expect(acked === 0 || pinBar === 'r2-pin2-src').toBe(true);
  });

  test('R2-PIN2 [guard] an admin unpin is ACKed only once the cleared pin bar is on disk', async () => {
    seedFromOther('r2-unpin-src');
    await jest.advanceTimersByTimeAsync(50);
    const thread = rows('r2-unpin-src')[0]!.thread!;
    const { forId } = recordAcks();
    await rx('chat_ctrl', { id: 'r2-pin3', k: 'pin', tid: 'r2-unpin-src', at: Date.now(), rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(await chatDiskPin(thread)).toBe('r2-unpin-src');
    await rx('chat_ctrl', { id: 'r2-unpin', k: 'pin', tid: 'r2-unpin-src', rm: true, at: Date.now(), rv: 3 });
    await jest.advanceTimersByTimeAsync(50);
    expect(await chatDiskPin(thread)).toBeNull();
    expect(forId('r2-unpin')).toHaveLength(1);
  });

  test('R2-CAP1 a delayed caption after delete for everyone leaves the tombstone empty (memory and disk)', async () => {
    seedFromOther('r2-voice-del', { type: 'voice', text: undefined, voiceDurationSec: 2 });
    await jest.advanceTimersByTimeAsync(50);
    const { forId } = recordAcks();
    await rx('chat_ctrl', { id: 'r2-del-1', k: 'del', tid: 'r2-voice-del', at: Date.now() });
    await jest.advanceTimersByTimeAsync(50);
    expect(rows('r2-voice-del')[0]?.deletedForAll).toBe(true);
    await rx('chat', { id: 'r2-cap-late', capFor: 'r2-voice-del', smazB64: bytesToBase64(smazCompress('secret words')) });
    await jest.advanceTimersByTimeAsync(50);
    const disk = (await persisted()).messages.find((m: { id: string }) => m.id === 'r2-voice-del');
    expect(rows('r2-voice-del')[0]?.text).toBeUndefined();
    expect(disk?.text).toBeUndefined();
    expect(disk?.deletedForAll).toBe(true);
    // Deleted for everyone is final: the caption is answered as superseded from the tombstone on disk, so the sender
    // stops retrying the deleted content.
    expect(forId('r2-cap-late')).toHaveLength(1);
  });

  test('R2-CAP2 setCaption never writes into a message deleted for everyone', async () => {
    useMeshStore.getState().addMessage({ id: 'r2-voice-del2', senderId: OTHER, senderName: 'Other', type: 'voice', groupId: gid(),
      deletedForAll: true, deletedAtMs: Date.now(), deletedById: OTHER, timestampMs: Date.now(), hopCount: 1, verifiedSignature: true } as never);
    useMeshStore.getState().setCaption('r2-voice-del2', 'secret words', true);
    expect(rows('r2-voice-del2')[0]?.text).toBeUndefined();
    expect(rows('r2-voice-del2')[0]?.captionAuto).toBeUndefined();
  });

  test('R2-CAP3 the sender does not send a caption for its own voice message deleted for everyone', async () => {
    const self = ctl.profile.memberId as number;
    useMeshStore.getState().addMessage({ id: 'r2-voice-own', senderId: self, senderName: 'Me', type: 'voice', groupId: gid(),
      deletedForAll: true, deletedAtMs: Date.now(), deletedById: self, timestampMs: Date.now(), hopCount: 0, verifiedSignature: true } as never);
    const send = jest.spyOn(ctl, 'sendTextMessage');
    spies.push(send);
    await p2pMeshController.sendVoiceCaption('r2-voice-own', 'secret words', undefined, { auto: true });
    expect(send).not.toHaveBeenCalled();
    expect(rows('r2-voice-own')[0]?.text).toBeUndefined();
  });
});
