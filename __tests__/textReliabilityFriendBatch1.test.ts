/**
 * Text reliability batch 1 (private friend lane, deterministic, host only). The two-phone fake radio and phone
 * harness are copied unchanged from __tests__/friendDirectChat1171.test.ts, plus a per-radio `transport` ('nearby' or 'lan_udp').
 * Production logic: real nearbyFriends / service / stores per phone; only the radio is simulated.
 */
jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return {
    getRandomBytes: jest.fn((n: number) => new Uint8Array(crypto.randomBytes(n))),
    getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(crypto.randomBytes(n))),
    digestStringAsync: jest.fn(async () => 'abc'),
    randomUUID: crypto.randomUUID,
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  };
});

type Hooks = { keyBase64: string; onLinkUp?: () => void; onBody: (raw: unknown, senderId: number, hops: number, frameId: string, transport?: string, nativeToken?: string) => void } | null;

const queue: (() => void)[] = [];
let inRange = true;
let receiptStorageUnavailable = false;

class FakeRadio {
  courierSubmissions: object[] = [];
  async sendFriendCarry(body: object) {
    this.courierSubmissions.push(body);
    return {links:0,frameId:'courier-empty',senderId:this.nid};
  }
  running = true;
  bridgeOnline = false;
  bridged: Record<string, unknown>[] = [];
  isFriendBridgeUsable() {
    return this.bridgeOnline;
  }
  async sendFriendBridge(body: object) {
    this.bridged.push({ ...body });
    return true;
  }
  publicChannel: Hooks = null;
  peers: FakeRadio[] = [];
  sent: Record<string, unknown>[] = [];
  scopedSent: {wire: Record<string, unknown>; requestId?: string}[] = [];
  routes = new Map<FakeRadio,{token:string;binding:string}>();
  dropScoped = false;
  nativeMedia?: (body: object, token: string) => void;
  holdNextProof?: Promise<void>;
  delayNextProofDelivery?: Promise<void>;
  hasNearbyAttachmentCandidate() { return this.routes.size > 0; }
  async sendNearbyAttachmentSeek(body: (binding: string) => object | null, target?: string): Promise<boolean> {
    const path = [...this.routes.values()].find(route => !target || route.token === target);
    const packet = path && body(path.binding);
    return !!path && !!packet && this.sendOnNearbyConnection(packet,path.token,path.binding,true);
  }
  hasLiveNearbyToken(token: string): boolean {
    return this.running && inRange && [...this.routes].some(([peer,path]) => peer.running && path.token === token);
  }
  async getNearbyBinding(token: string): Promise<string | null> {
    return this.hasLiveNearbyToken(token) ? [...this.routes.values()].find(path => path.token === token)?.binding ?? null : null;
  }
  async sendOnNearbyConnection(body: object, token: string, binding: string, _media = false,
      continuation?: {requestId: string; receiptSignature: string}, stillAuthorized?:()=>boolean): Promise<boolean> {
    const peer = [...this.routes].find(([p,path]) => p.running && path.token === token && path.binding === binding)?.[0];
    if (!peer || !this.hasLiveNearbyToken(token) || stillAuthorized?.()===false) return false;
    const wire = JSON.parse(JSON.stringify(body)) as Record<string,unknown>;
    this.scopedSent.push({wire,requestId:continuation?.requestId});
    const reverse = peer.routes.get(this);
    if (_media && wire.fdl === 1 && this.delayNextProofDelivery) {
      const awaitingDelivery = this.delayNextProofDelivery;
      this.delayNextProofDelivery = undefined;
      await awaitingDelivery;
    }
    if (!this.dropScoped && reverse) {
      if (_media && peer.nativeMedia) queue.push(() => peer.nativeMedia?.(wire,reverse.token));
      else queue.push(() => peer.publicChannel?.onBody(wire,this.nid,1,'direct','nearby',reverse.token));
    }
    if (_media && wire.fdl === 1 && this.holdNextProof) {
      const handedOff = this.holdNextProof;
      this.holdNextProof = undefined;
      await handedOff;
    }
    return true;
  }
  /** When set, sendPublic delivers the frame but only returns once this resolves (slow native send). */
  gate: Promise<void> | null = null;
  transport: 'nearby' | 'lan_udp' = 'nearby';
  constructor(public nid: number) {}
  getNearbySenderId() {
    return this.nid;
  }
  isRunning() {
    return this.running;
  }
  setPublicChannel(ch: Hooks) {
    this.publicChannel = ch;
  }
  getRadioLinkCount() {
    return inRange ? this.peers.length : 0;
  }
  async sendPublic(body: object) {
    if (!this.publicChannel || !this.running) return null;
    const wire = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
    this.sent.push(wire);
    let links = 0;
    if (inRange) {
      for (const p of this.peers) {
        if (!p.running) continue;
        links++;
        const from = this.nid;
        queue.push(() => p.publicChannel?.onBody(JSON.parse(JSON.stringify(wire)), from, 1, `f${Math.random()}`, this.transport, this.transport === 'nearby' ? p.routes.get(this)?.token : undefined));
      }
    }
    if (this.gate) await this.gate;
    return { links, frameId: 'f', senderId: this.nid };
  }
}

