/**
 * B3.3 item 14 (gateway run G7, presence wording; the same path exists in Hajj): a member reached only through the
 * internet plus a gateway's radio/LAN re-broadcast was shown as nearby / 'in range now', because the re-broadcast frame
 * looked like a two-hop radio relay. The gateway now marks a frame that crossed the internet (outer 'ix: 1', dropped by
 * older builds, never uploaded), and a receiver counts such a hearing as an internet hearing, not a radio one.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import * as fs from 'fs';
import * as path from 'path';
import { encodeFrame, makeFrame, parseFrame, parseRadioFrame } from '@/mesh/MeshProtocol';
import { refreshTtlAfterInternet, InternetBridge, routingTagFor, utcDayIndex, DENY_VOLUNTEER_GATE } from '@/mesh/InternetBridge';
import { heardByRadio, putHeard, type Heard } from '@/mesh/livePresence';
import { presenceTransport } from '@/mesh/MeshProtocol';

const NOW = 1_780_000_000_000;
const env = { nonceHex: '0123456789abcdef01234567', senderId: 7, timestampMs: NOW, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) };

describe('B3.3 item 14: frames that crossed the internet', () => {
  it('a downloaded frame is marked, and the mark survives the radio re-broadcast and parsing', () => {
    const f = { ...makeFrame('g000000000000001', 7, 'chat', env), rt: 'a'.repeat(32) };
    const down = refreshTtlAfterInternet(f, NOW);
    expect(down.ix).toBe(1);
    const relayed = { ...down, ttl: down.ttl - 1 };
    const parsed = parseRadioFrame(encodeFrame(relayed))!;
    expect(parsed.ix).toBe(1);
    // the frozen legacy parseFrame itself is unchanged (it drops the mark, like older builds)
    expect(parseFrame(encodeFrame(relayed))!.ix).toBeUndefined();
  });

  it('older frames (no mark) and junk values are not marked', () => {
    const plain = parseRadioFrame(encodeFrame(makeFrame('g000000000000002', 7, 'chat', env)))!;
    expect(plain.ix).toBeUndefined();
    const junk = parseRadioFrame(JSON.stringify({ ...makeFrame('g000000000000003', 7, 'chat', env), ix: 'yes' }))!;
    expect(junk.ix).toBeUndefined();
  });

  it('a hearing of a marked frame over LAN or Bluetooth counts as internet, so the member is not nearby', () => {
    expect(presenceTransport({ ix: 1 }, 'lan_udp')).toBe('internet');
    expect(presenceTransport({ ix: 1 }, 'ble')).toBe('internet');
    expect(presenceTransport({}, 'lan_udp')).toBe('lan_udp');
    const h: Record<string, Heard> = putHeard({} as Record<string, Heard>, '7', { at: NOW, hops: 3, transport: presenceTransport({ ix: 1 }, 'lan_udp') });
    expect(h['7']?.radioAt).toBeUndefined();
    expect(heardByRadio({ lastHeardMs: NOW, transport: presenceTransport({ ix: 1 }, 'lan_udp') }, NOW)).toBe(false);
  });

  it('the mark is never uploaded to the Worker (same frame shape as before)', async () => {
    const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    const bodies: string[] = [];
    const b = new InternetBridge({
      baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), now: () => NOW, inject: () => undefined, volunteer: DENY_VOLUNTEER_GATE,
      fetchFn: (async (_u: string, init?: RequestInit) => {
        if (init?.method === 'POST') bodies.push(String(init.body));
        return { ok: true, status: 200, json: async () => ({ ok: true, accepted: 1, frames: [] }) };
      }) as unknown as typeof fetch,
    });
    b.setNetwork(true, 'wifi');
    b.setOwnGroup(KEY);
    b.setBattery(90, false);
    const f = { ...makeFrame('g000000000000004', 7, 'chat', env), rt: routingTagFor(KEY, utcDayIndex(NOW)), ix: 1 as const };
    expect(b.offer(f, 'own')).toBe(true);
    await b.tick();
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.join('')).not.toMatch(/\\"ix\\"/);
  });

  it('the engine uses the presence transport for live presence and member hearings', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(src).toMatch(/live\.noteSender\(frame\.o, now, hopsTravelled\(frame\), presenceTransport\(frame, transport\)\)/);
    expect(src).toMatch(/await this\.deliver\(frame\.ch, body, env, hops, transport, now, ie, presenceTransport\(frame, transport\)\)/);
    expect(src).toMatch(/frame = parseRadioFrame\(new TextDecoder\(\)\.decode\(base64ToBytes\(ev\.dataBase64\)\)\);/);
  });
});
