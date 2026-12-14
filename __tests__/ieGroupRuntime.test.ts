/**
 * T-R2 (SmartPath SDK SECURE_TRANSPORT_ADAPTER.md, section 13.2): createGroupIeRuntime gates, sealGroupText,
 * takeInbound, observe (shadow), openForDisplay (engine-only), persistence across a restart and its failure, group
 * switch. Real @noble; the native engine is the stand-in of helpers/ieStandIn.ts; secureKv is in memory. Also runs the
 * QA self-test's group sidecar section (T-E1) against the stand-in. Hajj's bridge (stage H1) never calls
 * sealGroupText; the tests use it, as RoamMesh's sender does, to produce the fields Hajj receives.
 */
const mockFlags = { enabled: true };
jest.mock('@/config/featureFlags', () => ({
  get SMARTPATH_ENGINE_ENABLED() {
    return mockFlags.enabled;
  },
  SMARTPATH_ENGINE_BUILD_MARK: 'smartpath-engine-build:on',
  SMARTPATH_ENGINE_SEND_MODE: 'off',
  SMARTPATH_ENGINE_SEND_BUILD_MARK: 'smartpath-engine-send:off',
}));
const mockSecure = new Map<string, string>();
jest.mock('@/store/secureKv', () => ({
  ...jest.requireActual('@/store/secureKv'),
  secureGetItem: jest.fn(async (k: string) => mockSecure.get(k) ?? null),
  secureSetItem: jest.fn(async (k: string, v: string) => void mockSecure.set(k, v)),
}));
const mockRequireOptional = jest.fn((_name: string): unknown => null);
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: (name: string) => mockRequireOptional(name) }));

import { Platform } from 'react-native';
import { randomBytes } from 'crypto';
import { IE_REPLAY_KV_KEY, parseIeField, type IeFieldV1 } from '@modules/smartpath-infoengine/src/group';
import { nearbyChannelKeyBase64 } from '@/mesh/reservedGroupKey';
import { createGroupIeRuntime, type GroupIeRuntime } from '@/features/smartpath/ieGroupRuntime';
import { testGroupSidecar } from '@/features/smartpath/engineSelfTest';
import type { MeshGroup } from '@/types';
import { memoryKv, standInEngine, standInNative } from './helpers/ieStandIn';

const group = (key: string): MeshGroup => ({ groupId: 'g1', groupName: 'G', groupKeyBase64: key, groupHashHex: 'aa', referencePressureHpa: 1013, createdAtMs: 1 } as unknown as MeshGroup);
const newKey = () => randomBytes(32).toString('base64');
const sleep = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const smazBody = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id, senderName: 'A', sentMs: Date.now(), smazB64: 'SGk=', origBytes: 2, ...extra });

afterEach(() => {
  mockFlags.enabled = true;
  (Platform as { OS: string }).OS = 'android';
});

