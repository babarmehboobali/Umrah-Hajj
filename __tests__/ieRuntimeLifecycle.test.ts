/**
 * rm-ie-v1 runtime lifecycle in the REAL P2PMeshBridge (SmartPath SDK SECURE_TRANSPORT_ADAPTER.md, sections 7 and 8).
 * A radio-only restart (start() calling stop(false), e.g. the 15-20 min peer-name rotation) keeps the runtime: the
 * same sender epoch, replay store and engine caps. A group, key or member change, or a real stop, replaces it, and the
 * new runtime loads the replay store only after the old one's last flush landed. The replay KvPort here is slow and
 * serial (one operation at a time, writes held until released), like the platform secure store under load.
 * Hajj (stage H1) never sends `_ie`; the runtime's own sender epoch is probed directly (ownSeal) only to show that a
 * radio-only restart keeps the runtime, exactly as in RoamMesh.
 */
(globalThis as any).__DEV__ = false;
const native = {
  isAvailable: () => true,
  startMesh: jest.fn(async () => ({ ok: true, errors: {} })),
  stopMesh: jest.fn(async () => {}),
  broadcastPayload: jest.fn(async () => 1),
  sendPayloadTo: jest.fn(async () => 1),
  noteEngineRunning: jest.fn(async () => {}),
  setWifiDirectEnabled: jest.fn(async () => ({ ok: true })),
  addBeaconListener: () => ({ remove: () => {} }),
  addPayloadListener: () => ({ remove: () => {} }),
  addPeerStateListener: () => ({ remove: () => {} }),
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
jest.mock('@/config/featureFlags', () => ({
  SMARTPATH_ENGINE_ENABLED: true,
  SMARTPATH_ENGINE_BUILD_MARK: 'smartpath-engine-build:on',
  SMARTPATH_ENGINE_SEND_MODE: 'off',
  SMARTPATH_ENGINE_SEND_BUILD_MARK: 'smartpath-engine-send:off',
}));
jest.mock('@modules/smartpath-infoengine', () => {
  const { standInEngine } = require('./helpers/ieStandIn');
  const engine = standInEngine();
  return { getInfoEngine: () => engine, isInfoEngineModuleLinked: () => true };
});

/** Slow serial KvPort for the replay key: one operation at a time; while `slow`, each write waits for release(); while `slowGet`, each read does. */
const mockKv = {
  value: null as string | null,
  slow: false,
  slowGet: false,
  reads: [] as Array<string | null>,
  log: [] as string[],
  held: [] as Array<() => void>,
  queue: Promise.resolve() as Promise<unknown>,
  serial<T>(op: () => Promise<T>): Promise<T> {
    const p = mockKv.queue.then(op);
    mockKv.queue = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  },
  release(): void {
    mockKv.slow = false;
    mockKv.slowGet = false;
    const h = mockKv.held.splice(0);
    h.forEach((r) => r());
  },
};
jest.mock('@/store/secureKv', () => {
  const actual = jest.requireActual('@/store/secureKv');
  return {
    ...actual,
    secureGetItem: (k: string) =>
      k === 'smartpath-ie-replay-v1'
        ? mockKv.serial(async () => {
            mockKv.log.push('get');
            if (mockKv.slowGet) await new Promise<void>((r) => mockKv.held.push(r));
            mockKv.reads.push(mockKv.value);
            return mockKv.value;
          })
        : actual.secureGetItem(k),
    secureSetItem: (k: string, v: string) =>
      k === 'smartpath-ie-replay-v1'
        ? mockKv.serial(async () => {
            mockKv.log.push('set:start');
            if (mockKv.slow) await new Promise<void>((r) => mockKv.held.push(r));
            mockKv.value = v;
            mockKv.log.push('set:end');
          })
        : actual.secureSetItem(k, v),
  };
});

import '../src/polyfills';
import { randomBytes } from 'crypto';
import { createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { makeFrame, wireBindingFor, WIRE_BINDING_KEY, type MeshChannel, type WireFrame } from '../src/mesh/MeshProtocol';
import { bytesToBase64 } from '../src/engines/BeaconProtocol';
import { smazCompress } from '../src/engines/SmazCodec';
import type { IeFieldV1 } from '@modules/smartpath-infoengine/src/group';
import { createGroupIeRuntime, type GroupIeRuntime } from '../src/features/smartpath/ieGroupRuntime';
import type { MeshGroup } from '../src/types';
import { memoryKv, standInEngine } from './helpers/ieStandIn';

const ctl = p2pMeshController as any;
let group: MeshGroup;
const OTHER = 4242;
const sleep = (ms = 20) => new Promise((r) => setTimeout(r, ms));
type Body = Record<string, any>;
let senderRt: GroupIeRuntime;

async function ownFrame(ch: MeshChannel, body: Body, keyBase64: string = group.groupKeyBase64): Promise<WireFrame> {
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify({ ...body, [WIRE_BINDING_KEY]: wireBindingFor(ch) })), keyBase64, OTHER);
  return makeFrame(env.nonceHex, OTHER, ch, env);
}
const smazBody = (id: string, text: string): Body => ({ id, senderName: 'Other', sentMs: Date.now(), smazB64: bytesToBase64(smazCompress(text)), origBytes: new TextEncoder().encode(text).length });

