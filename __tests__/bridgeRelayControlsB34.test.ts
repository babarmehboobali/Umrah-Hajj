/**
 * B3.4 owner decision 2026-12-03 (relay consent policy, CORRECTED), internet bridge level: the real InternetBridge with
 * the app's real bridge gate (relayControls.relayBridgeGate over the vendored ledger and the app store).
 * - Uploading or downloading other people's frames (own-group members included) is Internet gateway; another group's
 *   frames also need Offline community relay; anyone else's SOS is Emergency relay (which works with the other three
 *   off and may use the 5 MB emergency reserve after the 100 MB).
 * - An own-group frame downloaded by this phone's own poll is re-broadcast over the radio only with Internet gateway and
 *   Offline group relay (a member's SOS: Emergency relay); otherwise it is delivered here with no hops left.
 * - A queued upload for someone else is dropped when its control is switched off before it leaves.
 * - Stop All and the battery minimum (also while charging) stop every one of these; own frames are never asked.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type MeshChannel, type WireFrame } from '@/mesh/MeshProtocol';
import { useAppStore } from '@/store/useAppStore';
import { CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment } from '@/mesh/relayAccounting/volunteerLedger';
import type { RelayAccounting } from '@/mesh/relayAccounting/relayAccounting';
import { relayBridgeGate } from '@/mesh/relayControls';

const NOW = 1_780_000_000_000;
const KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const KEY_B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=';
const OWN_RT = routingTagFor(KEY_A, utcDayIndex(NOW));
const FOREIGN_RT = routingTagFor(KEY_B, utcDayIndex(NOW));
const app0 = useAppStore.getState();

let seq = 0;
function frame(o: number, ch: MeshChannel = 'chat', rt = OWN_RT): WireFrame {
  seq += 1;
  const id = `r${String(seq).padStart(15, '0')}`;
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: NOW, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(id, o, ch, env), rt };
}

let ledger: RelayAccounting;
function mk(pollFrames: string[] = []) {
  const uploads: string[] = [];
  const injected: WireFrame[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const fs = JSON.parse(String(init.body)).frames as Array<{ id?: string; f?: string }>;
      for (const f of fs) uploads.push(JSON.stringify(f));
      return { ok: true, status: 200, json: async () => ({ ok: true, accepted: fs.length, duplicates: 0, rejected: 0 }) } as Response;
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, frames: pollFrames.map((f, i) => ({ seq: i + 1, f })), cursor: pollFrames.length, more: false }) } as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: (f) => void injected.push(f), now: () => NOW, volunteer: relayBridgeGate() });
  b.setNetwork(true, 'wifi');
  b.setOwnGroup(KEY_A);
  b.setBattery(90, false);
  const uploaded = (f: WireFrame) => uploads.some((u) => u.includes(f.id));
  return { b, uploaded, injected };
}

function agree(c: { groupRelay?: boolean; community?: boolean; gateway?: boolean; emergency?: boolean }) {
  const all = { groupRelay: true, community: true, gateway: true, emergency: true, ...c };
  useAppStore.setState({
    connectivityPrompt: 'agreed', connectivityConsentAt: 1, relayConsentAt: 1, connectivityConsentVersion: CONNECTIVITY_CONSENT_VERSION,
    groupRelayEnabled: all.groupRelay, communityRelayEnabled: all.community, helpMyGroupsEnabled: all.gateway, emergencyRelayEnabled: all.emergency,
  });
  ledger.giveConsent(CONNECTIVITY_CONSENT_VERSION);
}

beforeEach(async () => {
  useAppStore.setState(app0, true);
  resetVolunteerLedgerForTests();
  ledger = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined }, { clock: { now: () => NOW } });
  setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
});

describe('uploads for other people', () => {
  it('before Agree: nothing of anyone else is accepted; this phone\'s own frames are', () => {
    const { b } = mk();
    b.setSettings({ communityRelayEnabled: true });
    expect(b.offer(frame(7), 'own', { relayed: true })).toBe(false);
    expect(b.offer(frame(7, 'sos'), 'own', { relayed: true })).toBe(false);
    expect(b.offer(frame(8, 'chat', FOREIGN_RT), 'foreign')).toBe(false);
    expect(b.offer(frame(8, 'sos', FOREIGN_RT), 'foreign')).toBe(false);
    expect(b.offer(frame(1), 'own')).toBe(true);
  });

  it('Emergency relay only: a member\'s SOS and another group\'s SOS are uploaded; nothing else', async () => {
    agree({ groupRelay: false, community: false, gateway: false, emergency: true });
    const { b, uploaded } = mk();
    const memberSos = frame(7, 'sos');
    const strangerSos = frame(8, 'sos', FOREIGN_RT);
    expect(b.offer(frame(7), 'own', { relayed: true })).toBe(false);
    expect(b.offer(frame(8, 'chat', FOREIGN_RT), 'foreign')).toBe(false);
    expect(b.offer(memberSos, 'own', { relayed: true })).toBe(true);
    expect(b.offer(strangerSos, 'foreign')).toBe(true);
    await b.flush();
    expect([uploaded(memberSos), uploaded(strangerSos)]).toEqual([true, true]);
  });

  it('Internet gateway without Emergency relay: members\' messages go, nobody\'s SOS does', () => {
    agree({ emergency: false });
    const { b } = mk();
    b.setSettings({ communityRelayEnabled: true });
    expect(b.offer(frame(7), 'own', { relayed: true })).toBe(true);
    expect(b.offer(frame(8, 'chat', FOREIGN_RT), 'foreign')).toBe(true);
    expect(b.offer(frame(7, 'sos'), 'own', { relayed: true })).toBe(false);
    expect(b.offer(frame(8, 'sos', FOREIGN_RT), 'foreign')).toBe(false);
  });

  it('Offline community relay without Internet gateway: other groups\' messages are not uploaded', () => {
    agree({ gateway: false });
    const { b } = mk();
    b.setSettings({ communityRelayEnabled: true });
    expect(b.offer(frame(8, 'chat', FOREIGN_RT), 'foreign')).toBe(false);
    expect(b.offer(frame(7), 'own', { relayed: true })).toBe(false);
  });

  it('a queued upload for a member is dropped when Internet gateway is switched off before it leaves', async () => {
    agree({});
    const { b, uploaded } = mk();
    const f = frame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    useAppStore.setState({ helpMyGroupsEnabled: false });
    await b.flush();
    expect(uploaded(f)).toBe(false);
  });

  it.each([
    ['Stop All', () => ledger.stopAll()],
    ['35 % battery while charging', () => setVolunteerEnvironment({ batteryPct: 35, charging: true })],
    ['35 % battery not charging', () => setVolunteerEnvironment({ batteryPct: 35, charging: false })],
  ])('%s: nothing for anyone else, own frames still go', (_n, pause) => {
    agree({});
    const { b } = mk();
    b.setSettings({ communityRelayEnabled: true });
    pause();
    expect(b.offer(frame(7), 'own', { relayed: true })).toBe(false);
    expect(b.offer(frame(7, 'sos'), 'own', { relayed: true })).toBe(false);
    expect(b.offer(frame(8, 'chat', FOREIGN_RT), 'foreign')).toBe(false);
    expect(b.offer(frame(8, 'sos', FOREIGN_RT), 'foreign')).toBe(false);
    expect(b.offer(frame(1), 'own')).toBe(true);
  });
});

describe('downlink re-broadcast of own-group frames fetched by this phone\'s own poll', () => {
  async function pollOwn(c: Parameters<typeof agree>[0] | null) {
    if (c) agree(c);
    const chat = frame(7);
    const sos = frame(9, 'sos');
    const { b, injected } = mk([encodeFrame(chat), encodeFrame(sos)]);
    await b.poll(OWN_RT, true);
    const ttl = (f: WireFrame) => injected.find((x) => x.id === f.id)?.ttl;
    return { chat: ttl(chat), sos: ttl(sos) };
  }

  it('before Agree: both delivered here with no hops left', async () => {
    const r = await pollOwn(null);
    expect(r).toEqual({ chat: 0, sos: 0 });
  });

  it('Internet gateway without Offline group relay: a member\'s message is delivered here only', async () => {
    const r = await pollOwn({ groupRelay: false, emergency: false });
    expect(r.chat).toBe(0);
    expect(r.sos).toBe(0);
  });

  it('Internet gateway and Offline group relay: a member\'s message keeps its hops', async () => {
    const r = await pollOwn({ emergency: false });
    expect(r.chat).toBeGreaterThan(0);
    expect(r.sos).toBe(0);
  });

  it('Emergency relay only: a member\'s SOS keeps its hops, a message does not', async () => {
    const r = await pollOwn({ groupRelay: false, community: false, gateway: false, emergency: true });
    expect(r.chat).toBe(0);
    expect(r.sos).toBeGreaterThan(0);
  });
});
