/**
 * Text reliability batch 1 (private friend lane, deterministic, host only). The two-phone fake radio and phone
 * harness are copied unchanged from __tests__/friendDirectChat1171.test.ts, plus a per-radio `transport` ('nearby' or 'lan_udp').
 * Production logic: real nearbyFriends / service / stores per phone; only the radio is simulated.
 *
 * Text reliability gate (owner corrections M1/M2, 2026-12-07): this file is a copy of that harness plus the gate
 * regressions below it.
 */
import { assertOwnStorageModules, phoneStorageModules } from './helpers/phoneIsolation';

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
  /** Gate tests: a frame counted on a usable link but lost in the air (never delivered). */
  loseInAir?: (wire: Record<string, unknown>) => boolean;
  /** Gate tests: a frame for which this radio has no usable link (counted as 0 links, never delivered). */
  noLinkFor?: (wire: Record<string, unknown>) => boolean;
  /** Gate tests: the next receipt send is delivered as usual but only returns once this resolves (send in flight). */
  holdReceiptOnce?: Promise<void>;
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
    if (inRange && !this.noLinkFor?.(wire)) {
      for (const p of this.peers) {
        if (!p.running) continue;
        links++;
        if (this.loseInAir?.(wire)) continue;
        const from = this.nid;
        queue.push(() => p.publicChannel?.onBody(JSON.parse(JSON.stringify(wire)), from, 1, `f${Math.random()}`, this.transport, this.transport === 'nearby' ? p.routes.get(this)?.token : undefined));
      }
    }
    if (this.gate) await this.gate;
    if (wire.fdr === 1 && this.holdReceiptOnce) { const held = this.holdReceiptOnce; this.holdReceiptOnce = undefined; await held; }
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
  /** A4: resolves once this phone finished loading its signing identity (started by the radio at start-up). */
  identityLoaded: () => Promise<unknown>;
  dk: any;
  storageMode: () => string;
}

