/**
 * Stage 1 round 2 review (hajj low): the chats chip read "Internet bridge on" whenever InternetBridge.computeStatus()
 * said 'online', and it said so once ANY request had succeeded since the bridge object was created (lastOkMs > 0).
 * With the local Worker stopped (connection refused) every poll failed for minutes and the chip still claimed the bridge
 * carried the messages. 'online' now means a working WebSocket or a successful request within a bounded window (two
 * own-tag poll intervals); otherwise the bridge reports 'connecting', which the chip shows as "Internet bridge
 * connecting…".
 */
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { withBridgeState } from '@/features/status/bridgeChipStatus';

const T0 = 1_780_000_000_000;
const GROUP = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

function harness(network: 'wifi' | 'cellular' = 'wifi') {
  let now = T0;
  let up = true;
  const fetchFn = (async (url: string) => {
    if (!up) throw new TypeError('Network request failed'); // connection refused
    const u = new URL(url);
    return { ok: true, status: 200, json: async () => ({ ok: true, rt: u.searchParams.get('rt'), frames: [], cursor: 0, more: false, head: 0 }) } as unknown as Response;
  }) as unknown as typeof fetch;
  const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => {}, now: () => now });
  b.setSettings({ enabled: true, allowCellular: true, communityRelayEnabled: false, tier: 'free' });
  b.setNetwork(true, network);
  b.setBattery(90, false);
  b.setOwnGroup(GROUP);
  return {
    b,
    advance: (ms: number) => (now += ms),
    setUp: (v: boolean) => (up = v),
    rt: () => routingTagFor(GROUP, utcDayIndex(now)),
  };
}

describe('bridge "online" means recently reachable', () => {
  it('a success long ago with every request failing since is not "online"', async () => {
    const h = harness();
    await h.b.poll(h.rt(), true);
    expect(h.b.getStats().status).toBe('online');
    h.setUp(false); // the Worker stops; the phone's network state does not change
    for (let i = 0; i < 6; i++) {
      h.advance(30_000);
      await h.b.poll(h.rt(), true);
    }
    const st = h.b.getStats();
    expect(st.status).toBe('connecting');
    expect(withBridgeState('Nearby chat on', st.status, 'en')).toBe('Nearby chat on · Internet bridge connecting…');
  });

  it('stays "online" across a normal poll gap, and comes back on the next success', async () => {
    const h = harness();
    await h.b.poll(h.rt(), true);
    h.advance(45_000); // inside two Wi-Fi poll intervals
    expect(h.b.getStats().status).toBe('online');
    h.advance(30_000);
    expect(h.b.getStats().status).toBe('connecting');
    await h.b.poll(h.rt(), true);
    expect(h.b.getStats().status).toBe('online');
  });

  it('on cellular the window follows the slower poll interval', async () => {
    const h = harness('cellular');
    await h.b.poll(h.rt(), true);
    h.advance(100_000);
    expect(h.b.getStats().status).toBe('online');
    h.advance(30_000);
    expect(h.b.getStats().status).toBe('connecting');
  });

  it('tick() reports the change without any new request result', async () => {
    const h = harness();
    const seen: string[] = [];
    const b = h.b as unknown as { onStats?: (s: { status: string }) => void };
    await h.b.poll(h.rt(), true);
    h.setUp(false);
    b.onStats = (s) => seen.push(s.status);
    h.advance(61_000);
    await h.b.tick();
    expect(seen).toContain('connecting');
  });
});
