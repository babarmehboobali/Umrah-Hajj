/**
 * Cross-app fixture (SmartPath SDK SECURE_TRANSPORT_ADAPTER.md, sections 4, 9 and 12): a group text body sealed by the
 * rm-ie-v1 kit the way RoamMesh sends it (RoamMesh a69f2cf sendTextMessage: buildChatBody, then
 * `this.ie.sealGroupText(id, text, body)` and `body._ie = f`, then the outer seal with `_wb`) is opened by Hajj's REAL
 * receive path (processFrame -> processOwnFrame -> takeInbound -> deliver) and renders exactly the text its smazB64
 * carries, both when smazB64 is present (shown at once, engine copy verified in the shadow) and for an engine-only copy.
 *
 * Two variants: a FROZEN body (deterministic epoch randomness, fixed group key and clock; the exact JSON is pinned
 * below) and a LIVE body using the current public branch. The frozen RoamMesh source hash is verified independently.
 * The native engine is the Jest stand-in (RAW frames); the same kit files are pinned in ieGroupKit.test.ts.
 */
const savedEnv = { engine: process.env.EXPO_PUBLIC_SMARTPATH_ENGINE, send: process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND };
process.env.EXPO_PUBLIC_SMARTPATH_ENGINE = '1';
delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND;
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
jest.mock('@modules/smartpath-infoengine', () => {
  const { standInEngine } = require('./helpers/ieStandIn');
  const engine = standInEngine();
  return { getInfoEngine: () => engine, isInfoEngineModuleLinked: () => true };
});
const mockReplayKv = new Map<string, string>();
jest.mock('@/store/secureKv', () => {
  const actual = jest.requireActual('@/store/secureKv');
  return {
    ...actual,
    secureGetItem: (k: string) => (k === 'smartpath-ie-replay-v1' ? Promise.resolve(mockReplayKv.get(k) ?? null) : actual.secureGetItem(k)),
    secureSetItem: (k: string, v: string) => (k === 'smartpath-ie-replay-v1' ? Promise.resolve(void mockReplayKv.set(k, v)) : actual.secureSetItem(k, v)),
  };
});

import '../src/polyfills';
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { makeFrame, SeenCache, wireBindingFor, WIRE_BINDING_KEY, type WireFrame } from '../src/mesh/MeshProtocol';
import { base64ToBytes, bytesToBase64 } from '../src/engines/BeaconProtocol';
import { smazCompress, smazDecompress } from '../src/engines/SmazCodec';
import { ReplayStore, type IeFieldV1 } from '@modules/smartpath-infoengine/src/group';
import { nobleGroupCrypto } from '../src/features/smartpath/ieGroupCrypto';
import { buildGroupIeRuntime, createGroupIeRuntime, type GroupIeRuntime } from '../src/features/smartpath/ieGroupRuntime';
import type { MeshGroup, MeshMessage } from '../src/types';
import { KAT, memoryKv, standInEngine } from './helpers/ieStandIn';

/**
 * FROZEN: what a RoamMesh member (memberId 4821) sends in the group whose key is KAT.groupKeyBase64, at
 * KAT.epochMs, with epoch random bytes a0 a1 … a8. Generated once with the vendored kit (sdk_commit a72c43b sources).
 */
const FROZEN = {
  senderId: KAT.memberId,
  groupKeyBase64: KAT.groupKeyBase64,
  sentAtMs: KAT.epochMs,
  text: 'Meet at gate 79 after Isha · نلتقي عند البوابة ٧٩ · گیٹ 79 · 79号门 👋',
  body: {
    id: 'm_roammesh_fixture_1',
    senderName: 'Aisha',
    sentMs: 1790000000000,
    smazB64: '/01lZXQgYXQgZ2F0ZSA3OSBhZnRlciBJc2hhIMK3INmG2YTYqtmC2Yog2LnZhtivINin2YTYqNmI2KfYqNipINmn2akgwrcg2q/bjNm5IDc5IMK3IDc55Y+36ZeoIPCfkYs=',
    origBytes: 97,
    _ie: {
      e: 'AaDEUGwAoKGio6Slpqeo',
      q: 1,
      w: 'gI8VmbHgTh3yh8jyufuLfzMXlvqxHAhjuwNurdIXdSLMixXksFMSkmMfmZ5rcGTrWQqYDWtll+i5jLQxhe6PyTpyIzsITG9GW99gScl5GuNiOaIR2OFrBuq+lnp2Fptv3WNP+nC58rkimr+64Egf7ZY7E8xDR3s=',
    },
  },
} as const;

/** sha256 of `private buildChatBody … }` in RoamMesh a69f2cf application/RoamMesh-5.0/src/engines/P2PMeshBridge.ts. */
const ROAMMESH_A69F2CF_BUILD_CHAT_BODY_SHA256 = '9855748ccdffc7629a53499c6e6bb681945f08b37ac2fd8b8b4ca4d617992b80';

