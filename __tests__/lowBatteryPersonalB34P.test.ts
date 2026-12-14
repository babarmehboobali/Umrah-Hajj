/**
 * B3.4 policy fixes, LB (owner decision OWNER_DECISIONS_LOW_BATTERY_BRIDGE_2026-12-03, Option 1): personal
 * communication below 15 % battery when not charging.
 *
 * Today's 15 % rule (found only on the internet path, InternetBridge 'critical' tier; the radio path never restricted
 * this phone's own traffic below 15 %): the socket closes, own SOS uploads, everything else waits; own-tag polling also
 * stopped, so SOS, SOS cancels and acknowledgements addressed to this phone could not arrive over the internet.
 *
 * Now, below 15 % and not charging:
 * - this phone still sends its own SOS (and SOS cancel) and still polls its own tags, so SOS, cancels and the emergency
 *   acknowledgements addressed to it arrive over the internet as over the radio;
 * - other ordinary personal uploads pause: one already queued stays queued until its normal expiry and is sent after
 *   recovery (a new one is held by the engine's outbox, which retries it); nothing is dropped;
 * - the user can explicitly resume their own communication (a one-tap choice, remembered until the battery recovers or
 *   the user turns it off); it never enables any volunteer forwarding (the 40 % floor still holds).
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type WireFrame } from '@/mesh/MeshProtocol';
import { bridgeVolunteerGate, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment } from '@/mesh/relayAccounting/volunteerLedger';
import { lowBatteryResumeAfterReading, personalLowBattery, PERSONAL_LOW_BATTERY_PCT } from '@/mesh/RelayPolicy';
import { b34pStrings } from '@/i18n/b34pStrings';

const NOW = 1_780_000_000_000;
const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const RT = routingTagFor(KEY, utcDayIndex(NOW));
let t = NOW;
let n = 0;
function frame(o: number, ch: WireFrame['ch']): WireFrame {
  n += 1;
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: t, payloadB64: 'A'.repeat(64), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(`lb${String(n).padStart(14, '0')}`, o, ch, env), rt: RT };
}

let posts: string[] = [];
let gets: string[] = [];
let downlink: WireFrame[] = [];
const injected: WireFrame[] = [];
function bridge(): InternetBridge {
  const fetchFn = (async (u: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const frames = JSON.parse(String(init.body)).frames as Array<{ f: string }>;
      for (const f of frames) posts.push(JSON.parse(f.f).id);
      return { ok: true, status: 200, json: async () => ({ ok: true, accepted: frames.length, duplicates: 0, rejected: 0 }) } as Response;
    }
    gets.push(u);
    const out = downlink.map((f, i) => ({ seq: i + 1, f: encodeFrame(f) }));
    downlink = [];
    return { ok: true, status: 200, json: async () => ({ ok: true, frames: out, cursor: out.length, more: false }) } as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: async (f: WireFrame) => void injected.push(f), now: () => t, volunteer: bridgeVolunteerGate(() => true) });
  b.setNetwork(true, 'cellular');
  b.setOwnGroup(KEY);
  return b;
}

beforeEach(async () => {
  resetVolunteerLedgerForTests();
  posts = [];
  gets = [];
  downlink = [];
  injected.length = 0;
  t = NOW;
  const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined }, { clock: { now: () => t }, dayKeyOf: () => '2026-12-03' });
  l.giveConsent();
});

describe('LB: personal communication below 15 % battery (not charging)', () => {
  it('the rule: below 15 % and not charging, unless the user resumed', () => {
    expect(PERSONAL_LOW_BATTERY_PCT).toBe(15);
    expect(personalLowBattery(14, false, false)).toBe(true);
    expect(personalLowBattery(14, true, false)).toBe(false);
    expect(personalLowBattery(15, false, false)).toBe(false);
    expect(personalLowBattery(10, false, true)).toBe(false);
  });

  it('own SOS goes out below 15 %', async () => {
    const b = bridge();
    b.setBattery(10, false);
    const sos = frame(1, 'sos');
    expect(b.offer(sos, 'own')).toBe(true);
    await b.flush();
    expect(posts).toEqual([sos.id]);
  });

  it('SOS, SOS cancel and acks addressed to this phone still arrive over the internet below 15 %', async () => {
    const b = bridge();
    b.setBattery(10, false);
    expect(b.getStats().status).toBe('paused_battery');
    const inbound = [frame(9, 'sos'), frame(9, 'sos_cancel'), frame(9, 'ack')];
    downlink = [...inbound];
    await b.tick();
    await new Promise((r) => setTimeout(r, 0));
    expect(gets.length).toBeGreaterThan(0);
    expect(injected.map((f) => f.id)).toEqual(inbound.map((f) => f.id));
  });

  it('an ordinary own message already queued is held below 15 % (kept) and sent after recovery', async () => {
    const b = bridge();
    b.setBattery(50, false);
    t += 5 * 60_000; // past any start-up back-off
    const chat = frame(1, 'chat');
    // queued while the battery was fine but not yet uploaded (back-off), then the battery drops
    (b as unknown as { httpNextAllowedMs: number }).httpNextAllowedMs = t + 1_000;
    expect(b.offer(chat, 'own')).toBe(true);
    b.setBattery(10, false);
    t += 2_000;
    await b.flush();
    expect(posts).toEqual([]);
    expect(b.holdsFrame(chat.id)).toBe(true);
    t += 60_000;
    b.setBattery(20, false);
    await b.flush();
    expect(posts).toEqual([chat.id]);
  });

  it('an ordinary own message offered below 15 % is not uploaded (the engine outbox keeps and retries it); after an explicit resume it is', async () => {
    const b = bridge();
    b.setBattery(10, false);
    const chat = frame(1, 'chat');
    expect(b.offer(chat, 'own')).toBe(false);
    b.setPersonalLowBatteryResume(true);
    expect(b.getStats().status).not.toBe('paused_battery');
    const retry = frame(1, 'chat');
    expect(b.offer(retry, 'own')).toBe(true);
    await b.flush();
    expect(posts).toEqual([retry.id]);
  });

  it('the explicit resume never enables volunteer forwarding (a member frame, a member SOS)', () => {
    const b = bridge();
    b.setBattery(10, false);
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 10, charging: false });
    b.setPersonalLowBatteryResume(true);
    expect(b.offer(frame(7, 'chat'), 'own', { relayed: true })).toBe(false);
    expect(b.offer(frame(7, 'sos'), 'own', { relayed: true })).toBe(false);
  });

  it('the resume is remembered until the battery recovers (15 % or charging) or the user turns it off', () => {
    expect(lowBatteryResumeAfterReading(true, 12, false)).toBe(true);
    expect(lowBatteryResumeAfterReading(true, 15, false)).toBe(false);
    expect(lowBatteryResumeAfterReading(true, 9, true)).toBe(false);
    expect(lowBatteryResumeAfterReading(false, 9, false)).toBe(false);
  });

  it('the restriction and the one-tap resume are explained in en, ar and ur', () => {
    for (const lang of ['en', 'ar', 'ur'] as const) {
      const s = b34pStrings(lang);
      for (const k of ['lowBatteryTitle', 'lowBatteryBody', 'lowBatteryResume', 'lowBatteryResumed', 'lowBatteryStopResume'] as const) expect(s[k].length).toBeGreaterThan(3);
    }
    expect(b34pStrings('en').lowBatteryBody).toMatch(/SOS/);
    expect(b34pStrings('ar').lowBatteryBody).not.toBe(b34pStrings('en').lowBatteryBody);
    expect(b34pStrings('ur').lowBatteryBody).not.toBe(b34pStrings('en').lowBatteryBody);
  });
});

describe('LB: the card and the engine wiring', () => {
  it('the card shows the restriction while the bridge is paused for battery, and the resumed state while resumed', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { lowBatteryCardState } = require('@/components/mesh/LowBatteryPersonalCard') as typeof import('@/components/mesh/LowBatteryPersonalCard');
    expect(lowBatteryCardState('paused_battery', false)).toBe('restricted');
    expect(lowBatteryCardState('online', false)).toBeNull();
    expect(lowBatteryCardState('not_configured', false)).toBeNull();
    expect(lowBatteryCardState('online', true)).toBe('resumed');
  });

  it('the engine passes the resume to the bridge and clears it when the battery recovers', () => {
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(src).toMatch(/bridge\.setPersonalLowBatteryResume\(useAppStore\.getState\(\)\.personalLowBatteryResume === true\)/);
    expect(src).toMatch(/this\.internetBridge\?\.setPersonalLowBatteryResume\(next\.personalLowBatteryResume === true\)/);
    expect(src).toMatch(/if \(resumed && !lowBatteryResumeAfterReading\(true, pct, charging\)\) useAppStore\.getState\(\)\.setPersonalLowBatteryResume\(false\)/);
    const screen = fs.readFileSync(path.join(__dirname, '..', 'app/(modals)/connection-status.tsx'), 'utf8');
    expect(screen).toMatch(/<LowBatteryPersonalCard \/>/);
  });
});