async function makePhone(nid: number, name: string, memberId: number, roomOn: boolean, disk?: Map<string,string>, nativeMedia = false, verifyPersistedReceipt = false, consentMeshStrict = false, encryptedStorageFails = false): Promise<Phone> {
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
      // Gate T8: this phone's SQLCipher store cannot be opened (real secureKv, failing opener).
      if (encryptedStorageFails) jest.doMock('@/store/secureKv', () => {
        const kv = jest.requireActual('@/store/secureKv');
        kv.__setSecureDbOpener(async () => { throw new Error('sqlcipher missing: encrypted storage unavailable on this phone'); });
        return kv;
      });
      else jest.doMock('@/store/secureKv', () => ({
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
    const kvModule = require('@/store/secureKv');
    assertOwnStorageModules(`phone ${nid}`, phoneStorageModules()); // A4 harness guard: no storage shared between phones
    const dk = require('@/engines/DirectKeys').directKeys;
    phone = { dk, storageMode: () => kvModule.secureStorageStatus().mode, signingKey: () => identity.publicKeyHex(), identityLoaded: () => identity.ensure().catch(() => undefined), radio, app, people, friends, chat, nf, svc,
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

// ==================================================================================================================
// TEXT RELIABILITY GATE, owner corrections M1 and M2 (2026-12-07), private friend lane. Harness above: copied from
// __tests__/textReliabilityFriendBatch1.test.ts with three additions: Phone.dk (this phone's DirectKeys), a radio
// that can lose a frame in the air after counting its link (`loseInAir`) or hold one receipt send in flight
// (`holdReceiptOnce`), and a phone whose encrypted storage cannot open (real secureKv, failing SQLCipher opener).
// Required regressions T1-T8 and the verifier probes C4-P1/C4-F1, C5-P3 and C5-P4. Tests marked [guard] already pass
// before the change and must keep passing; every other test shows a behaviour that was missing before the change.
// ==================================================================================================================
const CHAT_KEY = 'hajj-friend-chat-v1';
const FRIENDS_KEY = 'umrah-friends-store-v10_2';
type SendLog = { fdm?: string; fdr?: string; links: number; at: number }[];

/** A disk whose encrypted reads or writes of chosen keys fail (SQLite busy / write error). */
class FlakyDisk extends Map<string, string> {
  failWrite: (k: string) => boolean = () => false;
  failRead: (k: string) => boolean = () => false;
  set(k: string, v: string): this { if (this.failWrite?.(k)) throw new Error('encrypted store write failed'); return super.set(k, v); }
  get(k: string): string | undefined { if (this.failRead?.(k)) throw new Error('SQLITE_BUSY: transient encrypted read failure'); return super.get(k); }
}
const diskState = (d: Map<string, string>, k = CHAT_KEY) => { const raw = Map.prototype.get.call(d, k) as string | undefined; return raw ? JSON.parse(raw).state : null; };
const statusOf = (p: Phone, to: string, id: string) => (p.chat.getState().chats[to] ?? []).find((m: any) => m.id === id)?.st;
const receivedRows = (p: Phone) => textsOf(p, p.friends.getState().friends[0].userId);

function captureWire(p: Phone, kind: 'fdm' | 'fdr', into: Record<string, unknown>[]) {
  const send = p.radio.sendPublic.bind(p.radio);
  p.radio.sendPublic = async (body: object) => {
    if ((body as Record<string, unknown>)[kind] === 1) into.push(JSON.parse(JSON.stringify(body)));
    return send(body);
  };
}
async function pairOf(nid: number, aDisk: Map<string, string> = new Map(), bDisk: Map<string, string> = new Map(), bVerify = false) {
  const a = await makePhone(nid, 'Sender', nid + 1000, true, aDisk);
  const b = await makePhone(nid + 1, 'Receiver', nid + 1001, true, bDisk, false, bVerify);
  link(a, b);
  await befriend(a, b);
  return { a, b, to: a.friends.getState().friends[0].userId as string };
}
async function restartPhone(old: Phone, peer: Phone, nid: number, name: string, memberId: number, disk: Map<string, string>, verify = false): Promise<Phone> {
  old.stop();
  old.radio.running = false;
  peer.radio.peers = peer.radio.peers.filter(r => r !== old.radio);
  const idx = alive.indexOf(old);
  if (idx >= 0) alive.splice(idx, 1);
  const fresh = await makePhone(nid, name, memberId, true, disk, false, verify);
  link(peer, fresh);
  return fresh;
}
/** The sender re-sends the queued text (its link-wake flush) and both phones settle. */
async function senderResend(a: Phone, clock: Clock) {
  await a.nf.flushFriendOutbox(clock.wall, true);
  await settle();
}

describe('M1 private: only a successful transport submission starts the 3 s receipt gap', () => {
  it('M1-a (C4-P1) [T6] a rejected receipt transmission does not suppress the answer to the sender resend 1 s later', async () => {
    const { a, b, to } = await pairOf(6101);
    const aLog: SendLog = []; recordSends(a, aLog);
    const bLog: SendLog = [];
    const bSend = b.radio.sendPublic.bind(b.radio);
    let reject = true;
    b.radio.sendPublic = async (body: object) => {
      const w = body as Record<string, unknown>;
      if (w.fdr === 1 && reject) { reject = false; bLog.push({ fdr: String(w.id), links: -1, at: Date.now() }); throw new Error('native broadcast rejected'); }
      const r = await bSend(body);
      if (w.fdr === 1) bLog.push({ fdr: String(w.id), links: r?.links ?? 0, at: Date.now() });
      return r;
    };
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'receipt transmission rejected');
      await settle();
      const id = aLog.find(s => s.fdm)!.fdm as string;
      expect(b.chat.getState().seen[id]).toBeDefined();
      expect(bLog).toEqual([expect.objectContaining({ fdr: id, links: -1 })]); // nothing left the phone
      expect(b.chat.getState().pendingReceipts[id]?.sentAt).toBeUndefined(); // not recorded as submitted
      clock.wall += 1_000;
      await senderResend(a, clock);
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
      expect(statusOf(a, to, id)).toBe('delivered');
      expect(receivedRows(b)).toEqual(['receipt transmission rejected']);
    } finally { clock.restore(); }
  });

  it('M1-b (C4-F1) [T6] a receipt that returned before sealing (no frame left the phone) does not suppress the answer 1 s later', async () => {
    const { a, b, to } = await pairOf(6111);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bLog: SendLog = []; recordSends(b, bLog);
    const seal = b.dk.seal.bind(b.dk);
    let failOnce = true;
    b.dk.seal = (text: string, ...rest: unknown[]) => {
      if (failOnce && a.chat.getState().outbox[text]) { failOnce = false; return null; }
      return seal(text, ...rest);
    };
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'seal unavailable for the first receipt');
      await settle();
      const id = String(dms[0]!.id);
      expect(failOnce).toBe(false);
      expect(b.chat.getState().seen[id]).toBeDefined();
      expect(bLog.filter(s => s.fdr === id)).toEqual([]); // nothing was handed to any transport
      clock.wall += 1_000;
      await senderResend(a, clock);
      expect(bLog.filter(s => s.fdr === id)).toEqual([expect.objectContaining({ links: 1 })]);
      expect(statusOf(a, to, id)).toBe('delivered');
      expect(receivedRows(b)).toEqual(['seal unavailable for the first receipt']);
    } finally { clock.restore(); }
  });

  it('M1-c (C4-F2) [guard] [T6] a receipt that reached a link still spaces duplicates (3 s) and link-wake replays (15 s)', async () => {
    const { a, b, to } = await pairOf(6121);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bLog: SendLog = []; recordSends(b, bLog);
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'flood guard');
      await settle();
      const id = String(dms[0]!.id);
      for (let i = 0; i < 5; i++) {
        clock.wall += 400;
        b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, `dup${i}`, 'nearby');
        await settle();
        await b.nf.flushFriendOutbox(clock.wall, true);
        await settle();
      }
      expect(bLog.filter(s => s.fdr === id)).toHaveLength(1);
      expect(receivedRows(b)).toEqual(['flood guard']);
    } finally { clock.restore(); }
  });
});

