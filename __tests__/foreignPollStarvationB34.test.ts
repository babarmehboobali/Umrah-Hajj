/**
 * B3.4 task A (B3.3 review finding, InternetBridge.ts:869): the SDK ledger holds one reservation at a time, and a
 * foreign-tag poll held it for a whole page while it waited on fetch, which had no timeout. During the wait:
 * - every other foreign tag's poll broke at once but had already been marked as polled, so the first tag in Map order
 *   always won and the others were never polled;
 * - a group member's SOS carried under Help my groups (volunteer) was stripped from every upload batch;
 * - a hung GET (stalled cellular) held the reservation for good: no volunteer upload left at all.
 * Now: page requests time out, foreign polls run one at a time in least-recently-polled order and a tag that got no
 * reservation is not marked as polled, and a queued volunteer SOS takes the reservation from a foreign page (the page
 * is abandoned, nothing of it is passed on). The vendored ledger is unchanged.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import { InternetBridge, foreignPageDeadlineMs, ownPollDeadlineMs, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { encodeFrame, makeFrame, type MeshChannel, type WireFrame } from '@/mesh/MeshProtocol';
import { bridgeVolunteerGate, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment } from '@/mesh/relayAccounting/volunteerLedger';

const NOW = 1_780_000_000_000;
const KEY_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const OWN_RT = routingTagFor(KEY_A, utcDayIndex(NOW));
const RT1 = routingTagFor('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=', utcDayIndex(NOW));
const RT2 = routingTagFor('CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC=', utcDayIndex(NOW));
let t = NOW;
let seq = 0;
/** Hanging requests left by a test are answered afterwards (their deadline timers then stop). */
const leftovers: Array<() => void> = [];

function frame(o: number, ch: MeshChannel = 'chat', rt = OWN_RT): WireFrame {
  seq += 1;
  const env = { nonceHex: '0123456789abcdef01234567', senderId: o, timestampMs: NOW, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) };
  return { ...makeFrame(`p${String(seq).padStart(15, '0')}`, o, ch, env), rt };
}

interface Pending {
  rt: string;
  resolve: (r: Response) => void;
  aborted: boolean;
}

/** A fetch whose foreign GETs hang until resolved by the test (or aborted through the signal). */
function mk(opts: { honourSignal?: boolean } = {}) {
  const posts: string[][] = [];
  const getsByRt = new Map<string, number>();
  const pending: Pending[] = [];
  const injected: WireFrame[] = [];
  const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
  const fetchFn = ((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const frames = JSON.parse(String(init.body)).frames as Array<{ f: string }>;
      posts.push(frames.map((x) => JSON.parse(x.f).id));
      return Promise.resolve(ok({ ok: true, accepted: frames.length, duplicates: 0, rejected: 0 }));
    }
    const rt = new URL(url).searchParams.get('rt') ?? '';
    getsByRt.set(rt, (getsByRt.get(rt) ?? 0) + 1);
    if (rt !== RT1 && rt !== RT2) return Promise.resolve(ok({ ok: true, frames: [], cursor: 0, more: false }));
    return new Promise<Response>((resolve, reject) => {
      const p: Pending = { rt, resolve, aborted: false };
      pending.push(p);
      const signal = init?.signal;
      if (signal && opts.honourSignal !== false) {
        signal.addEventListener('abort', () => {
          p.aborted = true;
          reject(new Error('aborted'));
        });
      }
    });
  }) as unknown as typeof fetch;
  const b = new InternetBridge({
    baseUrl: 'http://10.0.2.2:8787',
    appKey: 'k',
    installId: '1'.repeat(32),
    fetchFn,
    inject: (f) => void injected.push(f),
    now: () => t,
    volunteer: bridgeVolunteerGate(() => true),
  });
  b.setNetwork(true, 'cellular');
  b.setOwnGroup(KEY_A);
  b.setBattery(90, false);
  b.setSettings({ communityRelayEnabled: true });
  leftovers.push(() => {
    for (const p of pending) p.resolve(ok({ ok: true, frames: [], cursor: 0, more: false }));
  });
  const answer = (p: Pending, frames: WireFrame[] = []) =>
    p.resolve(ok({ ok: true, frames: frames.map((f, i) => ({ seq: i + 1, f: encodeFrame(f) })), cursor: frames.length, more: false }));
  return { b, posts, pending, injected, gets: (rt: string) => getsByRt.get(rt) ?? 0, answer };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(async () => {
  jest.useRealTimers();
  resetVolunteerLedgerForTests();
  t = NOW;
  const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined }, { clock: { now: () => t }, dayKeyOf: () => '2026-12-03' });
  l.giveConsent();
  setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
});
afterEach(() => {
  jest.useRealTimers();
  while (leftovers.length > 0) leftovers.pop()!();
});