async function pump(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setImmediate(r));
    while (queue.length) queue.shift()!();
  }
}

interface Phone {
  radio: FakeRadio;
  app: any;
  people: any;
  friends: any;
  chat: any;
  nf: typeof import('@/features/nearby/nearbyFriends');
  svc: typeof import('@/features/nearby/peopleNearbyService');
  persistedChatSnapshot: () => Promise<string | null>;
  setTextStorageUnavailable: (unavailable: boolean) => void;
  stop: () => void;
  signingKey: () => string | null;
}

async function makePhone(nid: number, name: string, memberId: number, roomOn: boolean, disk?: Map<string,string>, nativeMedia = false, verifyPersistedReceipt = false, consentMeshStrict = false): Promise<Phone> {
  const radio = new FakeRadio(nid);
  let phone!: Phone;
  jest.isolateModules(() => {
    jest.doMock('@/features/consentMesh/flags', () => ({
      consentMeshEnabled: consentMeshStrict, consentMeshNearbyAuth: consentMeshStrict, consentMeshRelayEnabled: false,
    }));
    if (disk) {
      jest.doMock('@react-native-async-storage/async-storage', () => ({
        getItem: async (key: string) => disk.get('legacy-' + key) ?? null,
        setItem: async (key: string, value: string) => { disk.set('legacy-' + key, value); },
        removeItem: async (key: string) => { disk.delete('legacy-' + key); },
      }));
      jest.doMock('expo-secure-store', () => ({
        getItemAsync: async (key: string) => disk.get('device-' + key) ?? null,
        setItemAsync: async (key: string, value: string) => { disk.set('device-' + key, value); },
        deleteItemAsync: async (key: string) => { disk.delete('device-' + key); },
        AFTER_FIRST_UNLOCK: 1,
      }));
      jest.doMock('@/store/secureKv', () => ({
        secureStorageStatus: () => ({ mode: 'encrypted' }),
        secureGetItem: async (key: string) => disk.get(key) ?? null,
        secureSetItem: async (key: string, value: string) => { disk.set(key, value); },
        secureRemoveItem: async (key: string) => { disk.delete(key); },
        secureGetEncryptedItem: async (key: string) => disk.get(key) ?? null,
        secureSetEncryptedItem: async (key: string, value: string) => { disk.set(key, value); },
        secureRemoveEncryptedItem: async (key: string) => { disk.delete(key); },
      }));
    }
    if (!disk) jest.doMock('@react-native-async-storage/async-storage', () =>
      require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
    jest.doMock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: radio, isMeshHeadless: () => false, SOLO_GROUP_PREFIX: 'solo:' }));
    // This radio fixture uses in-memory snapshots. The independent persistence suite
    // exercises the actual encrypted-read boundary and atomic store update.
    jest.doMock('@/features/nearby/useFriendChatStore', () => {
      const module = jest.requireActual('@/features/nearby/useFriendChatStore');
      return { ...module, hasDurableFriendDelivery: async (id: string) =>
        !receiptStorageUnavailable && (verifyPersistedReceipt
          ? await module.hasDurableFriendDelivery(id)
          : module.useFriendChatStore.getState().seen[id] !== undefined) };
    });
    const app = require('@/store/useAppStore').useAppStore;
    const people = require('@/features/nearby/usePeopleNearbyStore').usePeopleNearbyStore;
    const friends = require('@/store/useFriendsStore').useFriendsStore;
    const chat = require('@/features/nearby/useFriendChatStore').useFriendChatStore;
    jest.doMock('@modules/umrah-p2p-bridge', () => ({
      UmrahP2PBridge: { isAvailable: () => nativeMedia, supportsNearbyFile: () => false },
    }));
    const nf = require('@/features/nearby/nearbyFriends');
    if (nativeMedia) {
      radio.nativeMedia = nf.handleNativeAttachmentBody;
    }
    const svc = require('@/features/nearby/peopleNearbyService');
    const {persistStateStorage} = require('@/store/persistStorage');
    const identity = (require('@/engines/ProfileIdentity') as typeof import('../src/engines/ProfileIdentity')).profileIdentity;
    phone = { signingKey: () => identity.publicKeyHex(), radio, app, people, friends, chat, nf, svc,
      persistedChatSnapshot: () => persistStateStorage.getItem(chat.persist.getOptions().name),
      setTextStorageUnavailable: unavailable => { receiptStorageUnavailable = unavailable; }, stop: () => {} };
  });
  await phone.people.persist.rehydrate();
  await phone.app.persist.rehydrate();
  if (disk) { await phone.chat.persist.rehydrate(); await phone.friends.persist.rehydrate(); }
  phone.app.setState({ profile: { ...phone.app.getState().profile, memberId, displayName: name } });
  phone.people.getState().setVisible(roomOn);
  phone.stop = phone.svc.startPeopleNearby();
  alive.push(phone);
  return phone;
}