describe('createGroupIeRuntime gates (null unless every check passes)', () => {
  const key = newKey();
  it.each([
    ['build flag off', () => { mockFlags.enabled = false; }, {}],
    ['iOS', () => { (Platform as { OS: string }).OS = 'ios'; }, {}],
    ['isAvailable false', () => undefined, { available: false }],
    ['ABI 3', () => undefined, { abi: 3 }],
    ['practical configuration 1', () => undefined, { config: 1 }],
    ['codec mask without 0x100 (USX)', () => undefined, { mask: 0x02f }],
    ['failed loopback (native and TS associated data disagree)', () => undefined, { tamperAd: true }],
  ])('%s', async (_n, arrange, opts) => {
    arrange();
    const native = standInNative(opts);
    const engine = require('@modules/smartpath-infoengine/src/engine').createInfoEngine(native);
    expect(await createGroupIeRuntime(group(key), 1001, { engine, kv: memoryKv() })).toBeNull();
    if (_n === 'build flag off' || _n === 'iOS') expect(native.calls).toHaveLength(0); // the engine is never touched
  });

  it('module not linked (no native module)', async () => {
    mockRequireOptional.mockReturnValue(null);
    expect(await createGroupIeRuntime(group(key), 1001, { kv: memoryKv() })).toBeNull();
    expect(mockRequireOptional).toHaveBeenCalledWith('SmartPathInfoEngine');
  });

  it('the public Nearby key and the friend-carry key are refused; so are short keys and bad member ids', async () => {
    const engine = standInEngine();
    expect(await createGroupIeRuntime(group(nearbyChannelKeyBase64()), 1001, { engine, kv: memoryKv() })).toBeNull();
    expect(await createGroupIeRuntime(group(nearbyChannelKeyBase64('smartpath-friend-carry-v1')), 1001, { engine, kv: memoryKv() })).toBeNull();
    expect(await createGroupIeRuntime(group('short'), 1001, { engine, kv: memoryKv() })).toBeNull();
    expect(await createGroupIeRuntime(group(key), 0, { engine, kv: memoryKv() })).toBeNull();
    expect(await createGroupIeRuntime(group(key), 70000, { engine, kv: memoryKv() })).toBeNull();
  });

  it('all checks pass: advertMask 1 and the sparse hello schedule', async () => {
    const rt = (await createGroupIeRuntime(group(key), 1001, { engine: standInEngine(), kv: memoryKv() }))!;
    expect(rt).not.toBeNull();
    expect(rt.advertMask).toBe(1);
    expect([0, 1, 2, 3, 14, 15, 30].map((i) => rt.helloFields(i))).toEqual([{ ief: 1 }, { ief: 1 }, { ief: 1 }, {}, {}, { ief: 1 }, { ief: 1 }]);
    await rt.close();
    expect(rt.advertMask).toBe(0);
    expect(rt.helloFields(0)).toEqual({});
  });

  it('defaults to the SQLCipher secureKv port (key smartpath-ie-replay-v1)', async () => {
    mockSecure.clear();
    const rt = (await createGroupIeRuntime(group(key), 1001, { engine: standInEngine() }))!;
    const b = (await createGroupIeRuntime(group(key), 1002, { engine: standInEngine() }))!;
    const body = smazBody('m_kv_1');
    body._ie = rt.sealGroupText('m_kv_1', 'Hi', body);
    const ie = b.takeInbound(body, true)!;
    b.observe({ ...ie, senderId: 1001, bodyId: 'm_kv_1', expectedText: 'Hi' });
    await sleep();
    expect(mockSecure.has(IE_REPLAY_KV_KEY)).toBe(true);
    expect([...mockSecure.keys()]).toEqual([IE_REPLAY_KV_KEY]);
    await rt.close();
    await b.close();
  });
});

