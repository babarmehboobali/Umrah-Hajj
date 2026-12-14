/**
 * B3.4 owner decision 2026-12-03 (relay consent policy, CORRECTED), engine level, through the real processFrame,
 * relay, DTN flush, history serving, beacon relay and internet offer paths of P2PMeshBridge with the real vendored
 * ledger and the real relay controls (only the native radio and the internet bridge transport are fakes).
 *
 * Phone B (this engine) sits between A (sender, member 4242) and C. "Carried" means B put A's frame back on the radio
 * (re-broadcast / flood, DTN flush, history reply) or offered it to the internet bridge.
 *
 * AT-RC1 before Agree nothing of anyone else's is carried; B's own messages and receipts work.
 * AT-RC2 B declines Offline group relay only: A's message is not passed on over the radio; B's own messages flow.
 * AT-RC3 B agrees: A -> C through B over the radio; B's metered usage does not change.
 * AT-RC4 Stop All pauses offline group relay, community relay, gateway and emergency relay at once; Resume restores.
 * AT-RC5 35 % battery (charging and not) pauses every volunteer path; 80 % resumes without a restart.
 * AT-RC6 each control independent, including Emergency relay ON with the others OFF (only others' SOS is forwarded).
 */
delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
(globalThis as any).__DEV__ = false;
const native = {
  isAvailable: () => true,
  startMesh: jest.fn(async () => ({ ok: true, errors: {} })),
  stopMesh: jest.fn(async () => {}),
  broadcastPayload: jest.fn(async (_c: string, _d: string) => 1),
  sendPayloadTo: jest.fn(async (_p: string, _c: string, _d: string) => 1),
  noteEngineRunning: jest.fn(async () => {}),
  setWifiDirectEnabled: jest.fn(async () => ({ ok: true })),
  addBeaconListener: () => ({ remove: () => {} }),
  addPayloadListener: () => ({ remove: () => {} }),
  addPeerStateListener: () => ({ remove: () => {} }),
  addRadioErrorListener: () => ({ remove: () => {} }),
  addRadioStateListener: () => ({ remove: () => {} }),
  updateBeaconPayload: jest.fn(async () => {}),
  setDutyCycleMode: jest.fn(async () => {}),
  setCommunityRelayEnabled: jest.fn(async (_e: boolean) => {}),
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
import { applyVolunteerSettingsToEngine, createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { makeFrame, wireBindingFor, WIRE_BINDING_KEY, type MeshChannel, type WireFrame } from '../src/mesh/MeshProtocol';
import { routingTagFor, utcDayIndex } from '../src/mesh/InternetBridge';
import { base64ToBytes, bytesToBase64, encodeBeaconFrame } from '../src/engines/BeaconProtocol';
import { useAppStore } from '../src/store/useAppStore';
import { useMeshStore } from '../src/store/useMeshStore';
import { CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, volunteerLedger } from '../src/mesh/relayAccounting/volunteerLedger';
import type { RelayAccounting } from '../src/mesh/relayAccounting/relayAccounting';
import type { MeshGroup } from '../src/types';

const ctl = p2pMeshController as any;
let group: MeshGroup;
let ledger: RelayAccounting;
const offers: Array<{ frame: WireFrame; source: string }> = [];
let realBridge: unknown;
let seq = 0;
const STRANGER_KEY = 'U1RSQU5HRVJTVFJBTkdFUlNUUkFOR0VSU1RSQU5HRVI=';

async function memberFrame(ch: MeshChannel, opts: { from?: number; key?: string; id?: string } = {}): Promise<{ frame: WireFrame; bodyId: string }> {
  seq += 1;
  const bodyId = opts.id ?? `rc-${ch}-${seq}-${Date.now()}`;
  const key = opts.key ?? group.groupKeyBase64;
  const body = { id: bodyId, senderName: 'A', sentMs: Date.now(), text: `hello ${seq}`, [WIRE_BINDING_KEY]: wireBindingFor(ch) };
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), key, opts.from ?? 4242);
  return { frame: { ...makeFrame(env.nonceHex, opts.from ?? 4242, ch, env), rt: routingTagFor(key, utcDayIndex(Date.now())) }, bodyId };
}

