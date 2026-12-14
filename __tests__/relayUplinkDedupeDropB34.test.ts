/**
 * B3.4 task A (B3.3 review finding, P2PMeshBridge.ts:1535): the gateway's logical-message dedupe was marked when the
 * bridge QUEUED a member's frame and was never cleared when the queued item was dropped without upload (a battery dip
 * below 40 %, Stop All, allowance, queue overflow). Every sender retry was then refused for 30 min although uploading
 * was allowed again. A mark now names the queued frame and lapses as soon as the bridge no longer holds that frame
 * (neither queued nor uploaded), so the next retry is uploaded.
 *
 * B3.4 policy fixes DF-1 (owner decision 2 'Stop All keeps, battery keeps'): a battery, allowance or Stop All pause no
 * longer drops the queued frame; it stays queued (and held, so retries are not queued twice) and is uploaded when
 * allowed again. Only withdrawn consent, the control switched off or the normal expiry drops it.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import * as fs from 'fs';
import * as path from 'path';
import { RelayUplinkDedupe } from '@/mesh/relayUplinkDedupe';
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { makeFrame, type WireFrame } from '@/mesh/MeshProtocol';
import { bridgeVolunteerGate, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, volunteerLedger } from '@/mesh/relayAccounting/volunteerLedger';

const NOW = 1_780_000_000_000;
const KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const RT = routingTagFor(KEY_A, utcDayIndex(NOW));
let t = NOW;
let n = 0;
function retryFrame(o: number): WireFrame {
  n += 1;
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: t, payloadB64: 'A'.repeat(64), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(`d${String(n).padStart(15, '0')}`, o, 'chat', env), rt: RT };
}

beforeEach(async () => {
  resetVolunteerLedgerForTests();
  t = NOW;
  const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined }, { clock: { now: () => t }, dayKeyOf: () => '2026-12-03' });
  l.giveConsent();
  setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
});

describe('the dedupe mark follows the queued frame', () => {
  it('a mark whose frame the bridge no longer holds lapses; one that is queued or uploaded holds', () => {
    const d = new RelayUplinkDedupe();
    d.mark('chat', 7, 'm1', NOW, 'frameA');
    expect(d.seen('chat', 7, 'm1', NOW + 15_000, (id) => id === 'frameA')).toBe(true);
    expect(d.seen('chat', 7, 'm1', NOW + 30_000, () => false)).toBe(false);
    // lapsed for good: the next copy may be offered (and marked again)
    expect(d.seen('chat', 7, 'm1', NOW + 31_000, () => true)).toBe(false);
  });

  it('B3.4 DF-1: a battery dip KEEPS the queued frame (retries held back meanwhile); after charging it is uploaded', async () => {
    const posts: string[] = [];
    const fetchFn = (async (_u: string, init?: RequestInit) => {
      const frames = init?.method === 'POST' ? (JSON.parse(String(init.body)).frames as Array<{ f: string }>) : [];
      for (const f of frames) posts.push(JSON.parse(f.f).id);
      return { ok: true, status: 200, json: async () => ({ ok: true, accepted: frames.length, duplicates: 0, rejected: 0, frames: [], cursor: 0, more: false }) } as Response;
    }) as unknown as typeof fetch;
    const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => undefined, now: () => t, volunteer: bridgeVolunteerGate(() => true) });
    b.setNetwork(true, 'cellular');
    b.setOwnGroup(KEY_A);
    b.setBattery(90, false);
    const d = new RelayUplinkDedupe();
    // What offerRelayedToInternet does for one sender retry.
    const offer = (f: WireFrame) => {
      if (d.seen('chat', 7, 'stuck', t, (id) => b.holdsFrame(id))) return false;
      const ok = b.offer(f, 'own', { relayed: true });
      if (ok) d.mark('chat', 7, 'stuck', t, f.id);
      return ok;
    };
    const first = retryFrame(7);
    expect(offer(first)).toBe(true);
    setVolunteerEnvironment({ batteryPct: 39 });
    await b.flush(); // the pause keeps the queued copy; nothing uploaded
    expect(posts).toHaveLength(0);
    expect(b.holdsFrame(first.id)).toBe(true);
    t += 60_000;
    // while the first copy is held, the sender's retry is not queued a second time (the mark stays consistent)
    expect(offer(retryFrame(7))).toBe(false);
    setVolunteerEnvironment({ batteryPct: 45 });
    await b.flush();
    expect(posts).toEqual([first.id]);
    // once uploaded, further retries in the window are still held back
    t += 15_000;
    expect(offer(retryFrame(7))).toBe(false);
  });

  it('B3.4 DF-1: withdrawn consent drops the queued frame and releases the mark', async () => {
    const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn: (async () => ({ ok: false, status: 503 })) as unknown as typeof fetch, inject: () => undefined, now: () => t, volunteer: bridgeVolunteerGate(() => true) });
    b.setNetwork(true, 'cellular');
    b.setOwnGroup(KEY_A);
    b.setBattery(90, false);
    const f = retryFrame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    volunteerLedger()!.withdrawConsent();
    await b.flush();
    expect(b.holdsFrame(f.id)).toBe(false);
  });

  it('consent withdrawal (purgeVolunteer) also releases the mark', () => {
    const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn: (async () => ({})) as unknown as typeof fetch, inject: () => undefined, now: () => t, volunteer: bridgeVolunteerGate(() => true) });
    b.setNetwork(false, 'none');
    b.setOwnGroup(KEY_A);
    const f = retryFrame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    expect(b.holdsFrame(f.id)).toBe(true);
    b.purgeVolunteer();
    expect(b.holdsFrame(f.id)).toBe(false);
  });

  it('engine wiring: the mark names the frame and seen() asks the bridge whether it still holds it', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8');
    const fn = src.slice(src.indexOf('private offerRelayedToInternet('), src.indexOf('private cancelDeferredUpload('));
    expect(fn).toMatch(/this\.uplinkDedupe\.mark\(frame\.ch, origin, logicalId, at, frame\.id\)/);
    expect(fn).toMatch(/holdsFrame/);
  });
});
