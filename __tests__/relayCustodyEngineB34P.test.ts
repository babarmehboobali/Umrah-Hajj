/**
 * B3.4 policy fixes (part 1), engine level, through the real P2PMeshBridge with the real vendored ledger and the real
 * relay controls (only the native radio and the internet bridge transport are fakes; harness as relayConsentEngineB34).
 *
 * DF-8: the misleading 'localCharging ||' clause in refreshMailboxMode is gone; charging never lifts the 40 % floor.
 * DF-2 (owner decision 2 'Stop All keeps, battery keeps'): custody of other members' frames held for forwarding
 *   (mailbox / DTN carry) follows consent and the relay switches only. A battery pause and Stop All stop forwarding and
 *   new admissions but keep what was accepted until its normal expiry; it is forwarded when allowed again. Withdrawn
 *   consent or the control switched off deletes it.
 * PS (owner decision OD-3): Power Saver pauses all volunteer forwarding like the battery floor; own messages and own
 *   SOS are unaffected; a held frame is kept and forwarded after Power Saver turns off.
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
import { CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, setVolunteerPowerSaver, volunteerLedger } from '../src/mesh/relayAccounting/volunteerLedger';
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


describe('DF-8: charging never reads as lifting the 40 % floor (group mailbox)', () => {
  it('refreshMailboxMode has no localCharging clause', () => {
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const s = fs.readFileSync(path.join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8');
    const fn = s.slice(s.indexOf('  refreshMailboxMode(): void {'), s.indexOf('  applyRelayControls(): void {'));
    expect(fn).not.toMatch(/localCharging\s*\|\|/);
  });

  it('charging below 40 % never lets the mailbox forward (DF-2 since: custody follows switch and consent only)', async () => {
    agree({});
    useAppStore.setState({ groupMailbox: true });
    ctl.localCharging = false;
    ctl.localBatteryPct = 90;
    setVolunteerEnvironment({ batteryPct: 90, charging: false });
    ctl.refreshMailboxMode();
    const { frame } = await memberFrame('chat');
    await ctl.processFrame(frame, 'peerA', 'ble');
    await settle();
    ctl.localCharging = true;
    ctl.localBatteryPct = 35;
    setVolunteerEnvironment({ batteryPct: 35, charging: true });
    ctl.refreshMailboxMode();
    // DF-8 at 53c6c4a: mailbox mode was off here; DF-2: the 12 h custody is kept through the pause.
    expect(ctl.dtnCache.mailboxMode).toBe(true);
    native.broadcastPayload.mockClear();
    native.sendPayloadTo.mockClear();
    await ctl.flushDtnRelay('peerC');
    expect(carriedOnRadio(frame.id)).toBe(false);
    ctl.localCharging = false;
    ctl.localBatteryPct = 80;
    setVolunteerEnvironment({ batteryPct: 80, charging: false });
    await ctl.flushDtnRelay('peerC');
    expect(carriedOnRadio(frame.id)).toBe(true);
    useAppStore.setState({ groupMailbox: false });
  });
});

describe('DF-2: held frames survive pauses and Stop All; withdrawn consent deletes them', () => {
  const realNow = Date.now;
  let shift = 0;
  beforeEach(() => {
    shift = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => realNow.call(Date) + shift);
  });
  afterEach(() => {
    (Date.now as jest.Mock).mockRestore?.();
    useAppStore.setState({ groupMailbox: false });
  });

  async function holdMailboxFrame(): Promise<WireFrame> {
    agree({});
    useAppStore.setState({ groupMailbox: true });
    ctl.localCharging = false;
    ctl.localBatteryPct = 90;
    setVolunteerEnvironment({ batteryPct: 90, charging: false });
    ctl.refreshMailboxMode();
    expect(ctl.dtnCache.mailboxMode).toBe(true);
    const { frame } = await memberFrame('chat');
    await ctl.processFrame(frame, 'peerA', 'ble');
    await settle();
    expect(ctl.dtnCache.copiesLeft(frame.id)).toBeGreaterThan(0);
    return frame;
  }
  const held = (f: WireFrame) => ctl.dtnCache.copiesLeft(f.id) !== undefined;

  it('a 2 h mailbox frame survives a 39 % pause and is forwarded at 80 %', async () => {
    const frame = await holdMailboxFrame();
    ctl.localBatteryPct = 39;
    setVolunteerEnvironment({ batteryPct: 39, charging: false });
    applyVolunteerSettingsToEngine();
    ctl.refreshMailboxMode(); // the 10 s timer
    shift = 2 * 3_600_000;
    native.broadcastPayload.mockClear();
    native.sendPayloadTo.mockClear();
    await ctl.flushDtnRelay('peerC');
    expect(carriedOnRadio(frame.id)).toBe(false);
    expect(held(frame)).toBe(true);
    // No new admissions during the pause.
    const late = await memberFrame('chat');
    await ctl.processFrame(late.frame, 'peerA', 'ble');
    await settle();
    expect(held(late.frame)).toBe(false);
    ctl.localBatteryPct = 80;
    setVolunteerEnvironment({ batteryPct: 80, charging: false });
    applyVolunteerSettingsToEngine();
    ctl.refreshMailboxMode();
    await ctl.flushDtnRelay('peerC');
    expect(carriedOnRadio(frame.id)).toBe(true);
  });

  it('a 2 h mailbox frame survives Stop All -> Resume and is forwarded after Resume', async () => {
    const frame = await holdMailboxFrame();
    ledger.stopAll();
    applyVolunteerSettingsToEngine();
    ctl.refreshMailboxMode();
    shift = 2 * 3_600_000;
    native.broadcastPayload.mockClear();
    native.sendPayloadTo.mockClear();
    await ctl.flushDtnRelay('peerD');
    expect(carriedOnRadio(frame.id)).toBe(false);
    expect(held(frame)).toBe(true);
    ledger.resume();
    applyVolunteerSettingsToEngine();
    ctl.refreshMailboxMode();
    await ctl.flushDtnRelay('peerD');
    expect(carriedOnRadio(frame.id)).toBe(true);
  });

  it('withdrawing consent deletes the held frame', async () => {
    const frame = await holdMailboxFrame();
    ledger.stopAll();
    applyVolunteerSettingsToEngine();
    expect(held(frame)).toBe(true);
    ledger.withdrawConsent();
    applyVolunteerSettingsToEngine();
    expect(held(frame)).toBe(false);
  });

  it('switching Offline group relay off deletes the held frame', async () => {
    const frame = await holdMailboxFrame();
    agree({ groupRelay: false });
    expect(held(frame)).toBe(false);
  });

  it("another group's frame held under community relay survives Stop All and is deleted only on withdrawal", async () => {
    agree({});
    const stranger = await memberFrame('chat', { key: STRANGER_KEY, from: 777 });
    await ctl.processFrame(stranger.frame, 'peerA', 'ble');
    await settle();
    expect(held(stranger.frame)).toBe(true);
    ledger.stopAll();
    applyVolunteerSettingsToEngine();
    expect(held(stranger.frame)).toBe(true);
    ledger.resume();
    applyVolunteerSettingsToEngine();
    expect(held(stranger.frame)).toBe(true);
    ledger.withdrawConsent();
    applyVolunteerSettingsToEngine();
    expect(held(stranger.frame)).toBe(false);
  });
});

describe('DF-2 review: Smart Courier frames held for strangers follow the same custody rule', () => {
  afterEach(() => {
    ledger.resume();
    useAppStore.setState({ friendCourierRelayEnabled: false } as never);
    applyVolunteerSettingsToEngine();
  });
  async function holdCourierFrame(): Promise<void> {
    agree({});
    useAppStore.setState({ friendCourierRelayEnabled: true } as never);
    applyVolunteerSettingsToEngine();
    const { frame } = await memberFrame('friend_carry' as MeshChannel, { key: STRANGER_KEY, from: 999 });
    expect(ctl.dtnCache.add({ ...frame, ttl: 3 }, true, Date.now(), { ingressPeer: 'p' })).toBe(true);
    expect(ctl.dtnCache.courierCount(Date.now())).toBe(1);
  }

  it('Stop All stops courier forwarding but keeps the held frame; Resume forwards it again', async () => {
    await holdCourierFrame();
    ledger.stopAll();
    applyVolunteerSettingsToEngine();
    expect(ctl.dtnCache.courierCount(Date.now())).toBe(1);
    expect(ctl.courierCanForward()).toBe(false);
    ledger.resume();
    applyVolunteerSettingsToEngine();
    expect(ctl.dtnCache.courierCount(Date.now())).toBe(1);
    expect(ctl.courierCanForward()).toBe(true);
  });

  it('the 10 s custody timer keeps it under Stop All too (same rule as applyCourierConsent)', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8') as string;
    expect(src).not.toMatch(/if \(!this\.courierConsent\(\)\) this\.dtnCache\.clearCourier\(\)/);
  });

  it('withdrawn consent deletes it', async () => {
    await holdCourierFrame();
    ledger.stopAll();
    applyVolunteerSettingsToEngine();
    ledger.withdrawConsent();
    applyVolunteerSettingsToEngine();
    expect(ctl.dtnCache.courierCount(Date.now())).toBe(0);
    ledger.giveConsent(CONNECTIVITY_CONSENT_VERSION);
  });

  it('the Smart Courier switch or Offline community relay switched off deletes it', async () => {
    await holdCourierFrame();
    useAppStore.setState({ friendCourierRelayEnabled: false } as never);
    ctl.applyCourierConsent();
    expect(ctl.dtnCache.courierCount(Date.now())).toBe(0);
    await holdCourierFrame();
    agree({ community: false });
    expect(ctl.dtnCache.courierCount(Date.now())).toBe(0);
  });
});

describe('PS: Power Saver pauses all volunteer forwarding; personal communication continues', () => {
  afterEach(() => setVolunteerPowerSaver(false));

  it('a member\'s message and a member\'s SOS are not relayed; held frames are kept and forwarded after Power Saver turns off', async () => {
    agree({});
    setVolunteerEnvironment({ batteryPct: 90, charging: true });
    const { frame } = await memberFrame('chat');
    native.broadcastPayload.mockImplementation(async (_c: string, d: string) => (Buffer.from(d, 'base64').toString('utf8').includes(frame.id) ? 0 : 1));
    await ctl.processFrame(frame, 'peerA', 'ble');
    await settle();
    native.broadcastPayload.mockImplementation(async () => 1);
    expect(ctl.dtnCache.copiesLeft(frame.id)).toBeGreaterThan(0);
    setVolunteerPowerSaver(true);
    applyVolunteerSettingsToEngine();
    native.broadcastPayload.mockClear();
    native.sendPayloadTo.mockClear();
    const sos = await memberFrame('sos');
    await ctl.processFrame(sos.frame, 'peerA', 'ble');
    await settle();
    await ctl.flushDtnRelay('peerP1');
    expect(carriedOnRadio(frame.id)).toBe(false);
    expect(carriedOnRadio(sos.frame.id)).toBe(false);
    expect(offeredToInternet(sos.frame.id)).toBe(false);
    expect(ctl.dtnCache.copiesLeft(frame.id)).toBeGreaterThan(0);
    // personal: this phone's own message and own SOS go out while Power Saver is on
    await p2pMeshController.sendTextMessage('mine under power saver');
    await settle();
    expect(ownRadioFrames('chat').length).toBeGreaterThan(0);
    setVolunteerPowerSaver(false);
    applyVolunteerSettingsToEngine();
    await ctl.flushDtnRelay('peerP1');
    expect(carriedOnRadio(frame.id)).toBe(true);
  });

  it('own SOS is sent while Power Saver is on', async () => {
    agree({});
    setVolunteerPowerSaver(true);
    native.broadcastPayload.mockClear();
    ctl.quickLocation = async () => null;
    await ctl.setSos(true);
    await settle();
    const sent = ownRadioFrames('sos').length;
    await ctl.setSos(false);
    await settle();
    expect(sent).toBeGreaterThan(0);
    expect(ownRadioFrames('sos_cancel').length).toBeGreaterThan(0);
  });
});

describe('RC: the powered relay station never overrides the 40 % floor, Power Saver, consent, Stop All or the allowances', () => {
  afterEach(() => {
    setVolunteerPowerSaver(false);
    useAppStore.setState({ stationMode: false, friendCourierRelayEnabled: false });
  });
  const station = () => {
    useAppStore.setState({ stationMode: true, friendCourierRelayEnabled: true });
    ctl.localCharging = true;
  };

  it('runs while charging with consent above 40 %; not at 35 % charging, under Power Saver, Stop All or withdrawn consent', () => {
    agree({});
    station();
    ctl.localBatteryPct = 90;
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: true });
    applyVolunteerSettingsToEngine();
    expect(ctl.stationRunning()).toBe(true);

    setVolunteerEnvironment({ batteryPct: 35, charging: true });
    expect(ctl.stationRunning()).toBe(false);
    setVolunteerEnvironment({ batteryPct: 90, charging: true });

    setVolunteerPowerSaver(true);
    expect(ctl.stationRunning()).toBe(false);
    setVolunteerPowerSaver(false);

    ledger.stopAll();
    applyVolunteerSettingsToEngine();
    expect(ctl.stationRunning()).toBe(false);
    ledger.resume();
    applyVolunteerSettingsToEngine();
    expect(ctl.stationRunning()).toBe(true);

    ledger.withdrawConsent();
    applyVolunteerSettingsToEngine();
    expect(ctl.stationRunning()).toBe(false);
    ledger.giveConsent(CONNECTIVITY_CONSENT_VERSION);
    applyVolunteerSettingsToEngine();
  });

  it('a used-up data allowance does not let it carry anything over the internet (radio only; the ledger still refuses uploads)', () => {
    agree({});
    station();
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: true });
    ledger.setLimits({ meteredDailyBytes: 0 });
    applyVolunteerSettingsToEngine();
    // The station is a radio duty-cycle setting: it may run, but no internet carriage is allowed past the allowance.
    expect(allowVolunteerDataForTest(1_000)).toBe(false);
    ledger.resetLimits();
  });
});

function allowVolunteerDataForTest(bytes: number): boolean {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const v = require('../src/mesh/relayAccounting/volunteerLedger') as typeof import('../src/mesh/relayAccounting/volunteerLedger');
  return v.allowVolunteerData(bytes, 'up', false).allow;
}