function radioFrames(): WireFrame[] {
  const out: WireFrame[] = [];
  const decode = (b64: string) => {
    try {
      out.push(JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) as WireFrame);
    } catch {
      /* not a mesh frame */
    }
  };
  for (const c of native.broadcastPayload.mock.calls) if (c[0] === 'mesh') decode(c[1]);
  for (const c of native.sendPayloadTo.mock.calls) if (c[1] === 'mesh') decode(c[2]);
  return out;
}
const carriedOnRadio = (id: string) => radioFrames().some((f) => f.id === id);
const offeredToInternet = (id: string) => offers.some((o) => o.frame.id === id);
const selfId = () => ctl.profile.memberId as number;
const ownRadioFrames = (ch: MeshChannel) => radioFrames().filter((f) => f.o === selfId() && f.ch === ch);
const settle = () => new Promise((r) => setTimeout(r, 150));

type Choice = { groupRelay?: boolean; community?: boolean; gateway?: boolean; emergency?: boolean };
function agree(c: Choice = {}): void {
  const all = { groupRelay: true, community: true, gateway: true, emergency: true, ...c };
  useAppStore.setState({
    connectivityPrompt: 'agreed', connectivityConsentAt: 1, relayConsentAt: 1, connectivityConsentVersion: CONNECTIVITY_CONSENT_VERSION,
    groupRelayEnabled: all.groupRelay, communityRelayEnabled: all.community, helpMyGroupsEnabled: all.gateway, emergencyRelayEnabled: all.emergency,
  });
  ledger.giveConsent(CONNECTIVITY_CONSENT_VERSION);
  applyVolunteerSettingsToEngine();
}
function notAgreed(): void {
  // Fresh install: the four controls are only proposed on the screen; the store and the ledger hold no agreement.
  useAppStore.setState({ connectivityPrompt: 'pending', connectivityConsentAt: null, relayConsentAt: null, connectivityConsentVersion: null, groupRelayEnabled: false, communityRelayEnabled: false, helpMyGroupsEnabled: false, emergencyRelayEnabled: false });
  ledger.withdrawConsent();
  applyVolunteerSettingsToEngine();
}

beforeAll(async () => {
  jest.useRealTimers();
  group = await createAndStartGroup('RcB34', {});
  resetVolunteerLedgerForTests();
  ledger = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined });
  setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
  realBridge = ctl.internetBridge;
  const fake: Record<string, unknown> = {
    isUsable: () => true,
    holdsFrame: () => false,
    currentOwnTag: () => null,
    offer: (frame: WireFrame, source: string) => {
      offers.push({ frame, source });
      return true;
    },
  };
  ctl.internetBridge = new Proxy(fake, { get: (t, k) => (k in t ? t[k as string] : () => undefined) });
});
afterAll(() => {
  for (const t of ctl.deferredUploads?.values?.() ?? []) clearTimeout(t);
  ctl.internetBridge = realBridge;
  stopMeshSession();
});
beforeEach(() => {
  offers.length = 0;
  native.broadcastPayload.mockClear();
  native.sendPayloadTo.mockClear();
  native.broadcastPayload.mockImplementation(async () => 1);
  ledger.resume();
  setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
});