const ctl = p2pMeshController as any;
let group: MeshGroup;
type Body = Record<string, any>;
const smazText = (b: Body): string => smazDecompress(base64ToBytes(String(b.smazB64)));

async function frameFrom(body: Body, groupKeyBase64: string, from: number): Promise<WireFrame> {
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify({ ...body, [WIRE_BINDING_KEY]: wireBindingFor('chat') })), groupKeyBase64, from);
  return makeFrame(env.nonceHex, from, 'chat', env);
}

/** What Hajj's bridge hands to the UI for these message ids. */
async function receive(frame: WireFrame): Promise<MeshMessage[]> {
  const shown: MeshMessage[] = [];
  const cb = ctl.callbacks;
  const orig = cb.onMessageReceived;
  cb.onMessageReceived = (m: MeshMessage) => { shown.push(m); orig(m); };
  try {
    await ctl.processFrame(frame, 'peerRoam', 'ble');
  } finally {
    cb.onMessageReceived = orig;
  }
  return shown;
}

/** Gives the bridge a fresh receiver runtime (empty replay window) and forgets which message ids it has shown. */
async function freshReceiver(g: MeshGroup, now?: () => number): Promise<GroupIeRuntime> {
  const old = ctl.ie as GroupIeRuntime | null;
  await old?.close();
  const r = (await createGroupIeRuntime(g, ctl.profile.memberId, { engine: standInEngine(), kv: memoryKv(), now }))!;
  expect(r).not.toBeNull();
  ctl.ie = r;
  ctl.engineCaps = r.engineCaps;
  ctl.seenMessages = new SeenCache(2000, 6 * 60 * 60 * 1000);
  return r;
}
const sleep = (ms = 10) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  jest.useRealTimers();
  group = await createAndStartGroup('IeCrossApp', {});
  expect(ctl.running).toBe(true);
  expect(ctl.ie).not.toBeNull();
  expect(ctl.profile.memberId).not.toBe(KAT.memberId);
});
afterAll(() => {
  stopMeshSession();
  if (savedEnv.engine === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
  else process.env.EXPO_PUBLIC_SMARTPATH_ENGINE = savedEnv.engine;
  if (savedEnv.send !== undefined) process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND = savedEnv.send;
});

describe('frozen RoamMesh-sent body', () => {
  const fixtureGroup = (): MeshGroup => ({ ...group, groupId: group.groupId + '-fixture', groupKeyBase64: FROZEN.groupKeyBase64 });
  // The frozen epoch is from KAT.epochMs; Hajj's receiver runs on that clock so the 48 h session-age bound holds.
  const clock = () => FROZEN.sentAtMs + 60_000;

  it('the kit, called as RoamMesh calls it, still produces exactly this body', () => {
    const det = (n: number) => Uint8Array.from({ length: n }, (_, i) => 0xa0 + i);
    const roam = buildGroupIeRuntime({
      engine: standInEngine(),
      crypto: { ...nobleGroupCrypto, randomBytes: det },
      replay: ReplayStore.fromJSON('{"v":1,"F":0,"g":{}}', FROZEN.sentAtMs)!,
      groupKeyBase64: FROZEN.groupKeyBase64,
      memberId: FROZEN.senderId,
      now: () => FROZEN.sentAtMs,
      baseMask: 0,
    })!;
    const { _ie, ...plain } = FROZEN.body;
    const body: Body = { id: plain.id, senderName: plain.senderName, sentMs: plain.sentMs, smazB64: bytesToBase64(smazCompress(FROZEN.text)), origBytes: new TextEncoder().encode(FROZEN.text).length };
    expect(body).toEqual(plain);
    expect(roam.sealGroupText(body.id, FROZEN.text, body)).toEqual(_ie);
    void roam.close();
  });

  it('Hajj shows the smazB64 text at once and the engine copy verifies in the shadow (match)', async () => {
    await ctl.start(fixtureGroup(), ctl.profile, ctl.callbacks);
    const r = await freshReceiver(fixtureGroup(), clock);
    const shown = await receive(await frameFrom(FROZEN.body, FROZEN.groupKeyBase64, FROZEN.senderId));
    expect(shown).toHaveLength(1);
    expect(shown[0]!.id).toBe(FROZEN.body.id);
    expect(shown[0]!.text).toBe(FROZEN.text);
    expect(shown[0]!.text).toBe(smazText(FROZEN.body));
    await sleep();
    expect(r.counters()).toMatchObject({ match: 1 });
    expect(r.counters().mismatch).toBeUndefined();
  });

  it('an engine-only copy of the same field renders the same text as smazB64', async () => {
    const r = await freshReceiver(fixtureGroup(), clock);
    const { smazB64: _s, origBytes: _o, ...engineOnly } = FROZEN.body;
    const shown = await receive(await frameFrom(engineOnly, FROZEN.groupKeyBase64, FROZEN.senderId));
    expect(shown).toHaveLength(1);
    expect(shown[0]!.id).toBe(FROZEN.body.id);
    expect(shown[0]!.text).toBe(smazText(FROZEN.body));
    expect(shown[0]!.compressedBytes).toBe(Buffer.from(FROZEN.body._ie.w, 'base64').length);
    expect(shown[0]!.originalBytes).toBe(FROZEN.body.origBytes);
    expect(r.counters()).toMatchObject({ 'engine-display': 1 });
  });

  it('a different group key (another group) cannot open it: placeholder, never wrong text', async () => {
    await ctl.start(group, ctl.profile, ctl.callbacks);
    await freshReceiver(group, clock);
    const { smazB64: _s, origBytes: _o, ...engineOnly } = FROZEN.body;
    const shown = await receive(await frameFrom(engineOnly, group.groupKeyBase64, FROZEN.senderId));
    expect(shown.map((m) => [m.id, m.type, m.text])).toEqual([[`ienodec_${FROZEN.body.id}`, 'system', 'A message could not be shown on this phone.']]);
  });
});

describe('live RoamMesh-sent body (buildChatBody + sealGroupText, as RoamMesh a69f2cf sendTextMessage)', () => {
  let roam: GroupIeRuntime;
  const ROAM_ID = 6001;
  beforeAll(async () => {
    if (ctl.group?.groupId !== group.groupId) await ctl.start(group, ctl.profile, ctl.callbacks);
    roam = (await createGroupIeRuntime(group, ROAM_ID, { engine: standInEngine(), kv: memoryKv() }))!;
    expect(roam).not.toBeNull();
  });
  afterAll(() => roam?.close());

  /** RoamMesh's send steps for group text (opts.to undefined, no capFor). */
  function roamMeshBody(text: string, opts: { mentions?: number[]; forwarded?: boolean } = {}): Body {
    const id = ctl.newMsgId('m') as string;
    const content: Body = { smazB64: bytesToBase64(smazCompress(text)), origBytes: new TextEncoder().encode(text).length };
    if (opts.forwarded) content.fwd = true;
    if (opts.mentions) content.mentions = opts.mentions;
    const { body } = ctl.buildChatBody(id, content, undefined) as { body: Body };
    const f = roam.sealGroupText(id, text, body);
    expect(f).not.toBeNull();
    body._ie = f as IeFieldV1;
    return body;
  }

  it('preserves the historic sender pin and the current public wire contract without bypassing audience policy', () => {
    const historical = fs.readFileSync(path.join(__dirname, 'fixtures', 'ie-buildChatBody-a69f2cf.txt'));
    expect(createHash('sha256').update(historical).digest('hex')).toBe(ROAMMESH_A69F2CF_BUILD_CHAT_BODY_SHA256);
    const content = { smazB64: bytesToBase64(smazCompress('shared text')), origBytes: 11, fwd: true };
    expect(ctl.buildChatBody('m_current_contract', content, undefined)).toEqual({
      body: { id:'m_current_contract', sentMs:expect.any(Number), senderName:ctl.profile.displayName, ...content },
      e2e: false,
    });
    // The current builder deliberately differs from the pinned implementation for addressed messages.
    expect(ctl.buildChatBody('m_no_verified_peer', content, 61000)).toBeNull();
  });

  it.each([
    ['English', 'Meet at the clock tower after Fajr'],
    ['Arabic', 'نلتقي عند برج الساعة بعد الفجر'],
    ['Urdu', 'فجر کے بعد کلاک ٹاور پر ملیں'],
    ['mixed + emoji', 'Gate 79 · باب ٧٩ · 79号门 👋🕋'],
  ])('%s: smaz + `_ie` shows the smazB64 text and verifies; the engine-only copy renders the same text', async (_n, text) => {
    const r = await freshReceiver(group);
    const body = roamMeshBody(text, { mentions: [ctl.profile.memberId], forwarded: true });
    const shown = await receive(await frameFrom(body, group.groupKeyBase64, ROAM_ID));
    expect(shown).toHaveLength(1);
    expect(shown[0]!.text).toBe(smazText(body));
    expect(shown[0]!.text).toBe(text);
    await sleep();
    expect(r.counters()).toMatchObject({ match: 1 });

    const r2 = await freshReceiver(group);
    const { smazB64: _s, origBytes: _o, ...engineOnly } = body;
    const shown2 = await receive(await frameFrom(engineOnly, group.groupKeyBase64, ROAM_ID));
    expect(shown2).toHaveLength(1);
    expect(shown2[0]!.id).toBe(body.id);
    expect(shown2[0]!.text).toBe(smazText(body));
    expect(shown2[0]!.forwarded).toBe(true);
    expect(r2.counters()).toMatchObject({ 'engine-display': 1 });
  });
});
