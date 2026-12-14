/**
 * B3.4 policy fixes, DF-1 (SDK research-integration/gemini-2026-12-03/advanced-report-triage DF-1; owner directive
 * ADVANCED_ENGINEERING_INTEGRATION "Preserve pending messages when volunteer forwarding pauses"; owner decision 2
 * "Stop All keeps, battery keeps").
 *
 * A volunteer gateway upload already queued that the ledger refuses because of a battery pause, an exhausted allowance
 * or Stop All stays queued (inside the existing 200-entry queue, volunteer frames evicted first) and is uploaded when
 * forwarding is allowed again. Only withdrawn consent, the relay control switched off, or the normal queue expiry
 * removes it. The dedupe mark stays consistent: while the frame is held, holdsFrame() is true (retries are not
 * queued twice); once it is removed without upload, holdsFrame() is false (the sender's next retry goes through).
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import * as fs from 'fs';
import * as path from 'path';
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { makeFrame, type WireFrame } from '@/mesh/MeshProtocol';
import { initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, volunteerLedger } from '@/mesh/relayAccounting/volunteerLedger';
import { relayBridgeGate } from '@/mesh/relayControls';
import { useAppStore } from '@/store/useAppStore';
import { MB } from '@/mesh/relayAccounting/relayAccounting';

const NOW = 1_780_000_000_000;
const KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const RT = routingTagFor(KEY_A, utcDayIndex(NOW));
let t = NOW;
let n = 0;
function memberFrame(o: number, ch: WireFrame['ch'] = 'chat'): WireFrame {
  n += 1;
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: t, payloadB64: 'A'.repeat(64), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(`h${String(n).padStart(15, '0')}`, o, ch, env), rt: RT };
}

let posts: string[] = [];
function bridge(): InternetBridge {
  const fetchFn = (async (_u: string, init?: RequestInit) => {
    const frames = init?.method === 'POST' ? (JSON.parse(String(init.body)).frames as Array<{ f: string }>) : [];
    for (const f of frames) posts.push(JSON.parse(f.f).id);
    return { ok: true, status: 200, json: async () => ({ ok: true, accepted: frames.length, duplicates: 0, rejected: 0, frames: [], cursor: 0, more: false }) } as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => undefined, now: () => t, volunteer: relayBridgeGate() });
  b.setNetwork(true, 'cellular');
  b.setOwnGroup(KEY_A);
  b.setBattery(90, false);
  return b;
}

beforeEach(async () => {
  resetVolunteerLedgerForTests();
  posts = [];
  t = NOW;
  const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined }, { clock: { now: () => t }, dayKeyOf: () => '2026-12-03' });
  l.giveConsent();
  setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
  useAppStore.setState({ helpMyGroupsEnabled: true, groupRelayEnabled: true, emergencyRelayEnabled: true, communityRelayEnabled: true } as never);
});

describe('DF-1: a refused queued volunteer upload stays queued and is sent when allowed again', () => {
  it('a battery pause (39 %) keeps it; at 45 % it is uploaded', async () => {
    const b = bridge();
    const f = memberFrame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    setVolunteerEnvironment({ batteryPct: 39 });
    await b.flush();
    expect(posts).toHaveLength(0);
    expect(b.holdsFrame(f.id)).toBe(true);
    t += 60_000;
    setVolunteerEnvironment({ batteryPct: 45 });
    await b.flush();
    expect(posts).toEqual([f.id]);
  });

  it('Stop All keeps it (no new admissions); Resume uploads it', async () => {
    const b = bridge();
    const f = memberFrame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    volunteerLedger()!.stopAll();
    await b.flush();
    expect(posts).toHaveLength(0);
    expect(b.holdsFrame(f.id)).toBe(true);
    // Stop All also stops NEW admissions.
    expect(b.offer(memberFrame(8), 'own', { relayed: true })).toBe(false);
    volunteerLedger()!.resume();
    t += 1_000;
    await b.flush();
    expect(posts).toEqual([f.id]);
  });

  it('an exhausted allowance keeps it; a new day (or a higher allowance) sends it', async () => {
    const b = bridge();
    const f = memberFrame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    volunteerLedger()!.setLimits({ meteredDailyBytes: 0 });
    await b.flush();
    expect(posts).toHaveLength(0);
    expect(b.holdsFrame(f.id)).toBe(true);
    volunteerLedger()!.setLimits({ meteredDailyBytes: 100 * MB });
    t += 1_000;
    await b.flush();
    expect(posts).toEqual([f.id]);
  });

  it('withdrawn consent removes it, and the dedupe mark lapses', async () => {
    const b = bridge();
    const f = memberFrame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    volunteerLedger()!.withdrawConsent();
    await b.flush();
    expect(b.holdsFrame(f.id)).toBe(false);
    volunteerLedger()!.giveConsent();
    await b.flush();
    expect(posts).toHaveLength(0);
  });

  it('the Internet gateway control switched off removes it', async () => {
    const b = bridge();
    const f = memberFrame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    useAppStore.setState({ helpMyGroupsEnabled: false } as never);
    await b.flush();
    expect(b.holdsFrame(f.id)).toBe(false);
  });

  it('normal expiry still removes a held frame (30 min)', async () => {
    const b = bridge();
    const f = memberFrame(7);
    expect(b.offer(f, 'own', { relayed: true })).toBe(true);
    setVolunteerEnvironment({ batteryPct: 39 });
    t += 31 * 60_000;
    await b.flush();
    expect(b.holdsFrame(f.id)).toBe(false);
  });

  it("a held member's SOS does not let personal uploads skip the HTTP back-off", () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/mesh/InternetBridge.ts'), 'utf8');
    const fn = src.slice(src.indexOf('private hasQueuedSos('), src.indexOf('private enqueueUpload('));
    expect(fn).toMatch(/!item\.volunteer/);
  });

  it('engine wiring: Stop All no longer purges queued volunteer uploads; only invalid consent does', () => {
    const ms = fs.readFileSync(path.join(__dirname, '..', 'src/engines/MeshSession.ts'), 'utf8');
    const fn = ms.slice(ms.indexOf('export function applyVolunteerSettingsToEngine('), ms.indexOf('export async function resumeMeshIfArmed('));
    expect(fn).toMatch(/if \(!volunteerConsentValid\(\)\) p2pMeshController\.purgeVolunteerUploads\(\)/);
  });
});

/**
 * Review of DF-1 (high): a volunteer upload held through a pause must never hold back this phone's own uploads (owner
 * policy: personal communication is independent of volunteer restrictions). selectUploadBatch put every SOS first, so a
 * held member SOS decided a non-read batch (own read receipts never left) and held foreign SOS labels from 4 tags used
 * up the 4 routing tags of a batch (own chat never left); reserveBatch then removed them and the batch was empty.
 */