describe('AT-RC1: before Agree nothing of anyone else is carried', () => {
  beforeEach(() => notAgreed());

  it('A\'s group message is received but not re-broadcast, not kept for carry and not offered to the internet', async () => {
    const { frame, bodyId } = await memberFrame('chat');
    await ctl.processFrame(frame, 'peerA', 'ble');
    await settle();
    expect(useMeshStore.getState().messages.some((m) => m.id === bodyId)).toBe(true);
    expect(carriedOnRadio(frame.id)).toBe(false);
    expect(offeredToInternet(frame.id)).toBe(false);
    expect(ctl.dtnCache.size).toBe(0);
    // B's own delivery receipt still goes out.
    expect(ownRadioFrames('ack').length).toBeGreaterThan(0);
  });

  it('a member\'s SOS, a stranger\'s message and a stranger\'s SOS are not carried', async () => {
    const sos = await memberFrame('sos');
    const strangerChat = await memberFrame('chat', { key: STRANGER_KEY, from: 777 });
    const strangerSos = await memberFrame('sos', { key: STRANGER_KEY, from: 778 });
    for (const f of [sos, strangerChat, strangerSos]) await ctl.processFrame(f.frame, 'peerA', 'ble');
    await settle();
    for (const f of [sos, strangerChat, strangerSos]) {
      expect(carriedOnRadio(f.frame.id)).toBe(false);
      expect(offeredToInternet(f.frame.id)).toBe(false);
    }
  });

  it('history is not served for A\'s message, but B\'s own message is', async () => {
    const { frame, bodyId } = await memberFrame('chat');
    await ctl.processFrame(frame, 'peerA', 'ble');
    const mine = await p2pMeshController.sendTextMessage('mine before agree');
    await settle();
    native.broadcastPayload.mockClear();
    ctl.histReplyBudget = new (ctl.histReplyBudget.constructor)();
    await ctl.respondHistWant([bodyId, mine!.id], Date.now());
    expect(carriedOnRadio(frame.id)).toBe(false);
    expect(radioFrames().some((f) => f.o === selfId() && f.ch === 'chat')).toBe(true);
  });

  it('a member\'s beacon is not relayed', async () => {
    ctl.maybeRelayBeacon(5151, false, 'AAAAAAAAAAAAAAAAAAAAAA==', -60, Date.now());
    ctl.maybeRelayBeacon(5152, true, 'AAAAAAAAAAAAAAAAAAAAAA==', -60, Date.now());
    await settle();
    expect(ownRadioFrames('beacon_relay')).toHaveLength(0);
  });

  it('B\'s own messages are sent', async () => {
    const m = await p2pMeshController.sendTextMessage('hello from B');
    await settle();
    expect(m).not.toBeNull();
    expect(ownRadioFrames('chat').length).toBeGreaterThan(0);
  });
});

