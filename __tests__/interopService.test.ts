/** v11.3.1-interop: BitChat service wiring (native link + our mesh hook) with a mocked native profile. */
import { BitchatService, useBitchatLinkStore } from '@/interop/bitchatService';
import { BitchatAdapter } from '@/interop/bitchat/adapter';
import { identityFromSeeds } from '@/interop/bitchat/identity';
import { DEFAULT_INTEROP_FLAGS, ALL_OFF_INTEROP_FLAGS, withNetwork, type InteropFlags } from '@/interop/flags';
import { BITCHAT_PROFILE, nipbeProfile, type ForeignBleLink } from '@/interop/nativeLink';

const NOW = 1_780_000_000_000;
const seed = (n: number) => new Uint8Array(32).fill(n);
const on: InteropFlags = { ...withNetwork(ALL_OFF_INTEROP_FLAGS as InteropFlags, 'bitchat', true), enabled: true };

function mkLink(available = true) {
  const written: Uint8Array[] = [];
  let onFrame: ((peer: string, raw: Uint8Array) => void) | null = null;
  const link: ForeignBleLink & { written: Uint8Array[]; feed: (raw: Uint8Array) => void; started: number; stopped: number } = {
    available,
    written,
    started: 0,
    stopped: 0,
    feed: (raw) => onFrame?.('AA:BB', raw),
    async start(profile, cb) {
      expect(profile).toBe(BITCHAT_PROFILE);
      onFrame = cb;
      link.started++;
      return { ok: true };
    },
    async write(_id, raw) {
      written.push(raw);
      return 1;
    },
    async stop() {
      link.stopped++;
      onFrame = null;
    },
    async status() {
      return { supported: true, profiles: [{ id: 'bitchat', advertising: true, scanning: true, server: true, subscribers: 1, clients: 0, rx: 0, tx: 0, lastError: null }] };
    },
  };
  return link;
}

function mkMesh() {
  const sent: object[] = [];
  let handler: ((b: unknown, now: number) => void) | null = null;
  return {
    sent,
    get handler() {
      return handler;
    },
    async sendInterop(b: object) {
      sent.push(b);
      return 1;
    },
    setInteropHandler(fn: ((b: unknown, now: number) => void) | null) {
      handler = fn;
    },
  };
}

const mkService = (link: ReturnType<typeof mkLink>, mesh: ReturnType<typeof mkMesh>, memberId = 1001) =>
  // B3.3 item 12: carriage for strangers asks the volunteer gate per packet; these tests run with it open.
  new BitchatService({ link, mesh, memberId: () => memberId, loadIdentity: async () => identityFromSeeds(seed(memberId % 250), seed(9)), now: () => NOW, carryAllowed: () => true });

describe('BitchatService', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useBitchatLinkStore.setState({ running: false, error: null, messages: [], status: null, nick: null, peerIdHex: null });
  });
  afterEach(() => jest.useRealTimers());

  it('stays completely inert with default (OFF) flags or without native support', async () => {
    const link = mkLink();
    const mesh = mkMesh();
    const s = mkService(link, mesh);
    await s.apply(ALL_OFF_INTEROP_FLAGS as InteropFlags);
    expect(link.started).toBe(0);
    expect(mesh.handler).toBeNull();
    const noNative = mkLink(false);
    await mkService(noNative, mesh).apply(on);
    expect(noNative.started).toBe(0);
  });

  it('starts the profile, announces, and stops + detaches the mesh hook when switched off', async () => {
    const link = mkLink();
    const mesh = mkMesh();
    const s = mkService(link, mesh);
    await s.apply(on);
    expect(link.started).toBe(1);
    expect(s.running).toBe(true);
    expect(mesh.handler).not.toBeNull();
    expect(link.written.length).toBeGreaterThan(0); // immediate announce
    const before = link.written.length;
    jest.advanceTimersByTime(30_000);
    expect(link.written.length).toBeGreaterThan(before);
    await s.apply({ ...on, enabled: false });
    expect(link.stopped).toBe(1);
    expect(s.running).toBe(false);
    expect(mesh.handler).toBeNull();
    expect(useBitchatLinkStore.getState().running).toBe(false);
  });

  it('radio → UI + tunnel on our mesh; far gateway tunnel → original bytes onto its BitChat radio', async () => {
    const alice = new BitchatAdapter(identityFromSeeds(seed(1), seed(2)), undefined, (n) => new Uint8Array(n).fill(3));
    const linkA = mkLink();
    const meshA = mkMesh();
    const gwA = mkService(linkA, meshA, 1001);
    await gwA.apply(on);
    for (const f of alice.buildAnnounce('alice', NOW)) linkA.feed(f);
    const msg = alice.buildPublicMessage('salaam from BitChat', NOW)!;
    for (const f of msg.frames) linkA.feed(f);
    const ui = useBitchatLinkStore.getState().messages;
    expect(ui[0]?.text).toBe('salaam from BitChat');
    expect(ui[0]?.verified).toBe(true);
    const tunnels = meshA.sent.filter((b) => (b as { k?: string }).k === 'ftun');
    expect(tunnels.length).toBeGreaterThanOrEqual(1);

    const linkB = mkLink();
    const meshB = mkMesh();
    const gwB = mkService(linkB, meshB, 2002);
    await gwB.apply(on);
    const announceCount = linkB.written.length;
    for (const t of tunnels) meshB.handler!(t, NOW);
    expect(linkB.written.length).toBeGreaterThan(announceCount);
  });

  it('postPublic writes to the radio and tunnels; refuses when inactive', async () => {
    const link = mkLink();
    const mesh = mkMesh();
    const s = mkService(link, mesh);
    expect(await s.postPublic('hi')).toBe(false);
    await s.apply(on);
    const n = link.written.length;
    expect(await s.postPublic('hello nearby')).toBe(true);
    expect(link.written.length).toBeGreaterThan(n);
    expect(mesh.sent.some((b) => (b as { k?: string }).k === 'ftun')).toBe(true);
    expect(useBitchatLinkStore.getState().messages[0]?.mine).toBe(true);
  });

  it('H3: a post that reached no radio link and no tunnel is not shown as posted', async () => {
    const link = mkLink();
    const mesh = mkMesh();
    const s = mkService(link, mesh);
    await s.apply(on);
    useBitchatLinkStore.setState({ messages: [] });
    link.write = async () => 0;
    mesh.sendInterop = async (b: object) => { mesh.sent.push(b); return 0; };
    expect(await s.postPublic('nobody hears this')).toBe(false);
    expect(useBitchatLinkStore.getState().messages.some((m) => m.mine && m.text === 'nobody hears this')).toBe(false);
  });

  it('builds the NIP-BE profile with a 16-byte service-data device id', () => {
    const p = nipbeProfile(new Uint8Array(16).fill(1));
    expect(p.mode).toBe('read_queue');
    expect(p.roleByServiceData).toBe(true);
    expect(Buffer.from(p.serviceDataBase64!, 'base64').length).toBe(16);
  });
});