describe('T1 private: crash before and after receipt-state persistence', () => {
  it('T1-a [guard] crash BEFORE persistence (encrypted chat write failed): after restart the resend is stored once and confirmed', async () => {
    const bDisk = new FlakyDisk();
    let failing = false;
    bDisk.failWrite = k => failing && k === CHAT_KEY;
    const { a, b, to } = await pairOf(6201, new Map(), bDisk, true);
    const key = b.signingKey();
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bLog: SendLog = []; recordSends(b, bLog);
    const clock = new Clock();
    try {
      failing = true;
      await a.nf.sendFriendDm(to, 'lost before the snapshot');
      await settle();
      const id = String(dms[0]!.id);
      expect(diskState(bDisk)?.seen?.[id]).toBeUndefined();
      expect(diskState(bDisk)?.pendingReceipts?.[id]).toBeUndefined();
      expect(bLog.filter(s => s.fdr === id)).toEqual([]);
      expect(statusOf(a, to, id)).not.toBe('delivered');
      const b2 = await restartPhone(b, a, 6203, 'Receiver', 7202, bDisk, true);
      failing = false;
      // A4: the restarted phone loads its identity asynchronously (marker check before use); wait for that load, then
      // require the very same key (a rejected or replaced identity still fails here).
      await b2.identityLoaded();
      expect(b2.signingKey()).toBe(key); // identity continuity
      for (let i = 0; i < 12 && statusOf(a, to, id) !== 'delivered'; i++) {
        clock.wall += 5_000;
        await a.nf.flushFriendOutbox(clock.wall, i === 0);
        await b2.nf.flushFriendOutbox(clock.wall);
        await settle();
      }
      expect(statusOf(a, to, id)).toBe('delivered');
      expect(receivedRows(b2)).toEqual(['lost before the snapshot']);
      expect(diskState(bDisk).seen[id]).toEqual(expect.any(Number));
    } finally { clock.restore(); }
  });

  it('T1-b (C5-P3) crash AFTER persistence: a submitted receipt keeps its 3 s gap across the restart (delayed duplicate)', async () => {
    const bDisk = new Map<string, string>();
    const { a, b, to } = await pairOf(6211, new Map(), bDisk);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bLog: SendLog = []; recordSends(b, bLog);
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'receipt reached a link');
      await settle();
      const id = String(dms[0]!.id);
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
      expect(statusOf(a, to, id)).toBe('delivered');
      // M2: the submission is recorded on the persisted (encrypted) receipt row.
      expect(diskState(bDisk).pendingReceipts[id]).toMatchObject({ id, sentAt: expect.any(Number) });
      const b2 = await restartPhone(b, a, 6213, 'Receiver', 7212, bDisk);
      const b2Log: SendLog = []; recordSends(b2, b2Log);
      clock.wall += 1_000; // inside RECEIPT_MIN_GAP_MS of the submitted receipt
      b2.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, 'delayed-dup', 'nearby');
      await settle();
      expect(b2Log.filter(s => s.fdr === id)).toHaveLength(0);
      expect(receivedRows(b2)).toEqual(['receipt reached a link']);
      clock.wall += 3_000; // outside the gap: a later duplicate is answered again (the receipt may have been lost)
      b2.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, 'later-dup', 'nearby');
      await settle();
      expect(b2Log.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
      expect(receivedRows(b2)).toEqual(['receipt reached a link']);
    } finally { clock.restore(); }
  });
});

describe('T2 private: crash after transport submission but before confirmation', () => {
  it('T2-a recipient: the receipt reached a link but was lost, then the phone crashed; submission is a separate persisted state and the restarted phone still delivers it once', async () => {
    const bDisk = new Map<string, string>();
    const { a, b, to } = await pairOf(6301, new Map(), bDisk);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bLog: SendLog = []; recordSends(b, bLog);
    b.radio.loseInAir = w => w.fdr === 1;
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'receipt lost in the air');
      await settle();
      const id = String(dms[0]!.id);
      expect(bLog.filter(s => s.fdr === id)).toEqual([expect.objectContaining({ links: 1 })]);
      expect(statusOf(a, to, id)).toBe('sent'); // transport submission of the text only: never Delivered early
      expect(a.chat.getState().outbox[id]).toBeDefined();
      const saved = diskState(bDisk);
      expect(saved.seen[id]).toEqual(expect.any(Number)); // recipient persistence
      expect(saved.pendingReceipts[id]).toMatchObject({ id, sentAt: expect.any(Number) }); // receipt submission, still owed
      const b2 = await restartPhone(b, a, 6303, 'Receiver', 7302, bDisk);
      expect(b2.chat.getState().pendingReceipts[id]).toBeDefined();
      const b2Log: SendLog = []; recordSends(b2, b2Log);
      clock.wall += 16_000; // past RECEIPT_FORCE_GAP_MS: the restarted phone's link wake replays the owed receipt
      await b2.nf.flushFriendOutbox(clock.wall, true);
      await settle();
      expect(b2Log.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
      expect(statusOf(a, to, id)).toBe('delivered');
      expect(a.chat.getState().outbox[id]).toBeUndefined();
      expect(receivedRows(b2)).toEqual(['receipt lost in the air']);
    } finally { clock.restore(); }
  });

  it('T2-b [guard] sender: crash after the text was handed to a link, before the receipt: restart keeps it queued as sent, then Delivered once', async () => {
    const aDisk = new Map<string, string>();
    const { a, b, to } = await pairOf(6311, aDisk);
    const key = a.signingKey();
    const aLog: SendLog = []; recordSends(a, aLog);
    b.radio.loseInAir = w => w.fdr === 1;
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'sender crashes before the receipt');
      await settle();
      const id = aLog.find(s => s.fdm)!.fdm as string;
      expect(statusOf(a, to, id)).toBe('sent');
      expect(diskState(aDisk).outbox[id]).toBeDefined();
      const a2 = await restartPhone(a, b, 6313, 'Sender', 7311, aDisk);
      b.radio.loseInAir = undefined;
      // A4: the restarted phone loads its identity asynchronously (marker check before use); wait for that load, then
      // require the very same key (a rejected or replaced identity still fails here).
      await a2.identityLoaded();
      expect(a2.signingKey()).toBe(key);
      expect(a2.chat.getState().outbox[id]).toBeDefined();
      expect(statusOf(a2, to, id)).toBe('sent');
      clock.wall += 3_000;
      await senderResend(a2, clock);
      for (let i = 0; i < 4 && statusOf(a2, to, id) !== 'delivered'; i++) {
        clock.wall += 5_000; await a2.nf.flushFriendOutbox(clock.wall); await b.nf.flushFriendOutbox(clock.wall); await settle();
      }
      expect(statusOf(a2, to, id)).toBe('delivered');
      expect(a2.chat.getState().outbox[id]).toBeUndefined();
      expect(receivedRows(b)).toEqual(['sender crashes before the receipt']);
    } finally { clock.restore(); }
  });
});