describe('AT-RC2 / AT-RC3: Offline group relay', () => {
  it('declined (others on): A -> C via B does not happen over the radio; B sends and receives its own group messages', async () => {
    agree({ groupRelay: false });
    const { frame, bodyId } = await memberFrame('chat');
    await ctl.processFrame(frame, 'peerA', 'ble');
    const mine = await p2pMeshController.sendTextMessage('B to the group');
    await settle();
    expect(carriedOnRadio(frame.id)).toBe(false);
    expect(useMeshStore.getState().messages.some((m) => m.id === bodyId)).toBe(true);
    expect(mine).not.toBeNull();
    expect(ownRadioFrames('chat').length).toBeGreaterThan(0);
    expect(ownRadioFrames('ack').length).toBeGreaterThan(0);
  });

  it('agreed: A -> C via B over the radio, and B\'s metered usage does not change', async () => {
    agree({});
    const before = ledger.state();
    const { frame } = await memberFrame('chat');
    await ctl.processFrame(frame, 'peerA', 'ble');
    await settle();
    expect(carriedOnRadio(frame.id)).toBe(true);
    const after = ledger.state();
    expect(after.meteredUsedBytes).toBe(before.meteredUsedBytes);
    expect(after.unmeteredUsedBytes).toBe(before.unmeteredUsedBytes);
  });

  it('DTN carry: a kept frame is not flushed while Offline group relay is off, and is dropped when it is switched off', async () => {
    agree({});
    const { frame } = await memberFrame('chat');
    native.broadcastPayload.mockImplementation(async (_c: string, d: string) => (Buffer.from(d, 'base64').toString('utf8').includes(frame.id) ? 0 : 1));
    native.sendPayloadTo.mockImplementationOnce(async () => 0);
    await ctl.processFrame(frame, 'peerA', 'ble');
    await settle();
    const relayId = frame.id;
    expect(ctl.dtnCache.copiesLeft(relayId)).toBeGreaterThan(0);
    native.broadcastPayload.mockImplementation(async () => 1);
    native.broadcastPayload.mockClear();
    native.sendPayloadTo.mockClear();
    ledger.stopAll();
    await ctl.flushDtnRelay('peerC');
    expect(carriedOnRadio(relayId)).toBe(false);
    ledger.resume();
    useAppStore.getState().setGroupRelayEnabled(false);
    applyVolunteerSettingsToEngine();
    expect(ctl.dtnCache.copiesLeft(relayId)).toBeUndefined();
    await ctl.flushDtnRelay('peerC');
    expect(carriedOnRadio(relayId)).toBe(false);
  });

  it('DTN carry: Stop All pauses what is carried for others (kept, owner decision 2), withdrawal drops it; the battery minimum only pauses it until 80 %', async () => {
    agree({});
    const kept = async () => {
      const { frame } = await memberFrame('chat');
      native.broadcastPayload.mockImplementation(async (_c: string, d: string) => (Buffer.from(d, 'base64').toString('utf8').includes(frame.id) ? 0 : 1));
      await ctl.processFrame(frame, 'peerA', 'ble');
      await settle();
      native.broadcastPayload.mockImplementation(async () => 1);
      expect(ctl.dtnCache.copiesLeft(frame.id)).toBeGreaterThan(0);
      return frame;
    };
    const a = await kept();
    ledger.stopAll();
    applyVolunteerSettingsToEngine();
    // B3.4 DF-2 (owner decision 2 'Stop All keeps'): kept, not forwarded until Resume.
    expect(ctl.dtnCache.copiesLeft(a.id)).toBeGreaterThan(0);
    native.broadcastPayload.mockClear();
    native.sendPayloadTo.mockClear();
    await ctl.flushDtnRelay('peerC1');
    expect(carriedOnRadio(a.id)).toBe(false);
    ledger.resume();
    applyVolunteerSettingsToEngine();
    await ctl.flushDtnRelay('peerC1');
    expect(carriedOnRadio(a.id)).toBe(true);
    ledger.withdrawConsent();
    applyVolunteerSettingsToEngine();
    expect(ctl.dtnCache.copiesLeft(a.id)).toBeUndefined();
    ledger.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    applyVolunteerSettingsToEngine();
    const b = await kept();
    setVolunteerEnvironment({ batteryPct: 35, charging: true });
    applyVolunteerSettingsToEngine();
    native.broadcastPayload.mockClear();
    native.sendPayloadTo.mockClear();
    await ctl.flushDtnRelay('peerC2');
    expect(carriedOnRadio(b.id)).toBe(false);
    expect(ctl.dtnCache.copiesLeft(b.id)).toBeGreaterThan(0);
    setVolunteerEnvironment({ batteryPct: 80, charging: true });
    await ctl.flushDtnRelay('peerC3');
    expect(carriedOnRadio(b.id)).toBe(true);
  });

  it('history serving of A\'s message needs Offline group relay', async () => {
    agree({ groupRelay: false });
    const { frame, bodyId } = await memberFrame('chat');
    await ctl.processFrame(frame, 'peerA', 'ble');
    await settle();
    native.broadcastPayload.mockClear();
    ctl.histReplyBudget = new (ctl.histReplyBudget.constructor)();
    await ctl.respondHistWant([bodyId], Date.now());
    expect(carriedOnRadio(frame.id)).toBe(false);
    agree({});
    ctl.histReplyBudget = new (ctl.histReplyBudget.constructor)();
    await ctl.respondHistWant([bodyId], Date.now());
    expect(carriedOnRadio(frame.id)).toBe(true);
  });

  it('the group mailbox runs only with Offline group relay', () => {
    agree({ groupRelay: false });
    useAppStore.setState({ groupMailbox: true });
    ctl.localCharging = true;
    ctl.refreshMailboxMode();
    expect(ctl.dtnCache.mailboxMode).toBe(false);
    agree({});
    ctl.refreshMailboxMode();
    expect(ctl.dtnCache.mailboxMode).toBe(true);
  });

  it('a member\'s beacon is relayed only with Offline group relay; an SOS beacon only with Emergency relay', async () => {
    agree({ groupRelay: false, emergency: true });
    ctl.maybeRelayBeacon(6161, false, 'AAAAAAAAAAAAAAAAAAAAAA==', -60, Date.now());
    await settle();
    expect(ownRadioFrames('beacon_relay')).toHaveLength(0);
    ctl.maybeRelayBeacon(6162, true, 'AAAAAAAAAAAAAAAAAAAAAA==', -60, Date.now());
    await settle();
    expect(ownRadioFrames('beacon_relay')).toHaveLength(1);
    native.broadcastPayload.mockClear();
    agree({ groupRelay: true, emergency: false });
    ctl.maybeRelayBeacon(6163, true, 'AAAAAAAAAAAAAAAAAAAAAA==', -60, Date.now());
    await settle();
    expect(ownRadioFrames('beacon_relay')).toHaveLength(0);
    ctl.maybeRelayBeacon(6164, false, 'AAAAAAAAAAAAAAAAAAAAAA==', -60, Date.now());
    await settle();
    expect(ownRadioFrames('beacon_relay')).toHaveLength(1);
  });

  it('an own-group frame that came from the internet is re-broadcast only with Internet gateway and Offline group relay', async () => {
    agree({ gateway: false });
    const a = await memberFrame('chat');
    await ctl.processFrame(a.frame, undefined, 'internet');
    await settle();
    expect(carriedOnRadio(a.frame.id)).toBe(false);
    agree({});
    const b = await memberFrame('chat');
    await ctl.processFrame(b.frame, undefined, 'internet');
    await settle();
    expect(carriedOnRadio(b.frame.id)).toBe(true);
  });
});