/** "Restart" the app: memory-only state is gone, persisted state survives, and the anonymous Nearby id rotates. */
function restart(p: Phone, newNid: number) {
  const st = p.chat.getState();
  const kept = p.chat.persist.getOptions().partialize(st);
  p.chat.setState({ requested: {}, myReqIds: {}, requesterNearbyId: {}, requesterRid: {}, requesterAt: {}, outbox: {}, pendingAcks: {}, nearbyToUser: {}, ...kept });
  p.radio.nid = newNid;
}

function link(a: Phone, b: Phone) {
  a.radio.peers.push(b.radio);
  b.radio.peers.push(a.radio);
}

async function befriend(a: Phone, b: Phone) {
  // A taps "Add" on B in People nearby; B accepts in Requests.
  const res = await a.nf.sendNearbyFriendRequest(b.radio.nid);
  expect(res).toEqual({ ok: true, links: 1 });
  await pump();
  const incoming = b.friends.getState().requests.find((r: any) => r.direction === 'incoming');
  expect(incoming).toBeTruthy();
  expect(b.friends.getState().acceptRequest(incoming.userId)).toBeTruthy();
  await b.nf.sendNearbyFriendAck(incoming.userId);
  await pump();
}

const textsOf = (p: Phone, userId: string) => (p.chat.getState().chats[userId] ?? []).filter((m: any) => !m.sys && !m.mine).map((m: any) => m.text);
const alive: Phone[] = [];
const scheduled = new Set<ReturnType<typeof setTimeout>>();
const realTimeout = globalThis.setTimeout;
let timeoutSpy: ReturnType<typeof jest.spyOn>;
afterEach(async () => {
  while (alive.length) alive.pop()!.stop();
  await new Promise<void>(resolve => setImmediate(resolve));
  for (const timer of scheduled) clearTimeout(timer);
  scheduled.clear();
  timeoutSpy.mockRestore();
});

beforeEach(() => {
  timeoutSpy = jest.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: (...values: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    const timer = realTimeout(() => {
      scheduled.delete(timer);
      callback(...args);
    }, delay);
    scheduled.add(timer);
    return timer;
  }) as typeof setTimeout);
  queue.length = 0;
  inRange = true;
  receiptStorageUnavailable = false;
});