/** A group text from OTHER carrying smaz and `_ie`: shown at once; the deferred shadow open marks and flushes. */
async function shadowFrame(id: string): Promise<{ id: string; field: IeFieldV1 }> {
  const body = smazBody(id, 'text ' + id);
  const field = senderRt.sealGroupText(id, 'text ' + id, body)!;
  expect(field).not.toBeNull();
  await ctl.processFrame(await ownFrame('chat', { ...body, _ie: field }), 'peerA', 'ble');
  return { id, field };
}

/** Verdicts a runtime built from a stored replay value gives for these messages in group A ('replay' = marked). */
async function verdictsFrom(stored: string | null, msgs: { id: string; field: IeFieldV1 }[]): Promise<string[]> {
  const probe = (await createGroupIeRuntime(group, 9999, { engine: standInEngine(), kv: memoryKv(stored) }))!;
  expect(probe).not.toBeNull();
  const out = msgs.map((m) => {
    const r = probe.openNow({ field: m.field, senderId: OTHER, bodyId: m.id });
    return r.ok ? 'ok' : r.reason;
  });
  await probe.close();
  return out;
}

const ownSeal = (rt: GroupIeRuntime, id: string): IeFieldV1 => rt.sealGroupText(id, 'own ' + id, smazBody(id, 'own ' + id))!;
const restartRadios = () => ctl.start(ctl.group, ctl.profile, ctl.callbacks) as Promise<void>;

beforeAll(async () => {
  jest.useRealTimers();
  group = await createAndStartGroup('IeLifecycle', {});
  expect(ctl.running).toBe(true);
  expect(ctl.ie).not.toBeNull();
  senderRt = (await createGroupIeRuntime(group, OTHER, { engine: standInEngine(), kv: memoryKv() }))!;
  expect(senderRt).not.toBeNull();
});
afterAll(async () => {
  mockKv.release();
  await senderRt?.close();
  stopMeshSession();
});
afterEach(() => mockKv.release());

describe('radio-only restart (start() -> stop(false)) keeps the runtime', () => {
  it('same runtime, same sender epoch, same engine caps (learned adverts survive)', async () => {
    const rt0 = ctl.ie as GroupIeRuntime;
    const caps0 = ctl.engineCaps;
    expect(caps0).toBe(rt0.engineCaps);
    const now = Date.now();
    caps0.note(5555, 1, now);
    const f1 = ownSeal(rt0, 'm_own_1');
    await restartRadios();
    expect(ctl.running).toBe(true);
    expect(ctl.ie).toBe(rt0);
    expect(ctl.engineCaps).toBe(caps0);
    expect(ctl.engineCaps.maskOf(5555, Date.now())).toBe(1);
    expect(ctl.helloIndex).toBe(0); // adverts restart on the new radio links
    const f2 = ownSeal(ctl.ie, 'm_own_2');
    expect(f2.e).toBe(f1.e);
    expect(f2.q).toBe(f1.q + 1);
    expect(rt0.advertMask).toBe(1);
  });

  it('a replay-store flush in flight across the restart loses no mark (slow serial KvPort)', async () => {
    const rt0 = ctl.ie as GroupIeRuntime;
    mockKv.slow = true;
    const m1 = await shadowFrame('m_life_1');
    await sleep(); // deferred observe: m1 marked, its write is held in the KvPort
    const m2 = await shadowFrame('m_life_2');
    await sleep(); // m2 marked; its write is queued behind the held one
    expect(mockKv.held.length).toBe(1);
    const restarted = restartRadios();
    await sleep();
    mockKv.release(); // the held write lands while the restart is in progress
    await restarted;
    const m3 = await shadowFrame('m_life_3'); // a mark made (and flushed) after the restart
    await sleep(50);
    // A runtime re-created across the restart would have loaded the store between the two writes, then overwritten m2.
    expect(await verdictsFrom(mockKv.value, [m1, m2, m3])).toEqual(['replay', 'replay', 'replay']);
    expect(ctl.ie).toBe(rt0);
    expect(rt0.counters().match).toBeGreaterThanOrEqual(3);
  });
});

