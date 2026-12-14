/**
 * B3.3 (device: while a group recipient was unreachable, every sender retry, a new frame id every 15-20 s, was uploaded
 * and counted again by the gateway, about 140 KB/h per stuck message). The gateway now uploads one logical message
 * (channel + sender + message id, which a retry keeps) once per window; measured here against the real bridge and ledger.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import * as fs from 'fs';
import * as path from 'path';
import { RelayUplinkDedupe, UPLINK_DEDUPE_MS, SOS_UPLINK_DEDUPE_MS } from '@/mesh/relayUplinkDedupe';
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type WireFrame } from '@/mesh/MeshProtocol';
import { bridgeVolunteerGate, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, volunteerState } from '@/mesh/relayAccounting/volunteerLedger';

const NOW = 1_780_000_000_000;
const KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const RT = routingTagFor(KEY_A, utcDayIndex(NOW));
let t = NOW;
let n = 0;
function retryFrame(o: number): WireFrame {
  n += 1; // every retry is sealed again: a new frame id
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: t, payloadB64: 'A'.repeat(64), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(`r${String(n).padStart(15, '0')}`, o, 'chat', env), rt: RT };
}

describe('logical-message dedupe at the gateway', () => {
  it('the first copy goes; retries of the same message within the window do not; after the window one more goes', () => {
    const d = new RelayUplinkDedupe();
    expect(d.seen('chat', 7, 'm1', NOW)).toBe(false);
    d.mark('chat', 7, 'm1', NOW);
    expect(d.seen('chat', 7, 'm1', NOW + 15_000)).toBe(true);
    expect(d.seen('chat', 8, 'm1', NOW + 15_000)).toBe(false); // another sender
    expect(d.seen('chat_ctrl', 7, 'm1', NOW + 15_000)).toBe(false); // another channel
    expect(d.seen('chat', 7, 'm1', NOW + UPLINK_DEDUPE_MS + 1)).toBe(false);
  });

  it('SOS repeats (fresh location and battery) go at most once a minute; the cancel is never held back by the SOS', () => {
    const d = new RelayUplinkDedupe();
    d.mark('sos', 7, 's1', NOW);
    expect(d.seen('sos', 7, 's1', NOW + 10_000)).toBe(true);
    expect(d.seen('sos', 7, 's1', NOW + SOS_UPLINK_DEDUPE_MS + 1)).toBe(false);
    expect(d.seen('sos_cancel', 7, 's1', NOW + 10_000)).toBe(false);
  });

  it('no logical id (receipts, acks): never deduped here; the cache is bounded', () => {
    const d = new RelayUplinkDedupe(3);
    expect(d.seen('ack', 7, undefined, NOW)).toBe(false);
    d.mark('ack', 7, undefined, NOW);
    expect(d.seen('ack', 7, undefined, NOW)).toBe(false);
    for (let i = 0; i < 10; i++) d.mark('chat', 7, `m${i}`, NOW);
    expect(d.size()).toBeLessThanOrEqual(3);
  });
});

describe('measured: one stuck message for 1 hour of retries every 15 s', () => {
  beforeEach(async () => {
    resetVolunteerLedgerForTests();
    t = NOW;
    const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined }, { clock: { now: () => t }, dayKeyOf: () => '2026-12-03' });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
  });

  async function run(dedupe: RelayUplinkDedupe | null): Promise<{ uploads: number; bytes: number }> {
    let uploads = 0;
    const fetchFn = (async (_u: string, init?: RequestInit) => {
      const k = init?.method === 'POST' ? JSON.parse(String(init.body)).frames.length : 0;
      uploads += k;
      return { ok: true, status: 200, json: async () => ({ ok: true, accepted: k, duplicates: 0, rejected: 0, frames: [], cursor: 0, more: false }) } as Response;
    }) as unknown as typeof fetch;
    const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => undefined, now: () => t, volunteer: bridgeVolunteerGate(() => true) });
    b.setNetwork(true, 'cellular');
    b.setOwnGroup(KEY_A);
    b.setBattery(90, false);
    for (let i = 0; i < 240; i++) {
      const f = retryFrame(7);
      if (!dedupe || !dedupe.seen('chat', 7, 'stuck-1', t)) {
        if (b.offer(f, 'own', { relayed: true })) dedupe?.mark('chat', 7, 'stuck-1', t);
      }
      await b.flush();
      t += 15_000;
    }
    return { uploads, bytes: volunteerState()!.meteredUsedBytes };
  }

  it('without the dedupe: 240 uploads; with it: 2 (one per 30 min window), and the ledger counts only those', async () => {
    const before = await run(null);
    resetVolunteerLedgerForTests();
    t = NOW;
    const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined }, { clock: { now: () => t }, dayKeyOf: () => '2026-12-03' });
    l.giveConsent();
    setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
    const after = await run(new RelayUplinkDedupe());
    expect(before.uploads).toBe(240);
    expect(after.uploads).toBe(2);
    const one = new TextEncoder().encode(encodeFrame(retryFrame(7))).length;
    expect(after.bytes).toBe(2 * one);
    expect(before.bytes).toBe(240 * one);
  });
});

describe('engine wiring', () => {
  it('processOwnFrame passes the logical id; offerRelayedToInternet checks and marks the dedupe', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8');
    const fn = src.slice(src.indexOf('private offerRelayedToInternet('), src.indexOf('private cancelDeferredUpload('));
    expect(fn).toContain('this.uplinkDedupe.seen(');
    expect(fn).toContain('this.uplinkDedupe.mark(');
    // B3.4 review: the call also passes whether the frame is a member's emergency beacon (Emergency relay).
    expect(src).toMatch(/this\.offerRelayedToInternet\(frame, 'own', peerId, isSos, now, typeof body\.id === 'string' \? body\.id : undefined, emergency\)/);
  });
});