// ------------------------------------------------------------------------------------------------------------------
// Text reliability batch 1 (private friend lane). Stages recorded per message id, in ms after the link returned:
//   wake        the sender's queue selected the queued text again (an fdm send attempt after the link returned)
//   transmitted that attempt was handed to a usable link (links > 0 on the fake radio)
//   persisted   the recipient's durable store holds the text (seen[id])
//   receipt     the recipient handed the matching sealed receipt (fdr, same id) to a usable link
//   delivered   the sender applied it: outbox item gone and the bubble shows 'delivered'
// The first stage not reached within the budget fails the test with its name.
// ------------------------------------------------------------------------------------------------------------------
const FSTAGES = ['wake', 'transmitted', 'persisted', 'receipt', 'delivered'] as const;
type FStage = typeof FSTAGES[number];

function recordSends(p: Phone, log: { fdm?: string; fdr?: string; links: number; at: number }[]) {
  const send = p.radio.sendPublic.bind(p.radio);
  p.radio.sendPublic = async (body: object) => {
    const res = await send(body);
    const w = body as Record<string, unknown>;
    if (w.fdm === 1 || w.fdr === 1) log.push({ fdm: w.fdm === 1 ? String(w.id) : undefined, fdr: w.fdr === 1 ? String(w.id) : undefined, links: res?.links ?? 0, at: Date.now() });
    return res;
  };
}

class Clock {
  spy: jest.SpyInstance;
  constructor(public wall = Date.now()) {
    this.spy = jest.spyOn(Date, 'now').mockImplementation(() => this.wall);
  }
  restore() { this.spy.mockRestore(); }
}

async function settle() {
  await new Promise(resolve => realTimeout(resolve, 0));
  await pump();
  await new Promise(resolve => realTimeout(resolve, 0));
  await pump();
}

async function driveFriend(a: Phone, b: Phone, clock: Clock, id: string, linkAt: number, aLog: { fdm?: string; links: number; at: number }[],
    bLog: { fdr?: string; links: number; at: number }[], horizonMs: number, tickPhaseMs = 5_000): Promise<Partial<Record<FStage, number>>> {
  const at: Partial<Record<FStage, number>> = {};
  const to = a.friends.getState().friends[0].userId;
  for (let t = Math.ceil((clock.wall - linkAt) / 250) * 250; t <= horizonMs; t += 250) {
    clock.wall = linkAt + t;
    if (t > 0 && t % tickPhaseMs === 0) {
      // The 5 s Nearby service tick on both phones (non-forced, due items only).
      await a.nf.flushFriendOutbox(clock.wall);
      await b.nf.flushFriendOutbox(clock.wall);
    }
    await settle();
    const rel = (x: number) => x - linkAt;
    const attempt = aLog.find(s => s.fdm === id && s.at >= linkAt);
    if (at.wake === undefined && attempt) at.wake = rel(attempt.at);
    const carried = aLog.find(s => s.fdm === id && s.at >= linkAt && s.links > 0);
    if (at.transmitted === undefined && carried) at.transmitted = rel(carried.at);
    if (at.persisted === undefined && b.chat.getState().seen[id] !== undefined) at.persisted = Math.max(0, t);
    const receipt = bLog.find(s => s.fdr === id && s.links > 0);
    if (at.receipt === undefined && receipt) at.receipt = rel(receipt.at);
    const mine = (a.chat.getState().chats[to] ?? []).find((m: any) => m.id === id);
    if (at.delivered === undefined && mine?.st === 'delivered' && !a.chat.getState().outbox[id]) at.delivered = Math.max(0, t);
    if (at.delivered !== undefined) break;
  }
  return at;
}

function expectFriendStagesWithin(at: Partial<Record<FStage, number>>, budgetMs: number) {
  for (const stage of FSTAGES) {
    const t = at[stage];
    if (t === undefined || t > budgetMs) {
      throw new Error(`first missing stage: ${stage} — not reached within ${budgetMs} ms after the link returned ` +
        `(reached at ${t === undefined ? 'never within the horizon' : `${t} ms`}); timeline ${JSON.stringify(at)}`);
    }
  }
}