describe('AT-RC4 / AT-RC5: Stop All and the battery minimum pause all four controls', () => {
  async function fourFrames() {
    return {
      chat: await memberFrame('chat'),
      sos: await memberFrame('sos'),
      stranger: await memberFrame('chat', { key: STRANGER_KEY, from: 900 + (seq % 50) }),
      strangerSos: await memberFrame('sos', { key: STRANGER_KEY, from: 950 + (seq % 40) }),
    };
  }
  async function expectNothingCarried() {
    const f = await fourFrames();
    for (const x of Object.values(f)) await ctl.processFrame(x.frame, 'peerA', 'ble');
    await settle();
    for (const [k, x] of Object.entries(f)) expect([k, carriedOnRadio(x.frame.id), offeredToInternet(x.frame.id)]).toEqual([k, false, false]);
    const mine = await p2pMeshController.sendTextMessage('own message still goes');
    await settle();
    expect(mine).not.toBeNull();
    expect(ownRadioFrames('chat').length).toBeGreaterThan(0);
    expect(ownRadioFrames('ack').length).toBeGreaterThan(0);
  }
  async function expectAllCarried() {
    const f = await fourFrames();
    for (const x of Object.values(f)) await ctl.processFrame(x.frame, 'peerA', 'ble');
    await settle();
    for (const [k, x] of Object.entries(f)) expect([k, carriedOnRadio(x.frame.id)]).toEqual([k, true]);
    expect(offeredToInternet(f.chat.frame.id)).toBe(true);
    expect(offeredToInternet(f.sos.frame.id)).toBe(true);
  }

  it('Stop All: nothing carried for anyone, own messages continue; Resume restores all four', async () => {
    agree({});
    ledger.stopAll();
    applyVolunteerSettingsToEngine();
    await expectNothingCarried();
    ledger.resume();
    applyVolunteerSettingsToEngine();
    offers.length = 0;
    native.broadcastPayload.mockClear();
    await expectAllCarried();
  });

  it.each([true, false])('35 %% battery (charging %s): nothing carried; 80 %% resumes without a restart', async (charging) => {
    agree({});
    setVolunteerEnvironment({ batteryPct: 35, charging });
    applyVolunteerSettingsToEngine();
    await expectNothingCarried();
    setVolunteerEnvironment({ batteryPct: 80, charging });
    applyVolunteerSettingsToEngine();
    offers.length = 0;
    native.broadcastPayload.mockClear();
    await expectAllCarried();
  });
});

