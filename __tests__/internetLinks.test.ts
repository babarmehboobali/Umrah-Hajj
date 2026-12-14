/** v11.5.0 public internet links: Nostr phone-direct + Worker status-driven networks (fake sockets, fake fetch). */
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { meshBridgeUrl: 'https://bridge.test', meshBridgeKey: 'test-key' } } } }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined), AFTER_FIRST_UNLOCK: 0 }));
import { randomBytes } from 'crypto';
import { LINKS_CONFIG } from '@/config/links';
import { linksBridgeConfigFor } from '@/config/bridge';
import { ALL_ON_INTEROP_FLAGS, ALL_OFF_INTEROP_FLAGS, withNetwork, parseInteropFlags, type InteropFlags } from '@/interop/flags';
import {
  InternetLinksService,
  acceptNostrEvent,
  buildPublicNote,
  internetNetAvailable,
  parseLinkStatus,
  useInternetLinkStore,
} from '@/interop/internetLinks';
import { finalizeEvent, getPublicKey, textNote, type WsLike } from '@/interop/nostr/nip01';

const SEC = '1'.repeat(63) + '2';
const OTHER = randomBytes(32).toString('hex');

class FakeWs implements WsLike {
  static all: FakeWs[] = [];
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(public url: string) {
    FakeWs.all.push(this);
    setTimeout(() => this.onopen?.(), 0);
  }
  send(d: string) {
    const m = JSON.parse(d);
    this.sent.push(m);
    if (m[0] === 'EVENT') setTimeout(() => this.onmessage?.({ data: JSON.stringify(['OK', m[1].id, true, '']) }), 0);
  }
  close() {
    setTimeout(() => this.onclose?.(), 0);
  }
  deliver(e: unknown) {
    this.onmessage?.({ data: JSON.stringify(['EVENT', 'pub', e]) });
  }
}

const tick = () => new Promise((r) => setTimeout(r, 5));
// H2: the shipped default is OFF; these tests run with the networks switched on by the user.
const flagsOn = (): InteropFlags => parseInteropFlags(ALL_ON_INTEROP_FLAGS);

function mkFetch(status: unknown, calls: { url: string; init?: RequestInit }[]) {
  return (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes('/v1/links/status')) return { ok: true, json: async () => status } as Response;
    if (url.includes('/v1/links/inbox')) return { ok: true, json: async () => ({ ok: true, messages: [], cursor: 0 }) } as Response;
    return { ok: true, json: async () => ({ ok: true, status: 'sent' }) } as Response;
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  FakeWs.all = [];
  useInternetLinkStore.setState({ nostrRelaysOpen: 0, nostrRx: 0, nostrTx: 0, workerLive: { telegram: false, matrix: false, deltachat: false, briar: false }, workerStatusAt: null, nick: null, messages: [] });
});

describe('pure helpers', () => {
  it('parses link status defensively', () => {
    expect(parseLinkStatus({ nets: { matrix: true, telegram: 'yes' } })).toEqual({ telegram: false, matrix: true, deltachat: false, briar: false });
    expect(parseLinkStatus(null).matrix).toBe(false);
    expect(parseLinkStatus({ nets: [] }).matrix).toBe(false);
  });
  it('availability: Nostr needs an open relay, Worker nets need status=live', () => {
    const live = { telegram: false, matrix: false, deltachat: false, briar: false };
    expect(internetNetAvailable('nostr', { nostrRelaysOpen: 0, workerLive: live })).toBe(false);
    expect(internetNetAvailable('nostr', { nostrRelaysOpen: 1, workerLive: live })).toBe(true);
    expect(internetNetAvailable('matrix', { nostrRelaysOpen: 3, workerLive: live })).toBe(false);
    expect(internetNetAvailable('matrix', { nostrRelaysOpen: 0, workerLive: { ...live, matrix: true } })).toBe(true);
  });
  it('public notes are standard kind-1 with our hashtag; only foreign, tagged kind-1 notes are accepted', () => {
    const ev = buildPublicNote('salam', SEC, 1_700_000_000_000);
    expect(ev.kind).toBe(1);
    expect(ev.tags).toEqual([['t', LINKS_CONFIG.nostrHashtag], ['client', LINKS_CONFIG.clientName]]);
    expect(acceptNostrEvent(ev, getPublicKey(SEC))).toBeNull(); // own echo
    expect(acceptNostrEvent(ev, getPublicKey(OTHER))).toBe('salam');
    const untagged = finalizeEvent(textNote('spam', 1), OTHER);
    expect(acceptNostrEvent(untagged, getPublicKey(SEC))).toBeNull();
    const dm = finalizeEvent({ kind: 4, created_at: 1, tags: [['t', LINKS_CONFIG.nostrHashtag]], content: 'x' }, OTHER);
    expect(acceptNostrEvent(dm, getPublicKey(SEC))).toBeNull();
    const bidi = finalizeEvent(textNote('\u202Ehi\u200B', 1, [['t', LINKS_CONFIG.nostrHashtag.toUpperCase()]]), OTHER);
    expect(acceptNostrEvent(bidi, getPublicKey(SEC))).toBe('hi');
  });
});