describe('T3 private: restart with a pending receipt and no available connection', () => {
  it('T3 [guard] the owed receipt is kept on disk, never counted as submitted while no link exists, nothing is fabricated, and it is sent when a link appears', async () => {
    const bDisk = new Map<string, string>();
    const { a, b, to } = await pairOf(6401, new Map(), bDisk);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bSend = b.radio.sendPublic.bind(b.radio);
    b.radio.sendPublic = async (body: object) => {
      if ((body as Record<string, unknown>).fdr !== 1) return bSend(body);
      inRange = false; const r = await bSend(body); inRange = true; return r;
    };
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'owed across a restart');
      await settle();
      const id = String(dms[0]!.id);
      expect(diskState(bDisk).pendingReceipts[id]).toBeDefined();
      expect(diskState(bDisk).pendingReceipts[id].sentAt).toBeUndefined();
      expect(statusOf(a, to, id)).toBe('sent');
      inRange = false;
      const b2 = await restartPhone(b, a, 6403, 'Receiver', 7402, bDisk);
      const b2Log: SendLog = []; recordSends(b2, b2Log);
      for (let i = 0; i < 12; i++) { // one minute with no connection
        clock.wall += 5_000;
        await b2.nf.flushFriendOutbox(clock.wall);
        await a.nf.flushFriendOutbox(clock.wall);
        await settle();
      }
      expect(b2Log.filter(s => s.links > 0)).toEqual([]);
      expect(b2.chat.getState().pendingReceipts[id]).toBeDefined();
      expect(diskState(bDisk).pendingReceipts[id].sentAt).toBeUndefined(); // zero-link attempts are not submissions
      expect(statusOf(a, to, id)).toBe('sent'); // never fabricated
      expect(a.chat.getState().outbox[id]).toBeDefined();
      inRange = true;
      clock.wall += 1_000;
      await b2.nf.flushFriendOutbox(clock.wall, true);
      await a.nf.flushFriendOutbox(clock.wall, true);
      await settle();
      for (let i = 0; i < 4 && statusOf(a, to, id) !== 'delivered'; i++) {
        clock.wall += 5_000; await a.nf.flushFriendOutbox(clock.wall); await b2.nf.flushFriendOutbox(clock.wall); await settle();
      }
      expect(statusOf(a, to, id)).toBe('delivered');
      expect(b2Log.filter(s => s.fdr === id && s.links > 0).length).toBeLessThanOrEqual(2);
      expect(receivedRows(b2)).toEqual(['owed across a restart']);
    } finally { clock.restore(); }
  });
});

describe('T4 private: sender resend during the 15 s replay interval', () => {
  it('T4 [guard] a resend inside the 3 s gap is not answered, a resend after it is answered once, and the link-wake replay stays at 15 s', async () => {
    const { a, b, to } = await pairOf(6501);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bLog: SendLog = []; recordSends(b, bLog);
    b.radio.loseInAir = w => w.fdr === 1; // the first receipt reaches the link and is lost
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'resend inside the replay interval');
      await settle();
      const id = String(dms[0]!.id);
      const receipts = () => bLog.filter(s => s.fdr === id && s.links > 0).length;
      expect(receipts()).toBe(1);
      clock.wall += 1_000; await senderResend(a, clock); // inside 3 s
      expect(receipts()).toBe(1);
      clock.wall += 1_000; await b.nf.flushFriendOutbox(clock.wall, true); await settle(); // recipient link wake inside 15 s
      expect(receipts()).toBe(1);
      b.radio.loseInAir = undefined;
      clock.wall += 3_000; await senderResend(a, clock); // 5 s: outside 3 s, inside 15 s
      expect(receipts()).toBe(2);
      expect(statusOf(a, to, id)).toBe('delivered');
      for (let i = 0; i < 5; i++) { // repeated copies and wakes after Delivered: no flood
        clock.wall += 500;
        b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, `late${i}`, 'nearby');
        await settle();
        await b.nf.flushFriendOutbox(clock.wall, true);
        await settle();
      }
      expect(receipts()).toBe(2);
      expect(receivedRows(b)).toEqual(['resend inside the replay interval']);
    } finally { clock.restore(); }
  });
});

