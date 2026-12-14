/** Review t386u: LinkRouter is wired into the live send path with honest route reporting. */
import * as fs from 'fs';
import * as path from 'path';
import { createLiveRouter } from '@/mesh/liveRoutes';
import { FALLBACK_ORDER } from '@/interop/router/LinkRouter';
import { makeFrame } from '@/mesh/MeshProtocol';

const frame = (id: string, ch: 'chat' | 'sos' = 'chat') => makeFrame(id.padEnd(16, '0'), 7, ch, { sealed: true }, 4);

describe('live LinkRouter', () => {
  test('fans out to radio + internet and reports only routes that really took the frame', async () => {
    let links = 2;
    let internetOk = true;
    const offered: string[] = [];
    const r = createLiveRouter({
      radioAvailable: () => true,
      broadcast: async () => links,
      internetUsable: () => true,
      offerInternet: (f) => { offered.push(f.id); return internetOk; },
    });
    expect(await r.route(frame('a'), false)).toEqual({ meshLinks: 2, routes: ['mesh', 'internet'] });
    links = 0;
    expect(await r.route(frame('b'), false)).toEqual({ meshLinks: 0, routes: ['internet'] });
    internetOk = false;
    expect(await r.route(frame('c'), true)).toEqual({ meshLinks: 0, routes: [] }); // → "nobody yet" indicator
    expect(offered).toHaveLength(3);
  });

  test('policy refusals / empty radio never open a breaker (next message still goes out)', async () => {
    let n = 0;
    const r = createLiveRouter({
      radioAvailable: () => true,
      broadcast: async () => 0,
      internetUsable: () => true,
      offerInternet: () => { n++; return false; },
    });
    for (let i = 0; i < 10; i++) await r.route(frame(`x${i}`), false);
    expect(n).toBe(10);
    expect(r.router.health().every((h) => h.state === 'closed')).toBe(true);
  });

  test('offline / internet off: internet route is skipped, radio still used', async () => {
    let offered = 0;
    const r = createLiveRouter({
      radioAvailable: () => true,
      broadcast: async () => 1,
      internetUsable: () => false,
      offerInternet: () => { offered++; return true; },
    });
    expect((await r.route(frame('o'), false)).routes).toEqual(['mesh']);
    expect(offered).toBe(0);
  });

  test('own internet bridge ranks right after the radio mesh; P2PMeshBridge.transmit uses the router', () => {
    expect(FALLBACK_ORDER.slice(0, 2)).toEqual(['mesh', 'internet']);
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(src).toMatch(/this\.liveRouter\.route\(frame/);
    expect(src).toMatch(/noteRoutes\(body\.id, outcome\.routes/);
  });

  test('hardware (LoRa) networks are hidden and can never activate', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const flags = require('@/interop/flags');
    expect(flags.VISIBLE_LINKED_NETWORKS).not.toContain('meshtastic');
    expect(flags.VISIBLE_LINKED_NETWORKS).not.toContain('meshcore');
    const on = flags.parseInteropFlags({ enabled: true, meshtastic: { enabled: true }, meshcore: { enabled: true } });
    expect(flags.networkActive(on, 'meshtastic')).toBe(false);
    expect(flags.networkActive(on, 'meshcore')).toBe(false);
  });
});