describe('AT-RC6: each control is independent', () => {
  async function run(c: Choice) {
    agree(c);
    const f = {
      chat: await memberFrame('chat'),
      sos: await memberFrame('sos'),
      stranger: await memberFrame('chat', { key: STRANGER_KEY, from: 1100 + (seq % 50) }),
      strangerSos: await memberFrame('sos', { key: STRANGER_KEY, from: 1200 + (seq % 50) }),
    };
    for (const x of Object.values(f)) await ctl.processFrame(x.frame, 'peerA', 'ble');
    await settle();
    const r = (x: { frame: WireFrame }) => ({ radio: carriedOnRadio(x.frame.id), internet: offeredToInternet(x.frame.id) });
    return { chat: r(f.chat), sos: r(f.sos), stranger: r(f.stranger), strangerSos: r(f.strangerSos) };
  }

  it('Emergency relay ON, the other three OFF: only other people\'s SOS is forwarded (radio and internet)', async () => {
    expect(await run({ groupRelay: false, community: false, gateway: false, emergency: true })).toEqual({
      chat: { radio: false, internet: false },
      sos: { radio: true, internet: true },
      stranger: { radio: false, internet: false },
      strangerSos: { radio: true, internet: true },
    });
  });

  it('Offline group relay ON only: members\' messages over the radio, no SOS, no strangers, nothing to the internet', async () => {
    expect(await run({ groupRelay: true, community: false, gateway: false, emergency: false })).toEqual({
      chat: { radio: true, internet: false },
      sos: { radio: false, internet: false },
      stranger: { radio: false, internet: false },
      strangerSos: { radio: false, internet: false },
    });
  });

  it('Internet gateway ON only: members\' messages to the internet, nothing on the radio', async () => {
    expect(await run({ groupRelay: false, community: false, gateway: true, emergency: false })).toEqual({
      chat: { radio: false, internet: true },
      sos: { radio: false, internet: false },
      stranger: { radio: false, internet: false },
      strangerSos: { radio: false, internet: false },
    });
  });

  it('Offline community relay ON only: strangers\' messages over the radio, nothing else', async () => {
    expect(await run({ groupRelay: false, community: true, gateway: false, emergency: false })).toEqual({
      chat: { radio: false, internet: false },
      sos: { radio: false, internet: false },
      stranger: { radio: true, internet: false },
      strangerSos: { radio: false, internet: false },
    });
  });

  it('everything except Emergency relay: no SOS of anyone else is forwarded', async () => {
    const r = await run({ groupRelay: true, community: true, gateway: true, emergency: false });
    expect(r.sos).toEqual({ radio: false, internet: false });
    expect(r.strangerSos).toEqual({ radio: false, internet: false });
    expect(r.chat).toEqual({ radio: true, internet: true });
    expect(r.stranger).toEqual({ radio: true, internet: true });
  });
});

// A member's beacon wrapped in a beacon_relay frame by another member. Its SOS / stillness flag decides the control on
// this (second) hop too: Emergency relay, not Offline group relay.
async function beaconRelay(kind: 'sos' | 'stillness' | 'plain', key = group.groupKeyBase64, hashHex = group.groupHashHex): Promise<WireFrame> {
  seq += 1;
  const beacon = encodeBeaconFrame({
    packetType: kind === 'plain' ? 1 : 2, ttl: 4, sequence: seq & 0x1f, groupHashHex: hashHex, senderId: 5500 + (seq % 400),
    pressureDeltaHpa: 0, batteryPct: 50, isSos: kind === 'sos', isStillnessAlert: kind === 'stillness', lastGateId: 3,
    groupKeyBytes: base64ToBytes(key),
  });
  const body = { b: bytesToBase64(beacon), r: -61, [WIRE_BINDING_KEY]: wireBindingFor('beacon_relay') };
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), key, 4242);
  return { ...makeFrame(env.nonceHex, 4242, 'beacon_relay', env), rt: routingTagFor(key, utcDayIndex(Date.now())) };
}