describe('foreign polls do not starve each other', () => {
  it('while RT1 waits, RT2 is not marked as polled, and it is polled on the next tick after RT1 finished', async () => {
    const { b, pending, gets, answer } = mk();
    b.noteForeignTag(RT1);
    b.noteForeignTag(RT2);
    await b.tick();
    await settle();
    expect(gets(RT1)).toBe(1);
    expect(gets(RT2)).toBe(0);
    answer(pending.find((p) => p.rt === RT1)!);
    await settle();
    t += 5_000; // the next tick, long before the 180 s cellular interval
    await b.tick();
    await settle();
    expect(gets(RT2)).toBe(1);
  });

  it('after both were polled, the least recently polled tag goes first', async () => {
    const { b, pending, gets, answer } = mk();
    b.noteForeignTag(RT1);
    b.noteForeignTag(RT2);
    await b.tick();
    await settle();
    answer(pending.shift()!);
    await settle();
    t += 5_000;
    await b.tick();
    await settle();
    answer(pending.shift()!);
    await settle();
    t += 181_000;
    b.noteForeignTag(RT1);
    b.noteForeignTag(RT2);
    await b.tick();
    await settle();
    expect(pending.map((p) => p.rt)).toEqual([RT1]);
    expect([gets(RT1), gets(RT2)]).toEqual([2, 1]);
  });
});

describe('a member\'s SOS is never held back by a foreign page', () => {
  it('a relayed SOS offered while a foreign GET is pending is uploaded at once; the page is abandoned', async () => {
    const { b, posts, pending, injected } = mk();
    const poll = b.poll(RT1, false);
    await settle();
    expect(pending).toHaveLength(1);
    const sos = frame(7, 'sos');
    expect(b.offer(sos, 'own', { relayed: true })).toBe(true);
    await b.flush();
    expect(posts.flat()).toContain(sos.id);
    expect(pending[0]!.aborted).toBe(true);
    await poll;
    expect(injected).toHaveLength(0);
  });

  it('also when the fetch ignores the abort: the late page is not passed on', async () => {
    const { b, posts, pending, injected, answer } = mk({ honourSignal: false });
    const poll = b.poll(RT1, false);
    await settle();
    const sos = frame(7, 'sos');
    b.offer(sos, 'own', { relayed: true });
    await b.flush();
    expect(posts.flat()).toContain(sos.id);
    answer(pending[0]!, [frame(91, 'chat', RT1)]);
    await poll;
    expect(injected).toHaveLength(0);
  });

  it('a foreign poll does not start a page while a volunteer SOS is queued', async () => {
    const { b, gets } = mk();
    const g = bridgeVolunteerGate(() => true);
    const busy = g.reserve(10, 'down', false, 'tag:x'); // another operation holds the ledger: the SOS waits in the queue
    b.offer(frame(7, 'sos'), 'own', { relayed: true });
    g.release(busy!);
    await b.poll(RT1, false);
    expect(gets(RT1)).toBe(0);
  });
});

describe('a hung request is bounded', () => {
  it('a foreign GET that never answers is abandoned after the page timeout and the reservation is released', async () => {
    jest.useFakeTimers({ now: NOW });
    const { b, posts, pending } = mk({ honourSignal: false });
    const poll = b.poll(RT1, false);
    await settle();
    expect(pending).toHaveLength(1);
    // B3.4 review: the deadline scales with the page's bytes (foreignPageDeadlineMs); a page that never answers is
    // still abandoned at it.
    await jest.advanceTimersByTimeAsync(foreignPageDeadlineMs() + 1_000);
    await poll;
    t += 10_000; // past the short back-off of a failed request
    const relayed = frame(8);
    expect(b.offer(relayed, 'own', { relayed: true })).toBe(true);
    await b.flush();
    expect(posts.flat()).toContain(relayed.id);
  });

  it('an own-tag GET that hangs is aborted after its deadline, so the own tag is polled again', async () => {
    jest.useFakeTimers({ now: NOW });
    let aborted = false;
    let gets = 0;
    const fetchFn = ((_url: string, init?: RequestInit) => {
      gets += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('aborted'));
        });
      });
    }) as unknown as typeof fetch;
    const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn, inject: () => undefined, now: () => t, volunteer: bridgeVolunteerGate(() => true) });
    b.setNetwork(true, 'cellular');
    b.setOwnGroup(KEY_A);
    const poll = b.poll(OWN_RT, true);
    await jest.advanceTimersByTimeAsync(ownPollDeadlineMs() + 1_000);
    await poll;
    expect(aborted).toBe(true);
    t += 10_000;
    void b.poll(OWN_RT, true);
    expect(gets).toBe(2);
    await jest.advanceTimersByTimeAsync(ownPollDeadlineMs() + 1_000);
  });
});