describe('T5 private: link restoration during an active outbox flush', () => {
  it('T5 a receipt replay still in flight on a dead link does not suppress the answer to the sender\'s link-wake resend', async () => {
    const { a, b, to } = await pairOf(6601);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bLog: SendLog = []; recordSends(b, bLog);
    let deadForReceipts = true;
    b.radio.noLinkFor = w => deadForReceipts && w.fdr === 1;
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'link returns mid-flush');
      await settle();
      const id = String(dms[0]!.id);
      expect(bLog.filter(s => s.fdr === id)).toEqual([expect.objectContaining({ links: 0 })]);
      // The recipient's periodic flush replays the owed receipt on a dead link and is still in flight ...
      let release!: () => void;
      b.radio.holdReceiptOnce = new Promise<void>(resolve => { release = resolve; });
      clock.wall += 21_000;
      const active = b.nf.flushFriendOutbox(clock.wall);
      await settle();
      // ... when the link returns: both phones get the native link wake, the sender re-sends the queued text.
      deadForReceipts = false;
      clock.wall += 300;
      await b.nf.flushFriendOutbox(clock.wall, true);
      await senderResend(a, clock);
      expect(statusOf(a, to, id)).toBe('delivered');
      expect(a.chat.getState().outbox[id]).toBeUndefined();
      release();
      await active;
      await settle();
      expect(receivedRows(b)).toEqual(['link returns mid-flush']);
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
    } finally { clock.restore(); }
  });
});

describe('T6 private: duplicate or delayed authenticated frames', () => {
  it('T6 (C4-F3) [guard] a delayed copy and a replayed receipt: one row, no state regression, no false receipt for another id', async () => {
    const { a, b, to } = await pairOf(6701);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const fdrs: Record<string, unknown>[] = []; captureWire(b, 'fdr', fdrs);
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'first copy');
      await settle();
      const id = String(dms[0]!.id);
      expect(statusOf(a, to, id)).toBe('delivered');
      clock.wall += 600_000;
      b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, 'late', 'nearby');
      a.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(fdrs[0])), b.radio.nid, 1, 'late-r', 'nearby');
      await settle();
      expect(receivedRows(b)).toEqual(['first copy']);
      expect((a.chat.getState().chats[to] ?? []).filter((m: any) => m.mine && !m.sys)).toHaveLength(1);
      expect(statusOf(a, to, id)).toBe('delivered');
      inRange = false;
      await a.nf.sendFriendDm(to, 'never received');
      await settle();
      const id2 = Object.keys(a.chat.getState().outbox)[0]!;
      inRange = true;
      a.radio.publicChannel?.onBody({ ...JSON.parse(JSON.stringify(fdrs[0])), id: id2 }, b.radio.nid, 1, 'forged-id', 'nearby');
      await settle();
      expect(statusOf(a, to, id2)).not.toBe('delivered');
      expect(a.chat.getState().outbox[id2]).toBeDefined();
    } finally { clock.restore(); }
  });
});

describe('C3/C5 private: storage failures at the recipient and at restart', () => {
  it('C3 [guard] no receipt while the encrypted chat write fails; a later legitimate resend is stored once and confirmed', async () => {
    const bDisk = new FlakyDisk();
    let failing = false;
    bDisk.failWrite = k => failing && k === CHAT_KEY;
    const { a, b, to } = await pairOf(6801, new Map(), bDisk, true);
    const aLog: SendLog = []; recordSends(a, aLog);
    const bLog: SendLog = []; recordSends(b, bLog);
    const clock = new Clock();
    try {
      failing = true;
      await a.nf.sendFriendDm(to, 'disk write fails');
      await settle();
      const id = aLog.find(s => s.fdm)!.fdm as string;
      expect(bLog.filter(s => s.fdr === id)).toHaveLength(0);
      expect(statusOf(a, to, id)).not.toBe('delivered');
      failing = false;
      clock.wall += 4_000;
      await senderResend(a, clock);
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
      expect(statusOf(a, to, id)).toBe('delivered');
      expect(receivedRows(b)).toEqual(['disk write fails']);
      expect(diskState(bDisk).seen[id]).toEqual(expect.any(Number));
    } finally { clock.restore(); }
  });

  it('C5-P4 a transient encrypted read failure of the friends store at restart deletes neither queued texts nor owed receipts nor the stored friends', async () => {
    const aDisk = new FlakyDisk();
    const { a, b, to } = await pairOf(6811, aDisk);
    const clock = new Clock();
    try {
      inRange = false;
      await a.nf.sendFriendDm(to, 'queued before restart');
      await settle();
      const id = Object.keys(a.chat.getState().outbox)[0]!;
      // An owed receipt to the same friend, persisted with the queued text.
      a.chat.getState().setPendingReceipt('owed-1', { id: 'owed-1', userId: to, tries: 0, nextAt: clock.wall + 20_000, until: clock.wall + 86_400_000, lastAt: clock.wall });
      await settle();
      expect(diskState(aDisk).outbox[id]).toBeDefined();
      expect(diskState(aDisk).pendingReceipts['owed-1']).toBeDefined();
      let failFriends = true;
      aDisk.failRead = k => failFriends && k === FRIENDS_KEY;
      const a2 = await restartPhone(a, b, 6813, 'Sender', 7811, aDisk);
      clock.wall += 5_000;
      await a2.nf.flushFriendOutbox(clock.wall, true);
      await a2.nf.flushFriendOutbox(clock.wall + 30_000);
      await settle();
      expect(a2.chat.getState().outbox[id]).toBeDefined();
      expect(diskState(aDisk).outbox[id]).toBeDefined();
      expect(diskState(aDisk).pendingReceipts['owed-1']).toBeDefined();
      expect(diskState(aDisk, FRIENDS_KEY).friends).toHaveLength(1);
      failFriends = false;
      // The read recovers: the friends store loads and the queued text is still there to send.
      clock.wall += 60_000;
      await a2.nf.flushFriendOutbox(clock.wall);
      await settle();
      expect(a2.friends.getState().friends).toHaveLength(1);
      expect(a2.chat.getState().outbox[id]).toBeDefined();
    } finally { clock.restore(); }
  });
});

