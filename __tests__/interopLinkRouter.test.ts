import { LINKED_NETWORKS } from '@/interop/flags';
import { LinkRouter, FALLBACK_ORDER, type RouteId, type RouteTransport, type RoutedMessage } from '@/interop/router/LinkRouter';

class FakeRoute implements RouteTransport {
  available = true;
  mode: 'ok' | 'fail' | 'hang' = 'ok';
  sent: RoutedMessage[] = [];
  constructor(public readonly id: RouteId) {}
  isAvailable() {
    return this.available;
  }
  send(m: RoutedMessage): Promise<void> {
    this.sent.push(m);
    if (this.mode === 'ok') return Promise.resolve();
    if (this.mode === 'fail') return Promise.reject(new Error(`${this.id} down`));
    return new Promise(() => {});
  }
}

function setup(ids: RouteId[] = ['mesh', 'bitchat', 'meshtastic', 'telegram', 'nostr']) {
  let t = 1_000_000;
  const routes = Object.fromEntries(ids.map((id) => [id, new FakeRoute(id)])) as Record<RouteId, FakeRoute>;
  const router = new LinkRouter(Object.values(routes), { now: () => t, timeoutMs: 20, failureThreshold: 2, baseBackoffMs: 1000, maxBackoffMs: 4000 });
  return { routes, router, advance: (ms: number) => (t += ms) };
}
let n = 0;
const m = (kind: 'text' | 'sos' = 'text'): RoutedMessage => ({ msgId: `m${++n}`, kind, body: 'x' });

test('fallback order is own mesh → BitChat → LoRa → bridges, and SMS can never be a route', () => {
  expect(FALLBACK_ORDER).toEqual(['mesh', 'internet', 'telegram', 'bitchat', 'briar', 'matrix', 'deltachat', 'meshtastic', 'nostr', 'meshcore', 'nipbe', 'reticulum', 'berty', 'serval']);
  expect(FALLBACK_ORDER.slice(2)).toEqual([...LINKED_NETWORKS]);
  expect(FALLBACK_ORDER as readonly string[]).not.toContain('sms');
  expect(() => new LinkRouter([{ id: 'sms' as RouteId, isAvailable: () => true, send: async () => {} }])).toThrow(/unsupported/);
  expect(() => new LinkRouter([new FakeRoute('mesh'), new FakeRoute('mesh')])).toThrow(/duplicate/);
});

test('normal message uses the best healthy route only', async () => {
  const { routes, router } = setup();
  const r = await router.send(m());
  expect(r.delivered).toBe('mesh');
  expect(routes.bitchat.sent).toHaveLength(0);
});

test('failover on error and on timeout; unavailable routes skipped', async () => {
  const { routes, router } = setup();
  routes.mesh.mode = 'fail';
  routes.telegram.mode = 'hang';
  routes.bitchat.available = false; // foreign profile not running
  const r = await router.send(m());
  expect(r.attempts.map((a) => [a.id, a.ok, a.error])).toEqual([
    ['mesh', false, 'mesh down'],
    ['telegram', false, 'timeout'],
    ['meshtastic', true, undefined],
  ]);
  expect(r.delivered).toBe('meshtastic');
  expect(routes.bitchat.sent).toHaveLength(0);
  const h = router.health().find((x) => x.id === 'mesh')!;
  expect(h).toMatchObject({ errorCount: 1, consecutiveFailures: 1, state: 'closed', lastError: 'mesh down' });
  expect(router.health().find((x) => x.id === 'meshtastic')!.lastSuccessMs).toBe(1_000_000);
});

test('circuit breaker opens, backs off exponentially, half-opens for one trial, recovers', async () => {
  const { routes, router, advance } = setup(['mesh', 'telegram']);
  routes.mesh.mode = 'fail';
  await router.send(m());
  await router.send(m());
  let h = router.health()[0]!;
  expect(h.state).toBe('open');
  expect(h.openUntilMs).toBe(1_000_000 + 1000);
  // while open the route is skipped entirely
  routes.mesh.sent = [];
  await router.send(m());
  expect(routes.mesh.sent).toHaveLength(0);
  // half-open trial fails → open again with doubled backoff
  advance(1000);
  await router.send(m());
  expect(routes.mesh.sent).toHaveLength(1);
  h = router.health()[0]!;
  expect(h.state).toBe('open');
  expect(h.openUntilMs).toBe(1_000_000 + 1000 + 2000);
  advance(2000);
  await router.send(m());
  advance(4000);
  await router.send(m());
  expect(router.health()[0]!.openUntilMs).toBe(1_000_000 + 7000 + 4000); // capped at maxBackoff
  // recovery: next trial succeeds → closed, counters reset; traffic returns to the preferred route
  advance(4000);
  routes.mesh.mode = 'ok';
  const r = await router.send(m());
  expect(r.delivered).toBe('mesh');
  h = router.health()[0]!;
  expect(h).toMatchObject({ state: 'closed', consecutiveFailures: 0, openUntilMs: null });
  expect(h.errorCount).toBe(5);
});

test('half-open allows only one concurrent trial', async () => {
  const { routes, router, advance } = setup(['mesh', 'telegram']);
  routes.mesh.mode = 'fail';
  await router.send(m());
  await router.send(m());
  advance(1000);
  routes.mesh.mode = 'hang';
  routes.mesh.sent = [];
  const [a, b] = await Promise.all([router.send(m()), router.send(m())]);
  expect(routes.mesh.sent).toHaveLength(1);
  expect([a.delivered, b.delivered]).toEqual(['telegram', 'telegram']);
});

test('SOS fans out to every healthy route at once, skipping open/unavailable ones', async () => {
  const { routes, router } = setup();
  routes.nostr.available = false;
  routes.meshtastic.mode = 'fail';
  const r = await router.sendSos(m('sos'));
  expect(r.delivered.sort()).toEqual(['bitchat', 'mesh', 'telegram']);
  expect(r.attempts).toHaveLength(4);
  for (const id of ['mesh', 'bitchat', 'meshtastic', 'telegram'] as const) expect(routes[id].sent[0]!.kind).toBe('sos');
  expect(routes.nostr.sent).toHaveLength(0);
});

test('cross-route dedup: a message is shown once whichever routes deliver it; own sends are not echoed', async () => {
  const { router, advance } = setup();
  expect(router.accept('abc', 'bitchat')).toBe(true);
  expect(router.accept('abc', 'telegram')).toBe(false);
  expect(router.accept('abc', 'mesh')).toBe(false);
  const mine = m();
  await router.send(mine);
  expect(router.accept(mine.msgId, 'nostr')).toBe(false);
  advance(31 * 60_000);
  expect(router.accept('abc', 'mesh')).toBe(true); // window expired
});

test('dedup cache is bounded', () => {
  const r = new LinkRouter([new FakeRoute('mesh')], { dedupMax: 10 });
  for (let i = 0; i < 50; i++) r.accept(`id${i}`, 'mesh');
  expect(r.accept('id49', 'mesh')).toBe(false);
  expect(r.accept('id0', 'mesh')).toBe(true);
});

test('a throwing isAvailable() counts as unavailable', async () => {
  const bad: RouteTransport = { id: 'mesh', isAvailable: () => { throw new Error('x'); }, send: async () => {} };
  const r = new LinkRouter([bad, new FakeRoute('nostr')]);
  expect((await r.send(m())).delivered).toBe('nostr');
  expect((await r.send(m())).attempts).toHaveLength(1);
});