describe('DF-1 review: a held volunteer upload never blocks this phone\'s own uploads', () => {
  const flushes = async (b: InternetBridge) => {
    for (let i = 0; i < 5; i += 1) {
      t += 20_000;
      await b.flush();
    }
  };
  const foreignSos = (g: number): WireFrame => {
    const key = Buffer.from(`OTHERGROUPKEY-${g}-`.padEnd(32, 'x')).toString('base64');
    return { ...memberFrame(100 + g, 'sos'), rt: routingTagFor(key, utcDayIndex(t)) };
  };

  it("Stop All: an own read receipt is uploaded while a member's SOS is held", async () => {
    const b = bridge();
    const sos = memberFrame(7, 'sos');
    expect(b.offer(sos, 'own', { relayed: true })).toBe(true);
    volunteerLedger()!.stopAll();
    const rd = memberFrame(1, 'read');
    expect(b.offer(rd, 'own')).toBe(true);
    await flushes(b);
    expect(posts).toContain(rd.id);
    expect(posts).not.toContain(sos.id);
    expect(b.holdsFrame(sos.id)).toBe(true);
  });

  it("battery 39 %: an own read receipt is uploaded while a member's SOS is held; at 45 % the SOS follows", async () => {
    const b = bridge();
    const sos = memberFrame(7, 'sos');
    expect(b.offer(sos, 'own', { relayed: true })).toBe(true);
    setVolunteerEnvironment({ batteryPct: 39 });
    const rd = memberFrame(1, 'read');
    expect(b.offer(rd, 'own')).toBe(true);
    await flushes(b);
    expect(posts).toEqual([rd.id]);
    setVolunteerEnvironment({ batteryPct: 45 });
    await flushes(b);
    expect(posts).toContain(sos.id);
  });

  it('Stop All: held foreign SOS labels from 4 other groups do not keep an own chat off the batch', async () => {
    const b = bridge();
    const held: string[] = [];
    for (let g = 0; g < 4; g += 1) {
      const f = foreignSos(g);
      expect(b.offer(f, 'foreign')).toBe(true);
      held.push(f.id);
    }
    volunteerLedger()!.stopAll();
    const ch = memberFrame(1, 'chat');
    expect(b.offer(ch, 'own')).toBe(true);
    await flushes(b);
    expect(posts).toEqual([ch.id]);
    for (const id of held) expect(b.holdsFrame(id)).toBe(true);
  });

  it('a reservation refused after the check (another operation running) still lets the own chat go in the same flush', async () => {
    let reserveOk = false;
    const gate = relayBridgeGate();
    const b = new InternetBridge({
      baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), now: () => t, inject: () => undefined,
      fetchFn: (async (_u: string, init?: RequestInit) => {
        const frames = init?.method === 'POST' ? (JSON.parse(String(init.body)).frames as Array<{ f: string }>) : [];
        for (const f of frames) posts.push(JSON.parse(f.f).id);
        return { ok: true, status: 200, json: async () => ({ ok: true, accepted: frames.length, duplicates: 0, rejected: 0, frames: [], cursor: 0, more: false }) } as Response;
      }) as unknown as typeof fetch,
      volunteer: { ...gate, reserve: (...a: Parameters<NonNullable<typeof gate.reserve>>) => (reserveOk ? gate.reserve!(...a) : null) },
    });
    b.setNetwork(true, 'cellular');
    b.setOwnGroup(KEY_A);
    b.setBattery(90, false);
    for (let g = 0; g < 4; g += 1) expect(b.offer(foreignSos(g), 'foreign')).toBe(true);
    const ch = memberFrame(1, 'chat');
    expect(b.offer(ch, 'own')).toBe(true);
    t += 20_000;
    await b.flush();
    expect(posts).toEqual([ch.id]);
    reserveOk = true;
    await flushes(b);
    expect(posts).toHaveLength(5);
  });
});