describe('T8 private: encrypted-storage failure without plaintext fallback', () => {
  it('T8 with no working encrypted storage the received text is never written in plaintext and no receipt (no Delivered) is issued', async () => {
    const a = await makePhone(6901, 'Sender', 7901, true, new Map());
    const bDisk = new Map<string, string>();
    // A4 r3 (owner decision 2026-12-07): a first install whose encrypted store is locked gets no identity at all, so the
    // receiver here is an existing installation: identity and private-message key created while its store worked, then
    // the store stopped opening (setup only; every T8 assertion below is unchanged).
    const locked0 = await makePhone(6902, 'Receiver', 7902, false, new Map(), false, true, false, true);
    await locked0.identityLoaded();
    expect(locked0.signingKey()).toBeNull();
    // A5 r6 (A5-D20-2, owner authorization 2026-12-08): with the encrypted store locked the restore journal cannot be
    // read, so the receiver's identity is not active at all (before r6 its marked identity still loaded while locked,
    // and it could accept a friend request in that state). Unsafe prior assumption: that the locked receiver can load
    // its identity and befriend. The friendship is now made while the receiver's store works; it then restarts locked.
    // Every T8 assertion below is unchanged. Original: decision/a4-original/.
    const b0 = await makePhone(6902, 'Receiver', 7902, true, bDisk, false, true, false, false);
    await b0.identityLoaded();
    await b0.dk.ensure();
    expect(b0.signingKey()).toBeTruthy();
    link(a, b0);
    await befriend(a, b0);
    for (const p of [locked0, b0]) { p.stop(); alive.splice(alive.indexOf(p), 1); }
    const b = await makePhone(6902, 'Receiver', 7902, true, bDisk, false, true, false, true);
    await b.identityLoaded();
    expect(b.signingKey()).toBeNull();
    link(a, b);
    expect(b.storageMode()).toBe('locked'); // P0-A / A2: locked, never a plaintext fallback
    const to = a.friends.getState().friends[0].userId;
    const aLog: SendLog = []; recordSends(a, aLog);
    const bLog: SendLog = []; recordSends(b, bLog);
    const clock = new Clock();
    const text = 'never kept in plaintext';
    try {
      await a.nf.sendFriendDm(to, text);
      await settle();
      const id = aLog.find(s => s.fdm)!.fdm as string;
      const plaintext = () => [...bDisk.entries()].filter(([k, v]) => k.startsWith('legacy-') && v.includes(text));
      for (let round = 0; round < 3; round++) {
        expect(bDisk.has('legacy-' + CHAT_KEY)).toBe(false);
        expect(plaintext()).toEqual([]);
        expect(bLog.filter(s => s.fdr === id)).toEqual([]);
        expect(statusOf(a, to, id)).not.toBe('delivered');
        expect(a.chat.getState().outbox[id]).toBeDefined();
        clock.wall += 20_000;
        await senderResend(a, clock); // the sender keeps re-sending: still nothing confirmed
        await b.nf.flushFriendOutbox(clock.wall, true);
        await settle();
      }
    } finally { clock.restore(); }
  });
});