async function friendsWithQueuedText(nid: number, text: string, triesTarget: number) {
  const a = await makePhone(nid, 'Sender', nid + 1000, true, new Map());
  const b = await makePhone(nid + 1, 'Receiver', nid + 1001, true, new Map());
  link(a, b);
  await befriend(a, b);
  const to = a.friends.getState().friends[0].userId;
  const aLog: { fdm?: string; fdr?: string; links: number; at: number }[] = [];
  const bLog: { fdm?: string; fdr?: string; links: number; at: number }[] = [];
  recordSends(a, aLog);
  recordSends(b, bLog);
  const clock = new Clock();
  inRange = false;
  expect(await a.nf.sendFriendDm(to, text)).toMatchObject({ ok: true, queued: true, links: 0 });
  await settle();
  const id = Object.keys(a.chat.getState().outbox)[0]!;
  // The outage: the 5 s tick keeps retrying the due text with zero links (each retry doubles the back-off).
  while (a.chat.getState().outbox[id].tries < triesTarget) {
    clock.wall = a.chat.getState().outbox[id].nextAt + 1;
    await a.nf.flushFriendOutbox(clock.wall);
    await settle();
  }
  return { a, b, to, id, clock, aLog, bLog };
}

describe('private friend text, link returns', () => {
  it('control: link up at send, every stage completes at once (validates the harness)', async () => {
    const a = await makePhone(7301, 'Sender', 8301, true, new Map());
    const b = await makePhone(7302, 'Receiver', 8302, true, new Map());
    link(a, b);
    await befriend(a, b);
    const aLog: any[] = [], bLog: any[] = [];
    recordSends(a, aLog);
    recordSends(b, bLog);
    const clock = new Clock();
    try {
      const linkAt = clock.wall;
      await a.nf.sendFriendDm(a.friends.getState().friends[0].userId, 'live link');
      const id = aLog[0].fdm as string;
      const at = await driveFriend(a, b, clock, id, linkAt, aLog, bLog, 5_000);
      expectFriendStagesWithin(at, 500);
    } finally { clock.restore(); }
  });

  it('(a) native link wake while a periodic flush is still submitting this text with zero links', async () => {
    const { a, b, id, clock, aLog, bLog } = await friendsWithQueuedText(7311, 'in-flight flush text', 3);
    try {
      let release!: () => void;
      a.radio.gate = new Promise<void>(resolve => { release = resolve; });
      clock.wall = a.chat.getState().outbox[id].nextAt + 1;
      const active = a.nf.flushFriendOutbox(clock.wall); // the tick hands the text to a dead link and blocks
      await settle();
      const linkAt = clock.wall + 300;
      clock.wall = linkAt;
      inRange = true;
      await a.nf.flushFriendOutbox(clock.wall, true); // onLinkUp's forced flush (latched: the tick is still running)
      await b.nf.flushFriendOutbox(clock.wall, true);
      a.radio.gate = null;
      release();
      await active;
      const at = await driveFriend(a, b, clock, id, linkAt, aLog, bLog, 60_000);
      expectFriendStagesWithin(at, 2_000);
    } finally { clock.restore(); }
  });

  // Fixed (F-b): a receipt that reached no link does not hold the next one back (RECEIPT_MIN_GAP_MS), so the sender's
  // link-wake resend is answered at once. The recipient's own link-wake replay keeps RECEIPT_FORCE_GAP_MS (15 s).
  it('(b) link drops while the receipt is sent and returns inside the receipt cooldown', async () => {
    const a = await makePhone(7321, 'Sender', 8321, true, new Map());
    const b = await makePhone(7322, 'Receiver', 8322, true, new Map());
    link(a, b);
    await befriend(a, b);
    const to = a.friends.getState().friends[0].userId;
    const aLog: any[] = [], bLog: any[] = [];
    recordSends(a, aLog);
    // The recipient stores the text, then the link drops just as its receipt goes out.
    const bSend = b.radio.sendPublic.bind(b.radio);
    let dropReceipts = true;
    b.radio.sendPublic = async (body: object) => {
      const w = body as Record<string, unknown>;
      if (dropReceipts && w.fdr === 1) { inRange = false; const r = await bSend(body); inRange = true; bLog.push({ fdr: String(w.id), links: r?.links ?? 0, at: Date.now() }); return r; }
      const r = await bSend(body);
      if (w.fdr === 1) bLog.push({ fdr: String(w.id), links: r?.links ?? 0, at: Date.now() });
      return r;
    };
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'receipt lost in the drop');
      await settle();
      const id = aLog[0].fdm as string;
      expect(b.chat.getState().seen[id]).toBeDefined();
      expect(bLog).toEqual([expect.objectContaining({ fdr: id, links: 0 })]);
      dropReceipts = false;
      // The link returns 1 s later: both phones get their native link wake (forced flush).
      const linkAt = clock.wall + 1_000;
      clock.wall = linkAt;
      await a.nf.flushFriendOutbox(clock.wall, true);
      await b.nf.flushFriendOutbox(clock.wall, true);
      const at = await driveFriend(a, b, clock, id, linkAt, aLog, bLog, 60_000);
      // The text was persisted before the drop, so 'persisted' is reached at 0 by construction.
      expectFriendStagesWithin(at, 2_000);
    } finally { clock.restore(); }
  });

  it('(b2) link returns right after a zero-link tick (native wake inside the back-off)', async () => {
    const { a, b, id, clock, aLog, bLog } = await friendsWithQueuedText(7331, 'just missed by the tick', 4);
    try {
      const linkAt = clock.wall + 1_000;
      clock.wall = linkAt;
      inRange = true;
      await a.nf.flushFriendOutbox(clock.wall, true);
      await b.nf.flushFriendOutbox(clock.wall, true);
      const at = await driveFriend(a, b, clock, id, linkAt, aLog, bLog, 60_000);
      expectFriendStagesWithin(at, 2_000);
    } finally { clock.restore(); }
  });

  // Fixed in Hajj (F-c1): flushOnFriendHeard ported from RoamMesh; an authenticated DM over LAN wakes the outbox.
  it('(c1) cold reconnect over Wi-Fi/LAN after a long outage: the friend\'s authenticated text arrives over lan_udp', async () => {
    const { a, b, id, clock, aLog, bLog } = await friendsWithQueuedText(7341, 'queued during the long outage', 8);
    try {
      expect(a.chat.getState().outbox[id].nextAt - clock.wall).toBeGreaterThanOrEqual(200_000);
      // LAN restoration: no native 'connected' event exists for UDP, so no onLinkUp. The old Nearby route is gone.
      a.radio.routes.clear(); b.radio.routes.clear();
      a.radio.transport = 'lan_udp'; b.radio.transport = 'lan_udp';
      const linkAt = clock.wall + 1_000;
      clock.wall = linkAt;
      inRange = true;
      await b.nf.sendFriendDm(b.friends.getState().friends[0].userId, 'I am back on Wi-Fi');
      await settle();
      expect(textsOf(a, a.friends.getState().friends[0].userId)).toContain('I am back on Wi-Fi');
      const at = await driveFriend(a, b, clock, id, linkAt, aLog, bLog, 400_000);
      expectFriendStagesWithin(at, 6_000);
    } finally { clock.restore(); }
  });

  // OPEN (design decision): an anonymous presence ping cannot authenticate anything, so whether it may force a resend
  // of the sealed text is for the owner to decide. Known-failing guard documenting today's back-off wait.
  // Stage 1 (2026-12-07, work/astra-final-integration/stage-groupack/c1b-R2.md): measured failure "first missing stage:
  // wake" (delivered on the back-off schedule, about 215-240 s here, at most the 5 min retry cap). Not a regression and
  // not lost. Owner-facing: making an anonymous ping force resends would let any nearby device trigger resend bursts.
  it.failing('(c1b) cold reconnect over Wi-Fi/LAN after a long outage: only the friend\'s presence ping arrives over lan_udp', async () => {
    const { a, b, id, clock, aLog, bLog } = await friendsWithQueuedText(7351, 'queued during the long outage', 8);
    try {
      a.radio.routes.clear(); b.radio.routes.clear();
      a.radio.transport = 'lan_udp'; b.radio.transport = 'lan_udp';
      const linkAt = clock.wall + 1_000;
      clock.wall = linkAt;
      inRange = true;
      expect(await b.svc.sendPresence(true)).toBe(true);
      await settle();
      const at = await driveFriend(a, b, clock, id, linkAt, aLog, bLog, 400_000);
      expectFriendStagesWithin(at, 6_000);
    } finally { clock.restore(); }
  });

  // Fixed (F-c2): a link wake while isRunning() is false is latched and runs on the first flush after the radio runs.
  it('(c2) cold reconnect through a radio restart: the link wake lands while the controller is not running', async () => {
    const { a, b, id, clock, aLog, bLog } = await friendsWithQueuedText(7361, 'queued across a radio restart', 6);
    try {
      const linkAt = clock.wall + 1_000;
      clock.wall = linkAt;
      inRange = true;
      a.radio.running = false; // stop() of the old session; start() of the new one has not finished
      await a.nf.flushFriendOutbox(clock.wall, true); // onLinkUp's delayed forced flush
      clock.wall += 500;
      a.radio.running = true; // the new session runs; Wi-Fi/LAN needs no new 'connected' event
      const at = await driveFriend(a, b, clock, id, linkAt, aLog, bLog, 400_000);
      expectFriendStagesWithin(at, 6_000);
    } finally { clock.restore(); }
  });
});