describe('a group switch, a member change or a real stop replaces the runtime', () => {
  it('group switch: new runtime, new sender epoch, fresh engine caps; the store loads only after the old flush', async () => {
    const rt0 = ctl.ie as GroupIeRuntime;
    const caps0 = ctl.engineCaps;
    caps0.note(5555, 1, Date.now());
    const e0 = ownSeal(rt0, 'm_own_3').e;
    mockKv.slow = true;
    const m4 = await shadowFrame('m_life_4');
    await sleep();
    const m5 = await shadowFrame('m_life_5');
    await sleep(); // m4 write held, m5 write queued
    const readsBefore = mockKv.reads.length;
    const groupB: MeshGroup = { ...group, groupId: group.groupId + '-b', groupKeyBase64: Buffer.from(randomBytes(32)).toString('base64') };
    const started = ctl.start(groupB, ctl.profile, ctl.callbacks) as Promise<void>;
    await sleep();
    expect(ctl.ie).toBeNull(); // waiting for the old runtime's close() flush
    expect(mockKv.reads.length).toBe(readsBefore); // and nothing loaded yet
    mockKv.release();
    await started;
    const rt1 = ctl.ie as GroupIeRuntime;
    expect(rt1).not.toBeNull();
    expect(rt1).not.toBe(rt0);
    expect(ctl.engineCaps).toBe(rt1.engineCaps);
    expect(ctl.engineCaps).not.toBe(caps0);
    expect(ctl.engineCaps.maskOf(5555, Date.now())).toBe(0);
    expect(ownSeal(rt1, 'm_own_4').e).not.toBe(e0);
    expect(rt0.advertMask).toBe(0); // closed
    // The new runtime read the store with both marks (an earlier read would miss m5 and later overwrite it).
    expect(mockKv.reads.length).toBe(readsBefore + 1);
    expect(await verdictsFrom(mockKv.reads[readsBefore]!, [m4, m5])).toEqual(['replay', 'replay']);
    // back to group A for the next tests
    await ctl.start(group, ctl.profile, ctl.callbacks);
    expect(ctl.ie).not.toBe(rt1);
  });

  it('a group change while the new runtime loads the store: the loaded runtime switches to the current group', async () => {
    const rt0 = ctl.ie as GroupIeRuntime;
    const groupB: MeshGroup = { ...group, groupId: group.groupId + '-mid-b', groupKeyBase64: Buffer.from(randomBytes(32)).toString('base64') };
    const groupC: MeshGroup = { ...group, groupId: group.groupId + '-mid-c', groupKeyBase64: Buffer.from(randomBytes(32)).toString('base64') };
    const senderC = (await createGroupIeRuntime(groupC, OTHER, { engine: standInEngine(), kv: memoryKv() }))!;
    expect(senderC).not.toBeNull();
    try {
      mockKv.slowGet = true;
      const started = ctl.start(groupB, ctl.profile, ctl.callbacks) as Promise<void>;
      await sleep();
      expect(ctl.ie).toBeNull();
      expect(mockKv.held.length).toBe(1); // the new runtime's store read is in flight
      p2pMeshController.syncContext(groupC, ctl.profile); // e.g. a join or group switch right after launch
      mockKv.release();
      await started;
      const rt1 = ctl.ie as GroupIeRuntime;
      expect(rt1).not.toBeNull();
      expect(rt1).not.toBe(rt0);
      expect(ctl.ieScope).toMatchObject({ groupId: groupC.groupId, groupKeyBase64: groupC.groupKeyBase64 });
      expect(rt1.counters()['group-switch']).toBe(1);
      // A field sealed by a group C member opens on the runtime (shadow `match`), not only the scope claims group C.
      const before = rt1.counters().match ?? 0;
      const body = smazBody('m_mid_c', 'text m_mid_c');
      const field = senderC.sealGroupText('m_mid_c', 'text m_mid_c', body)!;
      expect(field).not.toBeNull();
      await ctl.processFrame(await ownFrame('chat', { ...body, _ie: field }, groupC.groupKeyBase64), 'peerA', 'ble');
      await sleep();
      expect(rt1.counters().match).toBe(before + 1);
      expect(rt1.counters().mismatch ?? 0).toBe(0);
    } finally {
      mockKv.release();
      await senderC.close();
      // back to group A for the next tests
      await ctl.start(group, ctl.profile, ctl.callbacks);
    }
  });

  it('member change replaces the runtime', async () => {
    const rt0 = ctl.ie as GroupIeRuntime;
    const profile = ctl.profile;
    await ctl.start(group, { ...profile, memberId: profile.memberId === 1234 ? 1235 : 1234 }, ctl.callbacks);
    expect(ctl.ie).not.toBeNull();
    expect(ctl.ie).not.toBe(rt0);
    const rt1 = ctl.ie;
    await ctl.start(group, profile, ctl.callbacks);
    expect(ctl.ie).not.toBe(rt1);
  });

  it('a real stop closes the runtime; the next start creates a new one', async () => {
    const rt0 = ctl.ie as GroupIeRuntime;
    const close = jest.spyOn(rt0, 'close');
    ctl.stop();
    expect(ctl.ie).toBeNull();
    expect(ctl.engineCaps).toBeNull();
    expect(close).toHaveBeenCalled();
    await ctl.start(group, ctl.profile, ctl.callbacks);
    expect(ctl.ie).not.toBeNull();
    expect(ctl.ie).not.toBe(rt0);
  });
});