describe('review finding: a relayed SOS / stillness beacon is emergency location on every hop', () => {
  it('Emergency relay OFF, Offline group relay ON: an SOS or stillness beacon is not passed on (radio, carry, internet); a plain one is', async () => {
    agree({ groupRelay: true, emergency: false });
    const sos = await beaconRelay('sos');
    const still = await beaconRelay('stillness');
    const plain = await beaconRelay('plain');
    for (const f of [sos, still, plain]) await ctl.processFrame(f, 'peerA', 'ble');
    await settle();
    expect(carriedOnRadio(sos.id)).toBe(false);
    expect(carriedOnRadio(still.id)).toBe(false);
    expect(ctl.dtnCache.copiesLeft(sos.id)).toBeUndefined();
    expect(offeredToInternet(sos.id)).toBe(false);
    expect(carriedOnRadio(plain.id)).toBe(true);
  });

  it('Emergency relay ON, the other three OFF: an SOS beacon is passed on over the radio and from the carry buffer; a plain one is not', async () => {
    agree({ groupRelay: false, community: false, gateway: false, emergency: true });
    const sos = await beaconRelay('sos');
    const plain = await beaconRelay('plain');
    native.broadcastPayload.mockImplementation(async (_c: string, d: string) => (Buffer.from(d, 'base64').toString('utf8').includes(sos.id) ? 0 : 1));
    native.sendPayloadTo.mockImplementationOnce(async () => 0);
    for (const f of [sos, plain]) await ctl.processFrame(f, 'peerA', 'ble');
    await settle();
    expect(carriedOnRadio(plain.id)).toBe(false);
    expect(ctl.dtnCache.copiesLeft(plain.id)).toBeUndefined();
    expect(ctl.dtnCache.copiesLeft(sos.id)).toBeGreaterThan(0);
    native.broadcastPayload.mockImplementation(async () => 1);
    native.broadcastPayload.mockClear();
    native.sendPayloadTo.mockClear();
    // Re-applying the controls (Offline group relay is off) keeps it; the flush hands it on under Emergency relay alone.
    applyVolunteerSettingsToEngine();
    expect(ctl.dtnCache.copiesLeft(sos.id)).toBeGreaterThan(0);
    await ctl.flushDtnRelay('peerBeaconC');
    expect(carriedOnRadio(sos.id)).toBe(true);
    // Emergency relay switched off drops it from the carry buffer.
    useAppStore.setState({ emergencyRelayEnabled: false });
    applyVolunteerSettingsToEngine();
    expect(ctl.dtnCache.copiesLeft(sos.id)).toBeUndefined();
  });

  it('a pending SOS-beacon relay survives Offline group relay being switched off; a plain one does not', async () => {
    agree({ groupRelay: true, emergency: true });
    const sos = await beaconRelay('sos');
    const plain = await beaconRelay('plain');
    const entry = (emergency: boolean) => ({ timer: setTimeout(() => {}, 0), sourceTtl: 2, copies: 0, cancelThreshold: 3, isForeign: false, isSos: false, ch: 'beacon_relay', emergency });
    ctl.pendingRelays.set(sos.id, entry(true));
    ctl.pendingRelays.set(plain.id, entry(false));
    useAppStore.setState({ groupRelayEnabled: false });
    applyVolunteerSettingsToEngine();
    expect(ctl.pendingRelays.has(sos.id)).toBe(true);
    expect(ctl.pendingRelays.has(plain.id)).toBe(false);
    ctl.pendingRelays.delete(sos.id);
  });

  it('downloaded from the internet: an SOS beacon is re-broadcast under Emergency relay alone, and not without it', async () => {
    agree({ groupRelay: true, gateway: true, emergency: false });
    const a = await beaconRelay('sos');
    await ctl.processFrame(a, undefined, 'internet');
    await settle();
    expect(carriedOnRadio(a.id)).toBe(false);
    agree({ groupRelay: false, community: false, gateway: false, emergency: true });
    const b = await beaconRelay('sos');
    await ctl.processFrame(b, undefined, 'internet');
    await settle();
    expect(carriedOnRadio(b.id)).toBe(true);
  });
});