// ------------------------------------------------------------------------------------------------------------------
// Batch 1b guards for the fixes above: the anti-flood gaps still hold for receipts that reached a link, a latched wake
// fires once, only an authenticated friend frame wakes the outbox, and a duplicate never shows a second row.
// ------------------------------------------------------------------------------------------------------------------
describe('private friend text, batch 1b guards', () => {
  function captureWire(p: Phone, kind: 'fdm' | 'fdr', into: Record<string, unknown>[]) {
    const send = p.radio.sendPublic.bind(p.radio);
    p.radio.sendPublic = async (body: object) => {
      if ((body as Record<string, unknown>)[kind] === 1) into.push(JSON.parse(JSON.stringify(body)));
      return send(body);
    };
  }

  it('a receipt that reached a link is still rate-limited (3 s duplicate gap, 15 s link-wake gap); one row only', async () => {
    const a = await makePhone(7401, 'Sender', 8401, true, new Map());
    const b = await makePhone(7402, 'Receiver', 8402, true, new Map());
    link(a, b);
    await befriend(a, b);
    const to = a.friends.getState().friends[0].userId;
    const dms: Record<string, unknown>[] = [];
    captureWire(a, 'fdm', dms);
    const bLog: any[] = [];
    recordSends(b, bLog);
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'receipt reaches the link');
      await settle();
      const id = String(dms[0]!.id);
      expect(bLog.filter(s => s.fdr === id)).toEqual([expect.objectContaining({ links: 1 })]);
      const replayDm = async () => {
        b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, `dup${clock.wall}`, 'nearby');
        await settle();
      };
      clock.wall += 1_000;
      await replayDm(); // duplicate inside RECEIPT_MIN_GAP_MS: no second receipt
      expect(bLog.filter(s => s.fdr === id)).toHaveLength(1);
      clock.wall += 1_000;
      await b.nf.flushFriendOutbox(clock.wall, true); // link wake inside RECEIPT_FORCE_GAP_MS: no replay
      await settle();
      expect(bLog.filter(s => s.fdr === id)).toHaveLength(1);
      clock.wall += 2_000;
      await replayDm(); // after the 3 s gap a duplicate is answered again (the first receipt may have been lost)
      expect(bLog.filter(s => s.fdr === id)).toHaveLength(2);
      expect(textsOf(b, b.friends.getState().friends[0].userId)).toEqual(['receipt reaches the link']);
    } finally { clock.restore(); }
  });

  it('a receipt that reached no link is answered at once on the sender\'s resend, then rate-limited again', async () => {
    const a = await makePhone(7411, 'Sender', 8411, true, new Map());
    const b = await makePhone(7412, 'Receiver', 8412, true, new Map());
    link(a, b);
    await befriend(a, b);
    const to = a.friends.getState().friends[0].userId;
    const dms: Record<string, unknown>[] = [];
    captureWire(a, 'fdm', dms);
    const bLog: { fdr?: string; links: number; at: number }[] = [];
    const bSend = b.radio.sendPublic.bind(b.radio);
    let drop = true;
    b.radio.sendPublic = async (body: object) => {
      const w = body as Record<string, unknown>;
      if (w.fdr !== 1) return bSend(body);
      if (drop) inRange = false;
      const r = await bSend(body);
      if (drop) inRange = true;
      bLog.push({ fdr: String(w.id), links: r?.links ?? 0, at: Date.now() });
      return r;
    };
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'first receipt lost');
      await settle();
      const id = String(dms[0]!.id);
      expect(bLog).toEqual([expect.objectContaining({ fdr: id, links: 0 })]);
      drop = false;
      clock.wall += 1_000;
      await b.nf.flushFriendOutbox(clock.wall, true); // the recipient's own link wake keeps the 15 s replay gap
      await settle();
      expect(bLog.filter(s => s.fdr === id)).toHaveLength(1);
      await a.nf.flushFriendOutbox(clock.wall, true); // the sender's link wake re-sends the text: answered at once
      await settle();
      expect(bLog.filter(s => s.fdr === id).map(s => s.links)).toEqual([0, 1]);
      expect((a.chat.getState().chats[to] ?? []).find((m: any) => m.id === id)?.st).toBe('delivered');
      clock.wall += 1_000;
      b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, 'dup', 'nearby');
      await settle(); // that receipt reached a link: the 3 s duplicate gap applies again
      await b.nf.flushFriendOutbox(clock.wall, true); // and so does the 15 s link-wake gap
      await settle();
      expect(bLog.filter(s => s.fdr === id)).toHaveLength(2);
      expect(textsOf(b, b.friends.getState().friends[0].userId)).toEqual(['first receipt lost']);
    } finally { clock.restore(); }
  });

  it('a link wake latched while the radio was stopped forces one flush only, and nothing while still stopped', async () => {
    const { a, id, clock, aLog } = await friendsWithQueuedText(7421, 'latched once', 6);
    try {
      a.radio.running = false;
      await a.nf.flushFriendOutbox(clock.wall, true);
      clock.wall += 5_000;
      await a.nf.flushFriendOutbox(clock.wall); // still stopped: nothing is sent, the wake stays latched
      await settle();
      const before = aLog.filter(s => s.fdm === id).length;
      a.radio.running = true;
      clock.wall += 5_000;
      await a.nf.flushFriendOutbox(clock.wall); // first tick after the radio runs: the latched wake forces this flush
      await settle();
      expect(aLog.filter(s => s.fdm === id)).toHaveLength(before + 1);
      clock.wall += 5_000;
      await a.nf.flushFriendOutbox(clock.wall); // the next tick is an ordinary one: the item is inside its back-off
      await settle();
      expect(aLog.filter(s => s.fdm === id)).toHaveLength(before + 1);
    } finally { clock.restore(); }
  });

  it('a DM that does not authenticate as the friend does not wake the outbox; a genuine one is limited to once per 5 s', async () => {
    const { a, b, id, clock, aLog } = await friendsWithQueuedText(7431, 'only a genuine frame wakes', 8);
    try {
      a.radio.routes.clear(); b.radio.routes.clear();
      a.radio.transport = 'lan_udp'; b.radio.transport = 'lan_udp';
      const bDms: Record<string, unknown>[] = [];
      const bSend = b.radio.sendPublic.bind(b.radio);
      b.radio.sendPublic = async (body: object) => { // capture b's frame without delivering it
        if ((body as Record<string, unknown>).fdm === 1) { bDms.push(JSON.parse(JSON.stringify(body))); return { links: 1, frameId: 'f', senderId: b.radio.nid }; }
        return bSend(body);
      };
      clock.wall += 1_000;
      await b.nf.sendFriendDm(b.friends.getState().friends[0].userId, 'hello again');
      const forged = { ...bDms[0]!, from: 'HUR-ZZZZ-ZZZZ', fm: 9999 };
      const before = aLog.filter(s => s.fdm === id).length;
      a.radio.publicChannel?.onBody(forged, b.radio.nid, 1, 'forged', 'lan_udp');
      await settle();
      expect(aLog.filter(s => s.fdm === id)).toHaveLength(before);
      const to = a.friends.getState().friends[0].userId;
      expect(a.nf.flushOnFriendHeard(to, clock.wall)).toBe(true);
      await settle();
      expect(aLog.filter(s => s.fdm === id)).toHaveLength(before + 1);
      // Still undelivered (b does not answer): a burst of frames from the friend does not resend every time.
      a.chat.getState().updateOutbox(id, { nextAt: clock.wall + 60_000 });
      expect(a.nf.flushOnFriendHeard(to, clock.wall + 1_000)).toBe(false);
      expect(a.nf.flushOnFriendHeard(to, clock.wall + 6_000)).toBe(true);
    } finally { clock.restore(); }
  });
});
