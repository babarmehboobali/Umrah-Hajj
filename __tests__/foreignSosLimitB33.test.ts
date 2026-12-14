/**
 * B3.3 item 11: other groups' frames labelled SOS get SOS priority and the emergency reserve only within a per-origin
 * rate, a global rate and a size limit. A relay cannot authenticate a foreign SOS (the payload is opaque, the outer
 * channel and origin are plaintext); over the limits the frame is ordinary volunteer traffic.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import * as fs from 'fs';
import * as path from 'path';
import { InternetBridge, routingTagFor, utcDayIndex, type VolunteerGate } from '@/mesh/InternetBridge';
import { makeFrame, type MeshChannel, type WireFrame } from '@/mesh/MeshProtocol';
import {
  FOREIGN_SOS_GLOBAL_BURST,
  FOREIGN_SOS_MAX_BYTES,
  FOREIGN_SOS_ORIGIN_BURST,
  FOREIGN_SOS_ORIGIN_REFILL_MS,
  ForeignSosLimiter,
} from '@/mesh/foreignSosLimiter';

const NOW = 1_780_000_000_000;
const KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const KEY_B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=';
const FOREIGN_RT = routingTagFor(KEY_B, utcDayIndex(NOW));
let t = NOW;
let seq = 0;

function frame(o: number, ch: MeshChannel = 'sos', payloadChars = 32): WireFrame {
  seq += 1;
  const id = `s${String(seq).padStart(15, '0')}`;
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: NOW, payloadB64: 'A'.repeat(payloadChars), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(id, o, ch, env), rt: FOREIGN_RT };
}

function mk() {
  const asked: boolean[] = [];
  const gate: VolunteerGate = {
    allow: (_bytes, _dir, sos) => {
      asked.push(sos);
      return true;
    },
    record: () => undefined,
    relayDownlink: () => true,
  };
  const b = new InternetBridge({
    baseUrl: 'http://10.0.2.2:8787',
    appKey: 'k',
    installId: '1'.repeat(32),
    fetchFn: (async () => ({ ok: true, status: 200, json: async () => ({ ok: true, frames: [] }) })) as unknown as typeof fetch,
    inject: () => undefined,
    now: () => t,
    volunteer: gate,
  });
  b.setNetwork(true, 'cellular');
  b.setOwnGroup(KEY_A);
  b.setBattery(90, false);
  b.setSettings({ communityRelayEnabled: true });
  const queue = () => (b as unknown as { uploadQueue: Array<{ id: string; isSos: boolean }> }).uploadQueue;
  return { b, asked, queue };
}

beforeEach(() => {
  t = NOW;
});

describe('ForeignSosLimiter', () => {
  it('per origin: a burst, then one per refill interval', () => {
    const l = new ForeignSosLimiter(NOW);
    const got = Array.from({ length: FOREIGN_SOS_ORIGIN_BURST + 3 }, () => l.admit(7, 1500, NOW));
    expect(got.filter(Boolean)).toHaveLength(FOREIGN_SOS_ORIGIN_BURST);
    expect(l.admit(7, 1500, NOW + FOREIGN_SOS_ORIGIN_REFILL_MS)).toBe(true);
    expect(l.admit(7, 1500, NOW + FOREIGN_SOS_ORIGIN_REFILL_MS)).toBe(false);
    // another origin is not affected
    expect(l.admit(8, 1500, NOW)).toBe(true);
  });

  it('size limit: a large frame never gets SOS treatment', () => {
    const l = new ForeignSosLimiter(NOW);
    expect(l.admit(7, FOREIGN_SOS_MAX_BYTES + 1, NOW)).toBe(false);
    expect(l.admit(7, FOREIGN_SOS_MAX_BYTES, NOW)).toBe(true);
  });

  it('global limit: rotating forged origins cannot exceed it', () => {
    const l = new ForeignSosLimiter(NOW);
    let admitted = 0;
    for (let o = 1; o <= 200; o++) if (l.admit(o, 1500, NOW)) admitted++;
    expect(admitted).toBe(FOREIGN_SOS_GLOBAL_BURST);
  });
});

describe('InternetBridge: foreign SOS uploads', () => {
  it('within the limits: SOS priority and the reserve; over the per-origin rate: ordinary volunteer', () => {
    const { b, asked, queue } = mk();
    const n = FOREIGN_SOS_ORIGIN_BURST + 4;
    for (let i = 0; i < n; i++) {
      t += 10; // a flood, not a real SOS cadence (the fairness budget may refuse some later ones anyway)
      b.offer(frame(4242), 'foreign');
    }
    // The ledger is asked with sos=true (emergency reserve) only for the first burst.
    expect(asked.filter((s) => s)).toHaveLength(FOREIGN_SOS_ORIGIN_BURST);
    expect(asked.slice(FOREIGN_SOS_ORIGIN_BURST).every((s) => !s)).toBe(true);
    expect(queue().filter((x) => x.isSos).length).toBeLessThanOrEqual(FOREIGN_SOS_ORIGIN_BURST);
  });

  it('an oversized SOS-labelled frame is ordinary volunteer traffic (no reserve, no priority)', () => {
    const { b, asked, queue } = mk();
    expect(b.offer(frame(5, 'sos', 6000), 'foreign')).toBe(true);
    expect(asked).toEqual([false]);
    expect(queue()[0]?.isSos).toBe(false);
  });

  it('a demoted frame does not jump ahead of ordinary traffic', () => {
    const { b, queue } = mk();
    for (let i = 0; i < FOREIGN_SOS_ORIGIN_BURST; i++) b.offer(frame(9), 'foreign');
    b.offer(frame(10, 'chat'), 'foreign');
    b.offer(frame(9), 'foreign'); // over the limit
    const q = queue();
    expect(q[q.length - 1]?.isSos).toBe(false);
  });

  it('own-group SOS (authenticated by the group key) is never limited', () => {
    const { b, asked } = mk();
    const own = (o: number) => ({ ...frame(o), rt: routingTagFor(KEY_A, utcDayIndex(NOW)) });
    for (let i = 0; i < FOREIGN_SOS_ORIGIN_BURST + 4; i++) b.offer(own(77), 'own', { relayed: true });
    expect(asked.every((s) => s)).toBe(true);
  });
});

describe('radio: foreign SOS relay priority uses the same limit', () => {
  it('P2PMeshBridge asks the limiter before a foreign SOS gets the SOS relay lane', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(src).toMatch(/foreignSosLimiter\.admit\(/);
    expect(src).toMatch(/sosPriority/);
  });
});
