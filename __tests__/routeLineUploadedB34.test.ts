/**
 * B3.4 task D (cross-app defect, X3b/X4 2026-12-03, seen on both apps): Message info read "Sent via: nearby phones
 * (Bluetooth/Wi-Fi) • internet (encrypted)" for messages that could only travel over the LAN: the Worker had been
 * stopped (nothing listened on 8787), but the internet route was recorded as soon as the bridge QUEUED the frame.
 *
 * Now the internet route of a message is recorded only when the bridge confirms the upload (the Worker's ack over
 * HTTP or the WebSocket); a frame that is queued and never uploaded never makes the line say "internet".
 */
import * as fs from 'fs';
import * as path from 'path';
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { makeFrame, type WireFrame } from '@/mesh/MeshProtocol';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const clock = 1_780_000_000_000;
const RT = routingTagFor(KEY, utcDayIndex(clock));
const env = (ts: number) => ({ nonceHex: '0123456789abcdef01234567', senderId: 7, timestampMs: ts, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) });
const frame = (n: number): WireFrame => ({ ...makeFrame(`frame_${String(n).padStart(8, '0')}`, 7, 'chat', env(clock)), rt: RT });

function harness() {
  let workerUp = false;
  const uploaded: string[] = [];
  const fetchFn = (async (_url: string, init?: { method?: string; body?: string }) => {
    if (!workerUp) throw new TypeError('Network request failed'); // nothing listens on the Worker port
    if (init?.method === 'POST') {
      const frames = JSON.parse(init.body ?? '{"frames":[]}').frames as unknown[];
      return { ok: true, status: 200, json: async () => ({ ok: true, accepted: frames.length, duplicates: 0, rejected: 0 }) } as unknown as Response;
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, frames: [], cursor: 0, more: false }) } as unknown as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({
    baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => {}, now: () => clock,
    onUploaded: (ids: string[]) => { uploaded.push(...ids); },
  } as ConstructorParameters<typeof InternetBridge>[0]);
  b.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: false, tier: 'free' });
  b.setNetwork(true, 'wifi');
  b.setBattery(90, false);
  b.setOwnGroup(KEY);
  return { b, uploaded, up: () => { workerUp = true; } };
}

describe('the internet route is recorded only for a confirmed upload', () => {
  it('a queued own frame with the Worker stopped is not reported uploaded; it is once the Worker acks it', async () => {
    const h = harness();
    expect(h.b.offer(frame(1), 'own')).toBe(true);
    await h.b.flush();
    expect(h.uploaded).toEqual([]);
    h.up();
    (h.b as unknown as { httpNextAllowedMs: number }).httpNextAllowedMs = 0;
    await h.b.flush();
    expect(h.uploaded).toEqual([frame(1).id]);
  });

  const bridge = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');

  it('the engine records the routes at send time without "internet", and adds it from the upload confirmation', () => {
    expect(bridge).toMatch(/noteRoutes\(body\.id, outcome\.routes\.filter\(\(r\) => r !== 'internet'\), Date\.now\(\)\)/);
    expect(bridge).toMatch(/onUploaded: \(ids\) => this\.noteInternetUploaded\(ids\)/);
    const fn = bridge.slice(bridge.indexOf('private noteInternetUploaded('));
    expect(fn).toMatch(/noteRoutes\(msgId, \['internet'\], now\)/);
  });
});