describe('Z1/Z2 private: a receipt replay that reaches no link is not a transmission attempt (owner decision 2026-12-07)', () => {
  /** The receipt for the first DM reaches no link; `inRange` is then switched off for the receipt replays. */
  async function owedReceipt(nid: number) {
    const bDisk = new Map<string, string>();
    const { a, b, to } = await pairOf(nid, new Map(), bDisk);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bSend = b.radio.sendPublic.bind(b.radio);
    b.radio.sendPublic = async (body: object) => {
      if ((body as Record<string, unknown>).fdr !== 1) return bSend(body);
      const was = inRange; inRange = false; const r = await bSend(body); inRange = was; return r;
    };
    await a.nf.sendFriendDm(to, 'owed while no link exists');
    await settle();
    const id = String(dms[0]!.id);
    b.radio.sendPublic = bSend;
    return { a, b, to, id, bDisk };
  }

  it('Z1 zero-link replays leave tries and lastAt unchanged, stay pending on a bounded schedule, and the first replay that reaches a link is counted', async () => {
    const clock = new Clock();
    try {
      const { a, b, to, id, bDisk } = await owedReceipt(6461);
      const first = diskState(bDisk).pendingReceipts[id];
      expect(first).toMatchObject({ tries: 0 });
      expect(first.sentAt).toBeUndefined();
      const bLog: SendLog = []; recordSends(b, bLog);
      inRange = false;
      for (let i = 0; i < 24; i++) { // two minutes with no link, one service tick every 5 s
        clock.wall += 5_000;
        await b.nf.flushFriendOutbox(clock.wall);
        await settle();
      }
      const attempts = bLog.filter(s => s.fdr === id);
      expect(attempts.every(s => s.links === 0)).toBe(true);
      expect(attempts.length).toBeGreaterThanOrEqual(3); // the obligation stays pending and is retried
      expect(attempts.length).toBeLessThanOrEqual(7); // bounded: on its 20 s step, not on every tick
      const held = diskState(bDisk).pendingReceipts[id];
      expect(held.tries).toBe(0); // no successful transmission attempt
      expect(held.lastAt).toBe(first.lastAt);
      expect(held.until).toBe(first.until); // expiry protection unchanged
      expect(held.sentAt).toBeUndefined();
      expect(held.nextAt).toBeGreaterThan(clock.wall - 5_000);
      expect(held.nextAt).toBeLessThanOrEqual(clock.wall + 20_000);
      expect(statusOf(a, to, id)).toBe('sent'); // never fabricated
      inRange = true;
      for (let i = 0; i < 5 && !bLog.some(s => s.fdr === id && s.links > 0); i++) {
        clock.wall += 5_000;
        await b.nf.flushFriendOutbox(clock.wall);
        await settle();
      }
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
      const counted = b.chat.getState().pendingReceipts[id];
      if (counted) {
        expect(counted.tries).toBe(1);
        expect(counted.lastAt).toBeGreaterThan(first.lastAt);
        expect(counted.sentAt).toBeDefined();
      }
      expect(statusOf(a, to, id)).toBe('delivered');
    } finally { inRange = true; clock.restore(); }
  });

  it('Z2 a receipt that never reaches a link is still dropped when it expires (24 h), never earlier', async () => {
    const clock = new Clock();
    try {
      const { b, id, bDisk } = await owedReceipt(6471);
      const first = diskState(bDisk).pendingReceipts[id];
      inRange = false;
      clock.wall = first.until - 1_000;
      await b.nf.flushFriendOutbox(clock.wall);
      await settle();
      expect(b.chat.getState().pendingReceipts[id]).toBeDefined();
      expect(b.chat.getState().pendingReceipts[id].tries).toBe(0);
      clock.wall = first.until + 1_000;
      await b.nf.flushFriendOutbox(clock.wall);
      await settle();
      expect(b.chat.getState().pendingReceipts[id]).toBeUndefined();
    } finally { inRange = true; clock.restore(); }
  });

  // Review r1 O3: only "no link reached" is not an attempt. A replay that returns before any transport is tried (scope or
  // key mismatch, no durable copy) keeps backing off as before, so it does not jump the replay queue every 20 s for 24 h.
  it('O3 a replay held back by a scope mismatch (no transport tried) backs off: tries and lastAt advance, the receipt stays pending until it expires', async () => {
    const clock = new Clock();
    try {
      const { b, id, bDisk } = await owedReceipt(6481);
      const first = diskState(bDisk).pendingReceipts[id];
      expect(first).toMatchObject({ tries: 0 });
      // The receipt's receive scope no longer matches this friendship (e.g. the friend's key changed): transmitReceipt
      // returns before any transport is tried. That is not "no link"; it must not be retried as if nothing happened.
      b.chat.getState().setPendingReceipt(id, { ...b.chat.getState().pendingReceipts[id], receiveScope: 'o3-stale-scope' });
      const bLog: SendLog = []; recordSends(b, bLog);
      inRange = true;
      for (let i = 0; i < 24; i++) { // two minutes, one service tick every 5 s
        clock.wall += 5_000;
        await b.nf.flushFriendOutbox(clock.wall);
        await settle();
      }
      expect(bLog.filter(s => s.fdr === id)).toEqual([]); // nothing was sent for the stale scope
      const row = b.chat.getState().pendingReceipts[id];
      expect(row).toBeDefined(); // still owed, until it expires
      expect(row.until).toBe(first.until);
      expect(row.tries).toBeGreaterThanOrEqual(2); // backs off along its delay steps
      expect(row.lastAt).toBeGreaterThan(first.lastAt);
      expect(row.sentAt).toBeUndefined(); // never counted as a transport submission
    } finally { inRange = true; clock.restore(); }
  });
});