describe('runtime behaviour', () => {
  let key: string;
  let a: GroupIeRuntime;
  let b: GroupIeRuntime;
  let kvB: ReturnType<typeof memoryKv>;
  beforeEach(async () => {
    key = newKey();
    kvB = memoryKv();
    a = (await createGroupIeRuntime(group(key), 1001, { engine: standInEngine(), kv: memoryKv() }))!;
    b = (await createGroupIeRuntime(group(key), 1002, { engine: standInEngine(), kv: kvB }))!;
  });
  afterEach(async () => {
    await a.close();
    await b.close();
  });

  const sealed = (id: string, text: string, extra: Record<string, unknown> = {}) => {
    const body = smazBody(id, extra);
    const f = a.sealGroupText(id, text, body);
    return { body, f: f as IeFieldV1 };
  };

  it('sealGroupText gives a strictly valid field and keeps smazB64/origBytes', () => {
    const { body, f } = sealed('m_ok_1', 'Hello group');
    expect(Object.keys(f).sort()).toEqual(['e', 'q', 'w']);
    expect(parseIeField(JSON.parse(JSON.stringify(f)))).not.toBeNull();
    expect(f.e).toHaveLength(20);
    expect(f.q).toBe(1);
    expect(body.smazB64).toBe('SGk=');
    expect(sealed('m_ok_2', 'again').f.q).toBe(2);
  });

  it('sealGroupText refuses bodies without smazB64, DM/capFor bodies, bad ids, oversize text and the budget', () => {
    expect(a.sealGroupText('m_x', 'x', { id: 'm_x', origBytes: 1 })).toBeNull();
    expect(a.sealGroupText('m_x', 'x', smazBody('m_x', { to: 5 }))).toBeNull();
    expect(a.sealGroupText('m_x', 'x', smazBody('m_x', { capFor: 'm_v' }))).toBeNull();
    expect(a.sealGroupText('bad id', 'x', smazBody('bad id'))).toBeNull();
    expect(a.sealGroupText('m_x', 'x'.repeat(2049), smazBody('m_x'))).toBeNull();
    expect(a.sealGroupText('m_x', 'x', smazBody('m_x', { re: { id: 'r', preview: 'p'.repeat(11_900) } }))).toBeNull();
    expect(a.counters()).toMatchObject({ 'send-skip-no-smaz': 1, 'send-skip-scope': 2, 'send-skip-body-id': 1, 'send-skip-text-size': 1, 'send-skip-budget': 1 });
  });

  it('takeInbound always deletes _ie and returns it only for bound, well-formed group text', () => {
    const { f } = sealed('m_in_1', 'x');
    const cases: [Record<string, unknown>, boolean, boolean][] = [
      [smazBody('m_in_1', { _ie: f }), true, true],
      [smazBody('m_in_1', { _ie: f }), false, false],
      [smazBody('m_in_1', { _ie: f, to: 1002 }), true, false],
      [smazBody('m_in_1', { _ie: f, capFor: 'm_v' }), true, false],
      [smazBody('bad id', { _ie: f }), true, false],
      [smazBody('m_in_1', { _ie: { ...f, x: 1 } }), true, false],
      [smazBody('m_in_1', { _ie: 'junk' }), true, false],
    ];
    for (const [body, bound, taken] of cases) {
      const r = b.takeInbound(body, bound);
      expect('_ie' in body).toBe(false);
      expect(r !== undefined).toBe(taken);
    }
    const plain = smazBody('m_plain');
    const before = JSON.stringify(plain);
    expect(b.takeInbound(plain, true)).toBeUndefined();
    expect(JSON.stringify(plain)).toBe(before);
    expect(b.counters()).toMatchObject({ 'skipped-binding': 1, 'skipped-dm': 1, 'skipped-capfor': 1, 'skipped-body-id': 1, 'skipped-malformed': 2 });
  });

  it('observe counts match / mismatch after a deferral, and replays', async () => {
    const one = sealed('m_ob_1', 'same text');
    const two = sealed('m_ob_2', 'engine text');
    const ie1 = b.takeInbound({ ...one.body, _ie: one.f }, true)!;
    const ie2 = b.takeInbound({ ...two.body, _ie: two.f }, true)!;
    b.observe({ ...ie1, senderId: 1001, bodyId: 'm_ob_1', expectedText: 'same text' });
    expect(b.counters().match).toBeUndefined(); // deferred: display never waits for the engine
    b.observe({ ...ie2, senderId: 1001, bodyId: 'm_ob_2', expectedText: 'smaz text' });
    b.observe({ ...ie1, senderId: 1001, bodyId: 'm_ob_1', expectedText: 'same text' });
    await sleep();
    expect(b.counters()).toMatchObject({ match: 1, mismatch: 1, replay: 1 });
    expect(kvB.writes.length).toBeGreaterThan(0);
  });

  it('openForDisplay returns text, then replay; a tampered field fails without burning the slot', async () => {
    const { f } = sealed('m_eo_1', 'مرحبا engine only');
    const w = Buffer.from(f.w, 'base64');
    w[3] = (w[3] ?? 0) ^ 1;
    const tampered = b.takeInbound({ id: 'm_eo_1', _ie: { ...f, w: w.toString('base64') } }, true)!;
    expect(await b.openForDisplay({ ...tampered, senderId: 1001, bodyId: 'm_eo_1' })).toEqual({ kind: 'fail', reason: 'auth' });
    const ie = b.takeInbound({ id: 'm_eo_1', _ie: f }, true)!;
    expect(await b.openForDisplay({ ...ie, senderId: 1002, bodyId: 'm_eo_1' })).toMatchObject({ kind: 'fail' });
    const r = await b.openForDisplay({ ...ie, senderId: 1001, bodyId: 'm_eo_1' });
    expect(r).toEqual({ kind: 'text', text: 'مرحبا engine only', wireBytes: Buffer.from(f.w, 'base64').length });
    expect(kvB.writes.length).toBeGreaterThan(0); // persisted before the text was returned
    expect(await b.openForDisplay({ ...ie, senderId: 1001, bodyId: 'm_eo_1' })).toEqual({ kind: 'replay' });
  });

  it('a new runtime instance loading the same kv (restart) rejects a frame already seen', async () => {
    const { f } = sealed('m_rs_1', 'restart me');
    const ie = b.takeInbound({ id: 'm_rs_1', _ie: f }, true)!;
    expect((await b.openForDisplay({ ...ie, senderId: 1001, bodyId: 'm_rs_1' })).kind).toBe('text');
    await b.close();
    const b2 = (await createGroupIeRuntime(group(key), 1002, { engine: standInEngine(), kv: kvB }))!;
    expect(await b2.openForDisplay({ ...ie, senderId: 1001, bodyId: 'm_rs_1' })).toEqual({ kind: 'replay' });
    const next = sealed('m_rs_2', 'new one');
    expect((await b2.openForDisplay({ field: next.f, senderId: 1001, bodyId: 'm_rs_2' })).kind).toBe('text');
    await b2.close();
  });

  it('an engine-only persistence failure gives persist-failed (no text)', async () => {
    const { f } = sealed('m_pf_1', 'not persisted');
    kvB.failSets = true;
    expect(await b.openForDisplay({ field: f, senderId: 1001, bodyId: 'm_pf_1' })).toEqual({ kind: 'fail', reason: 'persist-failed' });
    expect(b.counters()['persist-failed']).toBe(1);
  });

  it('switchGroup: a reserved key disables seal, open and advert; a normal key starts a new epoch', () => {
    const first = sealed('m_sw_1', 'x').f;
    a.switchGroup({ groupKeyBase64: nearbyChannelKeyBase64() });
    expect(a.advertMask).toBe(0);
    expect(a.sealGroupText('m_sw_2', 'x', smazBody('m_sw_2'))).toBeNull();
    a.switchGroup({ groupKeyBase64: key });
    expect(a.advertMask).toBe(1);
    const again = sealed('m_sw_3', 'x').f;
    expect(again.e).not.toBe(first.e);
    expect(again.q).toBe(1);
    b.switchGroup({ groupKeyBase64: nearbyChannelKeyBase64() });
    const body = smazBody('m_sw_3', { _ie: again });
    expect(b.takeInbound(body, true)).toBeUndefined();
    expect('_ie' in body).toBe(false);
  });

  it('a receiver refuses a packet with two frames (unexpected-frame)', async () => {
    const twoFrames = (await createGroupIeRuntime(group(key), 1003, { engine: standInEngine({ doubleFrame: true }), kv: memoryKv() }));
    expect(twoFrames).toBeNull(); // the loopback already refuses it at start
    const engine2 = standInEngine({ doubleFrame: true });
    const { buildGroupIeRuntime } = require('@/features/smartpath/ieGroupRuntime') as typeof import('@/features/smartpath/ieGroupRuntime');
    const { ReplayStore } = require('@modules/smartpath-infoengine/src/group') as typeof import('@modules/smartpath-infoengine/src/group');
    const sender = buildGroupIeRuntime({ engine: engine2, crypto: require('@/features/smartpath/ieGroupCrypto').nobleGroupCrypto, replay: ReplayStore.fromJSON('{"v":1,"F":0,"g":{}}', Date.now())!, groupKeyBase64: key, memberId: 1004, baseMask: 0 })!;
    const f = sender.sealGroupText('m_df_2', 'two', smazBody('m_df_2'))!;
    expect(f).not.toBeNull();
    expect(b.openNow({ field: f, senderId: 1004, bodyId: 'm_df_2' })).toEqual({ ok: false, reason: 'unexpected-frame' });
    await sender.close();
  });
});

describe('T-E1 group sidecar self-test section (stand-in engine in Jest; the real library runs it on device)', () => {
  it('prints PASS lines for AD agreement, KAT, round trip, refusals, replay, untouched body and rotation', () => {
    const lines = testGroupSidecar(standInEngine());
    expect(lines.every((l) => l.startsWith('PASS Group sidecar: '))).toBe(true);
    expect(lines.join('\n')).toMatch(/seal → _ie → open exact/);
    expect(lines.join('\n')).toMatch(/replay of the same field refused/);
    expect(lines.join('\n')).toMatch(/tampered w/);
    expect(lines.join('\n')).toMatch(/body without _ie unaffected/);
    expect(lines).toHaveLength(7);
  });

  it('fails loudly when native and TS associated data disagree', () => {
    expect(() => testGroupSidecar(standInEngine({ tamperAd: true }))).toThrow(/associated data differs/);
  });
});