describe('InternetLinksService', () => {
  it('connects to every configured relay with the hashtag filter and feeds inbound notes', async () => {
    const svc = new InternetLinksService({ connect: (u) => new FakeWs(u), loadKey: async () => SEC, fetchFn: mkFetch({ nets: {} }, []) });
    await svc.apply(flagsOn());
    await tick();
    expect(FakeWs.all.map((w) => w.url)).toEqual([...LINKS_CONFIG.nostrRelays]);
    expect(useInternetLinkStore.getState().nostrRelaysOpen).toBe(LINKS_CONFIG.nostrRelays.length);
    const req = FakeWs.all[0]!.sent.find((m) => (m as unknown[])[0] === 'REQ') as [string, string, Record<string, unknown>];
    expect(req[2]).toMatchObject({ kinds: [1], '#t': [LINKS_CONFIG.nostrHashtag] });
    const foreign = buildPublicNote('hello from Amethyst', OTHER, Date.now());
    FakeWs.all[0]!.deliver(foreign);
    FakeWs.all[1]!.deliver(foreign); // same note via a second relay → shown once
    const ms = useInternetLinkStore.getState().messages;
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ net: 'nostr', text: 'hello from Amethyst', mine: false });
    svc.stop();
  });

  it('posts ONLY the typed public text (anonymous nick, no profile data) and never to a Worker net that is not live', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const svc = new InternetLinksService({ connect: (u) => new FakeWs(u), loadKey: async () => SEC, fetchFn: mkFetch({ nets: { matrix: false } }, calls) });
    await svc.apply(flagsOn());
    await tick();
    const n = await svc.postPublic('At Gate 79');
    expect(n).toBe(1);
    const evs = FakeWs.all.flatMap((w) => w.sent.filter((m) => (m as unknown[])[0] === 'EVENT')) as [string, { content: string; tags: string[][] }][];
    expect(evs).toHaveLength(LINKS_CONFIG.nostrRelays.length);
    expect(evs[0]![1].content).toBe('At Gate 79');
    expect(calls.some((c) => c.url.includes('/send'))).toBe(false);
    svc.stop();
  });

  it('sends to a Worker net only when status says live, to the public mirror', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    // H1: /v1/links is held with the mesh bridge; this exercises the client as it runs once the owner lifts the hold.
    const svc = new InternetLinksService({ connect: (u) => new FakeWs(u), loadKey: async () => SEC, fetchFn: mkFetch({ nets: { matrix: true } }, calls), bridgeConfig: () => linksBridgeConfigFor(false) });
    await svc.apply(flagsOn());
    await tick();
    await svc.refreshStatus();
    expect(useInternetLinkStore.getState().workerLive.matrix).toBe(true);
    const n = await svc.postPublic('salam');
    expect(n).toBe(2);
    const send = calls.find((c) => c.url === 'https://bridge.test/v1/links/matrix/send');
    expect(send).toBeDefined();
    const body = JSON.parse(String(send!.init!.body));
    expect(body).toMatchObject({ net: 'matrix', mirror: 'public', kind: 'text', text: 'salam' });
    expect((send!.init!.headers as Record<string, string>)['x-umb-sig']).toMatch(/^[0-9a-f]{64}$/);
    svc.stop();
  });

  it('does nothing when the master switch / Nostr switch is off, or the family policy forbids it', async () => {
    const off = new InternetLinksService({ connect: (u) => new FakeWs(u), loadKey: async () => SEC, fetchFn: mkFetch({ nets: {} }, []) });
    await off.apply(parseInteropFlags(ALL_OFF_INTEROP_FLAGS));
    const noNostr = new InternetLinksService({ connect: (u) => new FakeWs(u), loadKey: async () => SEC, fetchFn: mkFetch({ nets: {} }, []) });
    await noNostr.apply(withNetwork(flagsOn(), 'nostr', false));
    const kid = new InternetLinksService({ connect: (u) => new FakeWs(u), loadKey: async () => SEC, allowed: () => false, fetchFn: mkFetch({ nets: {} }, []) });
    await kid.apply(flagsOn());
    await tick();
    expect(FakeWs.all).toHaveLength(0);
    expect(await kid.postPublic('x')).toBe(0);
    off.stop();
    noNostr.stop();
    kid.stop();
  });

  it('closes relays when Nostr is switched off or the app goes to the background', async () => {
    const svc = new InternetLinksService({ connect: (u) => new FakeWs(u), loadKey: async () => SEC, fetchFn: mkFetch({ nets: {} }, []) });
    await svc.apply(flagsOn());
    await tick();
    expect(useInternetLinkStore.getState().nostrRelaysOpen).toBeGreaterThan(0);
    svc.setForeground(false);
    await tick();
    expect(useInternetLinkStore.getState().nostrRelaysOpen).toBe(0);
    svc.setForeground(true);
    await tick();
    expect(useInternetLinkStore.getState().nostrRelaysOpen).toBe(LINKS_CONFIG.nostrRelays.length);
    await svc.apply(withNetwork(flagsOn(), 'nostr', false));
    await tick();
    expect(useInternetLinkStore.getState().nostrRelaysOpen).toBe(0);
    svc.stop();
  });
});