// ==================================================================================================================
// Independent re-verifier probes RV-1..RV-4 (text reliability gate, 2026-12-07), promoted into the suite in Stage 1.
// RV-1 is the only in-repo test that catches the mutation `rv-mut-no-dup-retry` (a duplicate that arrives while the
// first receipt submission is in flight, which then fails, must still be answered once).
// ==================================================================================================================
describe('RV verifier probes (private)', () => {
  it('RV-1 a duplicate arriving while the first receipt submission is in flight and then FAILS is answered exactly once', async () => {
    const { a, b, to } = await pairOf(7101);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const inner = b.radio.sendPublic.bind(b.radio);
    let release!: () => void; const held = new Promise<void>(r => { release = r; });
    let first = true; const log: { id: string; links: number }[] = [];
    b.radio.sendPublic = async (body: object) => {
      const w = body as Record<string, unknown>;
      if (w.fdr === 1 && first) { first = false; await held; log.push({ id: String(w.id), links: -1 }); throw new Error('rejected after hold'); }
      const r = await inner(body); if (w.fdr === 1) log.push({ id: String(w.id), links: r?.links ?? 0 }); return r;
    };
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'dup during failing submission');
      await settle();
      const id = String(dms[0]!.id);
      clock.wall += 500;
      b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, 'dup-in-flight', 'nearby');
      await settle();
      expect(log).toEqual([]);
      release();
      await settle(); await settle();
      expect(log.filter(s => s.id === id && s.links > 0)).toHaveLength(1); // receipts for other ids (e.g. the friend-ack receipt) may interleave
      expect(statusOf(a, to, id)).toBe('delivered');
      expect(receivedRows(b)).toEqual(['dup during failing submission']);
    } finally { clock.restore(); }
  });

  it('RV-2 a burst of duplicates while a successful submission is in flight yields one receipt (no flood), a later one after 3 s yields one more', async () => {
    const { a, b, to } = await pairOf(7111);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bLog: SendLog = []; recordSends(b, bLog);
    let release!: () => void;
    b.radio.holdReceiptOnce = new Promise<void>(r => { release = r; });
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'burst during submission');
      await settle();
      const id = String(dms[0]!.id);
      for (let i = 0; i < 6; i++) { clock.wall += 100; b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, `b${i}`, 'nearby'); await settle(); }
      release(); await settle(); await settle();
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
      clock.wall += 3_500;
      b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, 'after-gap', 'nearby'); await settle();
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(2);
      expect(receivedRows(b)).toEqual(['burst during submission']);
    } finally { clock.restore(); }
  });

  it('RV-3 replayed copies while the receipt reaches no link are never stamped; once the link returns one copy is answered and a burst after it is not', async () => {
    const { a, b, to } = await pairOf(7121);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const bLog: SendLog = []; recordSends(b, bLog);
    let dead = true;
    b.radio.noLinkFor = w => dead && w.fdr === 1;
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'replays on a dead link');
      await settle();
      const id = String(dms[0]!.id);
      for (let i = 0; i < 10; i++) { clock.wall += 200; b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, `r${i}`, 'nearby'); await settle(); }
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(0);
      expect(b.chat.getState().pendingReceipts[id]?.sentAt).toBeUndefined();
      expect(statusOf(a, to, id)).toBe('sent');
      dead = false;
      clock.wall += 200; b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, 'back', 'nearby'); await settle();
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
      expect(statusOf(a, to, id)).toBe('delivered');
      for (let i = 0; i < 10; i++) { clock.wall += 200; b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, `p${i}`, 'nearby'); await settle(); }
      expect(bLog.filter(s => s.fdr === id && s.links > 0)).toHaveLength(1);
      expect(receivedRows(b)).toEqual(['replays on a dead link']);
    } finally { clock.restore(); }
  });

  it('RV-4 (C1) sender cold restart with a queued text, link returns during the restarted phone\'s flush: delivered once, one row', async () => {
    const aDisk = new Map<string, string>();
    const { a, b, to } = await pairOf(7131, aDisk);
    const clock = new Clock();
    try {
      inRange = false;
      await a.nf.sendFriendDm(to, 'cold reconnect');
      await settle();
      const id = Object.keys(a.chat.getState().outbox)[0]!;
      const a2 = await restartPhone(a, b, 7133, 'Sender', 8131, aDisk);
      expect(a2.chat.getState().outbox[id]).toBeDefined();
      let release!: () => void;
      a2.radio.gate = new Promise<void>(r => { release = r; });
      clock.wall += 5_000;
      const active = a2.nf.flushFriendOutbox(clock.wall, true);
      await settle();
      inRange = true;
      clock.wall += 300;
      const wake = a2.nf.flushFriendOutbox(clock.wall, true);
      release(); a2.radio.gate = null;
      await active; await wake; await settle();
      for (let i = 0; i < 6 && statusOf(a2, to, id) !== 'delivered'; i++) { clock.wall += 5_000; await a2.nf.flushFriendOutbox(clock.wall); await b.nf.flushFriendOutbox(clock.wall); await settle(); }
      expect(statusOf(a2, to, id)).toBe('delivered');
      expect(a2.chat.getState().outbox[id]).toBeUndefined();
      expect(receivedRows(b)).toEqual(['cold reconnect']);
      expect((a2.chat.getState().chats[to] ?? []).filter((m: any) => m.mine && !m.sys)).toHaveLength(1);
    } finally { clock.restore(); }
  });
});

describe('RV-1b private: duplicates around a failing receipt submission (Stage 1, C4) [guard]', () => {
  // [guard] Passes before and after Stage 1. The arrival of the second copy relative to the retried submission depends
  // on microtask order, so the scenario runs 8 times; only receipts for this message id are counted.
  it.each([0, 1, 2, 3, 4, 5, 6, 7])('RV-1b (%i) a second duplicate arriving as the failed receipt submission is retried does not start a second submission: one receipt in total', async (n) => {
    const { a, b, to } = await pairOf(7141 + 10 * n);
    const dms: Record<string, unknown>[] = []; captureWire(a, 'fdm', dms);
    const inner = b.radio.sendPublic.bind(b.radio);
    let release!: () => void; const held = new Promise<void>(r => { release = r; });
    let first = true; const log: { id: string; links: number }[] = [];
    b.radio.sendPublic = async (body: object) => {
      const w = body as Record<string, unknown>;
      if (w.fdr === 1 && first) { first = false; await held; log.push({ id: String(w.id), links: -1 }); throw new Error('rejected after hold'); }
      const r = await inner(body); if (w.fdr === 1) log.push({ id: String(w.id), links: r?.links ?? 0 }); return r;
    };
    const clock = new Clock();
    try {
      await a.nf.sendFriendDm(to, 'two duplicates around a failing submission');
      await settle();
      const id = String(dms[0]!.id);
      clock.wall += 500;
      b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, 'dup-1', 'nearby');
      await settle();
      expect(log).toEqual([]);
      release(); // the held submission now fails; dup-1 asked for one more try
      b.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(dms[0])), a.radio.nid, 1, 'dup-2', 'nearby');
      await settle(); await settle();
      expect(log.filter(s => s.id === id && s.links > 0)).toHaveLength(1); // receipts for other ids (e.g. the friend-ack receipt) may interleave
      expect(statusOf(a, to, id)).toBe('delivered');
      expect(receivedRows(b)).toEqual(['two duplicates around a failing submission']);
    } finally { clock.restore(); }
  });
});