describe('review finding: a foreign SOS label beyond the limiter keeps needing Offline community relay in the carry buffer', () => {
  async function keptStrangerSos(admitted: boolean): Promise<WireFrame> {
    const f = await memberFrame('sos', { key: STRANGER_KEY, from: 1300 + (seq % 300) });
    const spy = jest.spyOn(ctl.foreignSosLimiter, 'admit').mockImplementation(() => admitted);
    native.broadcastPayload.mockImplementation(async (_c: string, d: string) => (Buffer.from(d, 'base64').toString('utf8').includes(f.frame.id) ? 0 : 1));
    native.sendPayloadTo.mockImplementation(async () => 0);
    try {
      // A fresh neighbour each time: the per-neighbour foreign budget is not what this test is about.
      await ctl.processFrame(f.frame, `peerSos${seq}`, 'ble');
      await settle();
    } finally {
      spy.mockRestore();
      native.broadcastPayload.mockImplementation(async () => 1);
      native.sendPayloadTo.mockImplementation(async () => 1);
    }
    expect(ctl.dtnCache.copiesLeft(f.frame.id)).toBeGreaterThan(0);
    return f.frame;
  }

  it('the flush does not hand on a beyond-limiter SOS once Offline community relay is off; an admitted one still goes', async () => {
    agree({ community: true, emergency: true });
    const beyond = await keptStrangerSos(false);
    const admitted = await keptStrangerSos(true);
    native.broadcastPayload.mockClear();
    native.sendPayloadTo.mockClear();
    // Switched off in the store only (no purge yet): the flush itself must ask for community relay again.
    useAppStore.setState({ communityRelayEnabled: false });
    await ctl.flushDtnRelay('peerSosC');
    expect(carriedOnRadio(beyond.id)).toBe(false);
    expect(carriedOnRadio(admitted.id)).toBe(true);
  });

  it('switching Offline community relay off drops a beyond-limiter SOS and keeps an admitted one (Emergency relay on)', async () => {
    agree({ community: true, emergency: true });
    const beyond = await keptStrangerSos(false);
    const admitted = await keptStrangerSos(true);
    useAppStore.setState({ communityRelayEnabled: false });
    applyVolunteerSettingsToEngine();
    expect(ctl.dtnCache.copiesLeft(beyond.id)).toBeUndefined();
    expect(ctl.dtnCache.copiesLeft(admitted.id)).toBeGreaterThan(0);
    // The same through the engine's own community relay switch.
    agree({ community: true, emergency: true });
    const beyond2 = await keptStrangerSos(false);
    p2pMeshController.setCommunityRelay(false);
    expect(ctl.dtnCache.copiesLeft(beyond2.id)).toBeUndefined();
    expect(ctl.dtnCache.copiesLeft(admitted.id)).toBeGreaterThan(0);
  });

  it('a pending relay of a beyond-limiter SOS is dropped when Offline community relay goes off', async () => {
    agree({ community: true, emergency: true });
    const entry = (isSos: boolean) => ({ timer: setTimeout(() => {}, 0), sourceTtl: 3, copies: 0, cancelThreshold: 3, isForeign: true, isSos, ch: 'sos' });
    ctl.pendingRelays.set('pendBeyond', entry(false));
    ctl.pendingRelays.set('pendAdmitted', entry(true));
    useAppStore.setState({ communityRelayEnabled: false });
    applyVolunteerSettingsToEngine();
    expect(ctl.pendingRelays.has('pendBeyond')).toBe(false);
    expect(ctl.pendingRelays.has('pendAdmitted')).toBe(true);
    ctl.pendingRelays.delete('pendAdmitted');
  });
});

describe('frames of the user\'s other groups (not the open one) are own-group frames', () => {
  it('over the radio they need Offline group relay as well as the opaque-frame path\'s community relay', async () => {
    const otherGroup = group; // becomes "another of the user's groups" once a new group is opened
    const opened = await createAndStartGroup('RcB34Open', {});
    expect(useMeshStore.getState().group?.groupId).toBe(opened.groupId);
    ctl.internetBridge = new Proxy({ isUsable: () => true, holdsFrame: () => false, currentOwnTag: () => null, offer: (frame: WireFrame, source: string) => (offers.push({ frame, source }), true) } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => undefined) });
    agree({ groupRelay: false, community: true });
    const a = await memberFrame('chat', { key: otherGroup.groupKeyBase64, from: 4343 });
    await ctl.processFrame(a.frame, 'peerA', 'ble');
    await settle();
    expect(carriedOnRadio(a.frame.id)).toBe(false);
    agree({ groupRelay: true, community: true });
    const b = await memberFrame('chat', { key: otherGroup.groupKeyBase64, from: 4344 });
    await ctl.processFrame(b.frame, 'peerA', 'ble');
    await settle();
    expect(carriedOnRadio(b.frame.id)).toBe(true);
  });

  it('review finding: another of the user\'s groups\' SOS beacon needs Emergency relay, not only the ordinary controls', async () => {
    // `group` is no longer the open group (the test above opened another one).
    expect(useMeshStore.getState().group?.groupId).not.toBe(group.groupId);
    agree({ groupRelay: true, community: true, emergency: false });
    const sos = await beaconRelay('sos', group.groupKeyBase64, group.groupHashHex);
    const plain = await beaconRelay('plain', group.groupKeyBase64, group.groupHashHex);
    for (const f of [sos, plain]) await ctl.processFrame(f, 'peerA', 'ble');
    await settle();
    expect(carriedOnRadio(sos.id)).toBe(false);
    expect(offeredToInternet(sos.id)).toBe(false);
    expect(carriedOnRadio(plain.id)).toBe(true);
  });
});
