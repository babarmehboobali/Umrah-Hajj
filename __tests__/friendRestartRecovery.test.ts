/**
 * Stage 1 H3 (two-emulator run, phase B and cross-app): after the RECIPIENT app is force-stopped and started again,
 * friend DMs stopped in BOTH directions. The queued DM and every later one were never shown, and the sender stayed on
 * "sent". Group messages were not affected.
 *
 * Root cause, reproduced here with a real restart (a new module registry over the same on-disk state):
 *  1. nothing loads the signing identity after a restart (only the Friends / profile screens called
 *     profileIdentity.ensure()), and the stored profile.userId is empty on phones that never opened the profile
 *     editor. So myUserId() was '' — every DM addressed to us failed isMyUserId() and was dropped without a receipt,
 *     and our own DMs and receipts left with `from: ''`, which no phone parses;
 *  2. a DM or receipt that arrived while the encrypted session store was still loading was dropped ("the sender
 *     re-sends"), although the bridge had already moved its cursor past it and marked the frame seen.
 *
 * Each phone is its own module registry; the fake controller moves the sealed public bodies between phones in range.
 */
import { assertOwnStorageModules, phoneStorageModules } from './helpers/phoneIsolation';

jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn((n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  digestStringAsync: jest.fn(async () => 'abc'),
  randomUUID: () => require('crypto').randomUUID(),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

import { envelopeDigest, type Fdm3Envelope } from '@/crypto/friendRatchet';

type Hooks = { keyBase64: string; onLinkUp?: () => void; onBody: (raw: unknown, senderId: number, hops: number, frameId: string) => void } | null;

const queue: (() => void)[] = [];

class FakeRadio {
  running = true;
  publicChannel: Hooks = null;
  peers: FakeRadio[] = [];
  sent: Record<string, unknown>[] = [];
  bridgeTags: Array<ReadonlyArray<{ tag: string; key: string }>> = [];
  bridgeOn = false;
  blockReceiptHandoff = false;
  bridgeDms: object[] = [];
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
    return this.peers.filter((p) => p.running).length;
  }
  setFriendBridgeTags(entries: ReadonlyArray<{ tag: string; key: string }>) {
    this.bridgeTags.push(entries);
  }
  isFriendBridgeUsable() {
    return this.bridgeOn;
  }
  async sendFriendBridge(body: object) {
    this.bridgeDms.push(body);
    return true;
  }
  async sendPublic(body: object) {
    if (!this.running) return null;
    const wire = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
    if (this.blockReceiptHandoff && wire.fdr === 1) return {links:0,frameId:'held',senderId:this.nid};
    this.sent.push(wire);
    let links = 0;
    for (const p of this.peers) {
      if (!p.running) continue;
      links++;
      const from = this.nid;
      queue.push(() => p.publicChannel?.onBody(JSON.parse(JSON.stringify(wire)), from, 1, `f${Math.random()}`));
    }
    return { links, frameId: 'f', senderId: this.nid };
  }
}

async function pump(): Promise<void> {
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setImmediate(r));
    while (queue.length) queue.shift()!();
  }
}

/** One phone's flash storage: survives a restart (new module registry). */
interface Disk {
  secure: Map<string, string>;
  async: Map<string, string>;
  /** When set, the encrypted session store read waits for this (slow SQLCipher open after a cold start). */
  sessionGate: Promise<void> | null;
  failChatWrite?: boolean;
  stopAfterText?: string;
  failSessionWrite?: boolean;
  encrypted?: Map<string, string>;
}
const newDisk = (): Disk => ({ secure: new Map(), async: new Map(), sessionGate: null });

interface Phone {
  radio: FakeRadio;
  disk: Disk;
  app: any;
  people: any;
  friends: any;
  chat: any;
  nf: typeof import('@/features/nearby/nearbyFriends');
  svc: typeof import('@/features/nearby/peopleNearbyService');
  sessions: typeof import('@/features/nearby/friendSessions');
  identity: typeof import('@/engines/ProfileIdentity');
  kv: typeof import('@/store/secureKv');
  dk: typeof import('@/engines/DirectKeys')['directKeys'];
  stop: () => void;
}

function boot(radio: FakeRadio, disk: Disk): Phone {
  let phone!: Phone;
  jest.isolateModules(() => {
    jest.doMock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: radio, isMeshHeadless: () => false, SOLO_GROUP_PREFIX: 'solo:' }));
    jest.doMock('expo-secure-store', () => ({
      setItemAsync: jest.fn(async (k: string, v: string) => void disk.secure.set(k, v)),
      getItemAsync: jest.fn(async (k: string) => disk.secure.get(k) ?? null),
      deleteItemAsync: jest.fn(async (k: string) => void disk.secure.delete(k)),
      AFTER_FIRST_UNLOCK: 1,
    }));
    jest.doMock('@react-native-async-storage/async-storage', () => {
      const api = {
        getItem: jest.fn(async (k: string) => {
          if (k === 'smartpath-fdm3-v1' && disk.sessionGate) await disk.sessionGate;
          return disk.async.get(k) ?? null;
        }),
        setItem: jest.fn(async (k: string, v: string) => {
          if (k==='hajj-friend-chat-v1' && disk.failChatWrite) throw new Error('chat snapshot interrupted');
          if (k==='smartpath-fdm3-v1' && disk.failSessionWrite) throw new Error('session snapshot interrupted');
          disk.async.set(k,v);
        }),
        removeItem: jest.fn(async (k: string) => void disk.async.delete(k)),
        getAllKeys: jest.fn(async () => [...disk.async.keys()]),
        multiGet: jest.fn(async (ks: string[]) => ks.map((k) => [k, disk.async.get(k) ?? null])),
        multiSet: jest.fn(async (kv: [string, string][]) => kv.forEach(([k, v]) => disk.async.set(k, v))),
        multiRemove: jest.fn(async (ks: string[]) => ks.forEach((k) => disk.async.delete(k))),
        clear: jest.fn(async () => disk.async.clear()),
      };
      return { __esModule: true, default: api, ...api };
    });
    const kv: Phone['kv'] = require('@/store/secureKv');
    const encrypted = disk.encrypted;
    if (encrypted) {
      kv.__setSecureDbOpener(async () => ({
        execAsync: async () => undefined,
        getFirstAsync: async <T>(sql: string, ...args: unknown[]): Promise<T | null> => {
          if (sql.includes('cipher_version')) return {cipher_version:'test'} as T;
          if (!sql.startsWith('SELECT v FROM kv')) return {n:1} as T;
          if (String(args[0]) === 'smartpath-fdm3-v1' && disk.sessionGate) await disk.sessionGate;
          const value = encrypted.get(String(args[0]));
          return value === undefined ? null : {v:value} as T;
        },
        runAsync: async (sql: string, key: unknown, value: unknown) => {
          const name = String(key);
          if ((name==='smartpath-fdm3-v1' && disk.failSessionWrite) ||
              (name==='hajj-friend-chat-v1' && disk.failChatWrite)) throw new Error('encrypted snapshot interrupted');
          if (sql.startsWith('DELETE')) encrypted.delete(name);
          else {
            encrypted.set(name,String(value));
            if (name==='hajj-friend-chat-v1' && disk.stopAfterText && String(value).includes(disk.stopAfterText)) disk.failChatWrite = true;
          }
        },
      }));
    } else {
      // Gate M2 (owner decision D1): a phone whose SQLCipher store cannot be opened (plaintext fallback mode).
      kv.__setSecureDbOpener(async () => { throw new Error('sqlcipher missing: encrypted storage unavailable on this phone'); });
    }
    const app = require('@/store/useAppStore').useAppStore;
    const people = require('@/features/nearby/usePeopleNearbyStore').usePeopleNearbyStore;
    const friends = require('@/store/useFriendsStore').useFriendsStore;
    const chat = require('@/features/nearby/useFriendChatStore').useFriendChatStore;
    const nf = require('@/features/nearby/nearbyFriends');
    const svc = require('@/features/nearby/peopleNearbyService');
    const sessions = require('@/features/nearby/friendSessions');
    const identity = require('@/engines/ProfileIdentity');
    assertOwnStorageModules(`phone ${radio.nid}`, phoneStorageModules()); // A4 harness guard: no storage shared between phones
    const dk = require('@/engines/DirectKeys').directKeys;
    phone = { radio, disk, app, people, friends, chat, nf, svc, sessions, identity, kv, dk, stop: () => {} };
  });
  return phone;
}

async function rehydrate(p: Phone): Promise<void> {
  await p.people.persist.rehydrate();
  await p.app.persist.rehydrate();
  await p.friends.persist.rehydrate();
  await p.chat.persist.rehydrate();
}

/** First install: onboarding sets name and member id; the profile editor (the only place that stores userId) is never opened. */
// Gate M2: phones use working encrypted storage unless a test asks for the failure (the friend chat has no plaintext
// fallback any more, owner decision D1). Before the gate these phones ran in the plaintext fallback by default.
async function install(nid: number, name: string, memberId: number, encrypted = true): Promise<Phone> {
  const disk = newDisk();
  if (encrypted) disk.encrypted = new Map();
  const p = boot(new FakeRadio(nid), disk);
  await rehydrate(p);
  p.app.setState({ profile: { ...p.app.getState().profile, memberId, displayName: name, userId: '' } });
  p.people.getState().setVisible(true);
  p.stop = p.svc.startPeopleNearby();
  alive.push(p);
  return p;
}

/**
 * A4 r3 (owner decision 2026-12-07): a phone whose encrypted store is locked never creates or advertises an identity,
 * not even on a first install. A phone that runs with a locked store is therefore an existing installation: its
 * identity and private-message key were created while the store worked, then the store stopped opening (setup only;
 * the fail-closed assertions of the cases that use it are unchanged).
 */
async function installEstablishedThenLocked(nid: number, name: string, memberId: number): Promise<Phone> {
  const fresh = await install(nid, name, memberId, false);
  await fresh.identity.profileIdentity.ensure().catch(() => undefined);
  expect(fresh.identity.profileIdentity.userId()).toBeNull(); // locked on a first install: no identity at all
  fresh.stop();
  alive.splice(alive.indexOf(fresh), 1);
  const p0 = await install(nid, name, memberId, true);
  await p0.identity.profileIdentity.ensure();
  await p0.dk.ensure();
  expect(p0.dk.publicKey()).toBeTruthy();
  delete p0.disk.encrypted; // the protected store no longer opens
  const p = (await forceStopAndStart(p0, nid)).phone;
  expect(p.kv.secureStorageStatus().mode).not.toBe('encrypted');
  p.app.setState({ profile: { ...p.app.getState().profile, memberId, displayName: name, userId: '' } });
  p.people.getState().setVisible(true);
  return p;
}

/** Force-stop: the process dies (radio gone). Start: a new process over the same disk, rotated Nearby id. */
async function forceStopAndStart(p: Phone, newNid: number, opts: { slowSessions?: boolean } = {}): Promise<{ phone: Phone; releaseSessions: () => void }> {
  await p.sessions.flushFriendSessions();
  await pump();
  p.stop();
  p.radio.running = false;
  let releaseSessions = () => {};
  if (opts.slowSessions) p.disk.sessionGate = new Promise<void>((r) => (releaseSessions = r));
  const radio = new FakeRadio(newNid);
  for (const peer of p.radio.peers) {
    peer.peers = peer.peers.filter((x) => x !== p.radio).concat(radio);
    radio.peers.push(peer);
  }
  const fresh = boot(radio, p.disk);
  await rehydrate(fresh);
  fresh.stop = fresh.svc.startPeopleNearby();
  alive.push(fresh);
  return { phone: fresh, releaseSessions: () => { p.disk.sessionGate = null; releaseSessions(); } };
}

function link(a: Phone, b: Phone) {
  a.radio.peers.push(b.radio);
  b.radio.peers.push(a.radio);
}

async function befriend(a: Phone, b: Phone) {
  const res = await a.nf.sendNearbyFriendRequest(b.radio.nid);
  expect(res).toEqual({ ok: true, links: 1 });
  await pump();
  const incoming = b.friends.getState().requests.find((r: any) => r.direction === 'incoming');
  expect(incoming).toBeTruthy();
  expect(b.friends.getState().acceptRequest(incoming.userId)).toBeTruthy();
  await b.nf.sendNearbyFriendAck(incoming.userId);
  await pump();
}

const friendOf = (p: Phone) => p.friends.getState().friends[0];
const textsOf = (p: Phone) => (p.chat.getState().chats[friendOf(p).userId] ?? []).filter((m: any) => !m.sys && !m.mine).map((m: any) => m.text);
const stOf = (p: Phone, text: string) => (p.chat.getState().chats[friendOf(p).userId] ?? []).find((m: any) => m.mine && m.text === text)?.st;

async function talk(a: Phone, b: Phone, text: string) {
  const r = await a.nf.sendFriendDm(friendOf(a).userId, text);
  expect(r.ok).toBe(true);
  await pump();
  expect(textsOf(b)).toContain(text);
  expect(stOf(a, text)).toBe('delivered');
}

const alive: Phone[] = [];
afterEach(() => {
  while (alive.length) alive.pop()!.stop();
});
beforeEach(() => {
  queue.length = 0;
});

/** Two friends who have already chatted (forward-secret v3 sessions on both sides). */
async function chattingPair(encrypted = true): Promise<{ a: Phone; b: Phone }> {
  const a = await install(8101, 'HJ_Alpha', 4101, encrypted);
  const b = await install(8102, 'HJ_Beta', 4102, encrypted);
  link(a, b);
  await befriend(a, b);
  await talk(a, b, 'hello 1');
  await talk(b, a, 'hello 2');
  await pump();
  await talk(a, b, 'v3 a->b');
  await talk(b, a, 'v3 b->a');
  return { a, b };
}

describe('Stage 1 H3: friend DMs after the recipient app restarts', () => {
  it('keeps the first send local after an authenticated direct exchange and falls back if radio has no links', async () => {
    const { a, b } = await chattingPair();
    a.radio.bridgeOn = true;

    await talk(a, b, 'local first');
    expect(a.radio.bridgeDms).toEqual([]);

    b.radio.running = false;
    const result = await a.nf.sendFriendDm(friendOf(a).userId, 'no radio available');
    expect(result.ok).toBe(true);
    expect(a.radio.bridgeDms).toHaveLength(1);
  });

  it('the queued DM and later DMs reach the restarted phone, and its own DMs reach the friend', async () => {
    const { a, b } = await chattingPair();
    const { phone: b2 } = await forceStopAndStart(b, 8202);

    // A's message typed while B was down, re-sent on A's next outbox flush.
    expect(friendOf(b2)).toBeTruthy();
    const queued = await a.nf.sendFriendDm(friendOf(a).userId, 'T3 queued while B restarted');
    expect(queued.ok).toBe(true);
    await pump();
    await a.nf.flushFriendOutbox(Date.now(), true);
    await pump();
    expect(textsOf(b2)).toContain('T3 queued while B restarted');
    expect(stOf(a, 'T3 queued while B restarted')).toBe('delivered');

    await talk(a, b2, 'after restart a->b');
    await talk(b2, a, 'after restart b->a');
  });

  it('frames that arrive while the session store is still loading are kept and opened once it has loaded', async () => {
    const { a, b } = await chattingPair();
    const { phone: b2, releaseSessions } = await forceStopAndStart(b, 8302, { slowSessions: true });
    expect(b2.sessions.friendSessionsLoaded()).toBe(false);

    const r = await a.nf.sendFriendDm(friendOf(a).userId, 'arrives during load');
    expect(r.ok).toBe(true);
    await pump();
    expect(textsOf(b2)).not.toContain('arrives during load');
    // The sender does NOT re-send (its back-off is minutes long; the bridge has already moved past the frame).
    const sentBefore = a.radio.sent.length;
    releaseSessions();
    await pump();
    expect(a.radio.sent.filter((w: any) => w.fdm === 1).length).toBe(a.radio.sent.slice(0, sentBefore).filter((w: any) => w.fdm === 1).length);
    expect(textsOf(b2)).toContain('arrives during load');
    expect(stOf(a, 'arrives during load')).toBe('delivered');
  });

  it('the friend bridge tags are handed to the bridge only after sessions and identity are loaded', async () => {
    const { b } = await chattingPair();
    const { phone: b2, releaseSessions } = await forceStopAndStart(b, 8402, { slowSessions: true });
    const pending = b2.nf.refreshFriendBridgeTags();
    await pump();
    expect(b2.radio.bridgeTags).toHaveLength(0);
    releaseSessions();
    await pending;
    expect(b2.radio.bridgeTags).toHaveLength(1);
    expect(b2.radio.bridgeTags[0]!.length).toBe(2);
    expect(b2.sessions.friendSessionsLoaded()).toBe(true);
    expect(b2.identity.profileIdentity.userId()).toBeTruthy();
  });

  it('a DM or receipt never leaves with an empty sender id', async () => {
    const { a, b } = await chattingPair();
    const { phone: b2 } = await forceStopAndStart(b, 8502);
    await talk(b2, a, 'first after restart');
    for (const w of b2.radio.sent.filter((x: any) => x.fdm === 1 || x.fdr === 1)) expect((w as any).from).toBeTruthy();
  });

  it('a v3 message the restarted phone cannot open is answered with a session-reset receipt and re-delivered', async () => {
    const { a, b } = await chattingPair();
    // B's session store write was lost before the kill: the restarted phone has no session with A.
    const { phone: b2 } = await forceStopAndStart(b, 8602);
    await b2.sessions.ensureFriendSessions();
    b2.sessions.dropSession(friendOf(b2).userId);
    const r = await a.nf.sendFriendDm(friendOf(a).userId, 'needs a new session');
    expect(r.ok).toBe(true);
    await pump();
    await a.nf.flushFriendOutbox(Date.now(), true);
    await pump();
    expect(b2.radio.sent.some((w: any) => w.fdr === 1 && w.rs === 1)).toBe(true);
    expect(textsOf(b2)).toContain('needs a new session');
    expect(stOf(a, 'needs a new session')).toBe('delivered');
  });
});

const interruptedReceiveCases = (['before-ratchet','before-chat','before-receipt'] as const).flatMap(phase =>
  (['fallback','encrypted'] as const).map(storage => [phase,storage] as const));

it.each(interruptedReceiveCases)(
  'recovers identical ciphertext after interruption %s using %s storage',
  async (phase, storage) => {
    if (storage === 'fallback') {
      // Gate M2 / owner decision D1 (2026-12-07): with no working encrypted storage the recipient's friend chat never
      // falls back to plaintext, so the interrupted text can never be confirmed from a plaintext copy. Before the gate
      // this arm checked recovery over a plaintext chat snapshot; it now checks that nothing is kept or confirmed.
      // A5 r6 (A5-D20-2, owner authorization 2026-12-08): with the encrypted store locked, the restore journal cannot be
      // read, so no identity is active (a locked read is never "no interrupted restore"; before r6 a locked phone still
      // loaded its marked identity and could accept a friend request). Unsafe prior assumption: that the locked phone
      // can befriend at all. The friendship is now made while B's store works, then B restarts locked; the fail-closed
      // checks below are unchanged. Original: decision/a4-original/.
      const a = await install(8111,'HJ_Alpha',4111,true);
      const b0 = await install(8112,'HJ_Beta',4112,true);
      link(a,b0);
      await befriend(a,b0);
      delete b0.disk.encrypted; // the protected store no longer opens
      const b = (await forceStopAndStart(b0,8113)).phone;
      await b.identity.profileIdentity.ensure().catch(() => undefined);
      expect(b.identity.profileIdentity.userId()).toBeNull();
      expect(b.kv.secureStorageStatus().mode).toBe('locked'); // P0-A / A2: the failed store is locked, never a plaintext fallback
      const text = `P05-R encrypted same-envelope recovery ${phase}`;
      b.disk.failSessionWrite = phase === 'before-ratchet';
      b.disk.failChatWrite = phase === 'before-chat';
      b.radio.blockReceiptHandoff = phase === 'before-receipt';
      expect((await a.nf.sendFriendDm(friendOf(a).userId,text)).ok).toBe(true);
      await pump();
      const msg = a.chat.getState().chats[friendOf(a).userId].find((row: {text:string}) => row.text===text);
      const failClosed = (p: Phone) => {
        expect(p.disk.async.has('hajj-friend-chat-v1')).toBe(false);
        expect([...p.disk.async.values()].some(value => value.includes(text))).toBe(false);
        expect(p.radio.sent.some(wire => wire.fdr===1 && wire.id===msg.id)).toBe(false);
        expect(stOf(a,text)).not.toBe('delivered');
        expect(a.chat.getState().outbox[msg.id]).toBeDefined();
      };
      failClosed(b);
      const restarted = (await forceStopAndStart(b,8712)).phone;
      restarted.disk.failSessionWrite = false;
      restarted.disk.failChatWrite = false;
      expect(restarted.kv.secureStorageStatus().mode).toBe('locked');
      await a.nf.flushFriendOutbox(Date.now(),true);
      await pump();
      failClosed(restarted);
      return;
    }
    const {a,b} = await chattingPair(storage === 'encrypted');
    expect(b.kv.secureStorageStatus().mode).toBe(storage);
    const text = `P05-R encrypted same-envelope recovery ${phase}`;
    b.disk.failSessionWrite = phase === 'before-ratchet';
    b.disk.failChatWrite = phase === 'before-chat';
    b.radio.blockReceiptHandoff = phase === 'before-receipt';
    expect((await a.nf.sendFriendDm(friendOf(a).userId,text)).ok).toBe(true);
    await pump();
    const msg = a.chat.getState().chats[friendOf(a).userId].find((row: {text:string}) => row.text===text);
    const frame = a.radio.sent.find(wire => wire.fdm===1 && wire.id===msg.id)!;
    expect(frame.r).toBeDefined();
    const digest = envelopeDigest(frame.r as Fdm3Envelope);
    await b.sessions.flushFriendSessions();
    const ratchet = JSON.parse((b.disk.encrypted ?? b.disk.async).get('smartpath-fdm3-v1')!);
    expect(ratchet.opened[friendOf(b).userId].includes(digest)).toBe(phase !== 'before-ratchet');
    expect(JSON.stringify(ratchet)).not.toContain(text);
    const chat = JSON.parse((b.disk.encrypted ?? b.disk.async).get('hajj-friend-chat-v1')!);
    expect(chat.state.seen[msg.id] !== undefined).toBe(phase === 'before-receipt');
    expect(b.radio.sent.some(wire => wire.fdr===1 && wire.id===msg.id)).toBe(false);
    expect(a.chat.getState().outbox[msg.id]).toBeDefined();

    let restarted = (await forceStopAndStart(b,8702)).phone;
    if (phase === 'before-chat') {
      // Neither an altered logical ID nor an altered authenticated header is eligible for journal recovery.
      restarted.nf.handleNearbyFriendBody({...frame,id:'rewritten-id'},a.radio.nid);
      restarted.nf.handleNearbyFriendBody({...frame,r:{...frame.r as Fdm3Envelope,pn:(frame.r as Fdm3Envelope).pn+1}},a.radio.nid);
      await pump();
      expect(textsOf(restarted)).not.toContain(text);
      expect(restarted.radio.sent.some(wire => wire.fdr===1 && (wire.id===msg.id || wire.id==='rewritten-id'))).toBe(false);

      // Power loss during recovery, with a replay storm and a still-unavailable chat store.
      for (let i=0;i<8;i++) restarted.nf.handleNearbyFriendBody(frame,a.radio.nid);
      await pump();
      expect(textsOf(restarted).filter((row: string) => row===text)).toHaveLength(1);
      expect(restarted.radio.sent.some(wire => wire.fdr===1 && wire.id===msg.id)).toBe(false);
      restarted = (await forceStopAndStart(restarted,8703)).phone;
    }
    restarted.disk.failSessionWrite = false;
    restarted.disk.failChatWrite = false;
    await a.nf.flushFriendOutbox(Date.now(),true);
    await pump();
    const sentAgain = a.radio.sent.filter(wire => wire.fdm===1 && wire.id===msg.id).at(-1);
    expect(sentAgain?.r).toEqual(frame.r);
    expect(textsOf(restarted).filter((row: string) => row===text)).toHaveLength(1);
    const recovered = JSON.parse((restarted.disk.encrypted ?? restarted.disk.async).get('hajj-friend-chat-v1')!);
    expect(recovered.state.receiveScopes[msg.id]).toBeTruthy();
    expect(recovered.state.pendingReceipts[msg.id]?.receiveScope).toBe(recovered.state.receiveScopes[msg.id]);
    const receipts = restarted.radio.sent.filter(wire => wire.fdr===1 && wire.id===msg.id);
    expect(receipts.length).toBeGreaterThan(0);
    expect(receipts.every(wire => wire.rs===undefined)).toBe(true);
    expect(stOf(a,text)).toBe('delivered');
    expect(a.chat.getState().outbox[msg.id]).toBeUndefined();
    const sender = JSON.parse((a.disk.encrypted ?? a.disk.async).get('hajj-friend-chat-v1')!);
    expect(sender.state.outbox[msg.id]).toBeUndefined();
    expect(sender.state.chats[friendOf(a).userId].find((row: any) => row.id === msg.id).st).toBe('delivered');
  },
);


it('wakes queued text on bridge online while preserving future friend control schedules', async () => {
  const {a,b} = await chattingPair();
  const now = Date.now();
  const user = friendOf(a).userId;
  const receiptId = 'scheduled-bridge-receipt';
  const receipt = {id:receiptId,userId:user,tries:0,lastAt:now-60_000,nextAt:now+60_000,until:now+240_000};
  const acceptance = {nid:b.radio.nid,tries:0,nextAt:now+60_000,until:now+240_000};
  a.chat.getState().setPendingReceipt(receiptId,receipt);
  a.chat.getState().setPendingAck(user,acceptance);

  b.radio.running = false;
  const pending = 'queued text for bridge wake';
  expect((await a.nf.sendFriendDm(user,pending)).ok).toBe(true);
  await pump();
  b.radio.running = true;
  const message = Object.values(a.chat.getState().outbox).find((row: any) => !row.hidden) as {id:string,nextAt:number};
  expect(message.nextAt).toBeGreaterThan(now);

  await a.nf.flushFriendOutbox(now,true,'bridge');
  await pump();
  expect(textsOf(b)).toContain(pending);
  expect(a.chat.getState().outbox[message.id]).toBeUndefined();
  for (let reconnect=1;reconnect<=10;reconnect++) {
    await a.nf.flushFriendOutbox(now+reconnect*10,true,'bridge');
  }
  await pump();
  expect(textsOf(b).filter((text: string) => text===pending)).toHaveLength(1);
  expect(a.chat.getState().pendingAcks[user]).toEqual(acceptance);
  expect(a.chat.getState().pendingReceipts[receiptId]).toEqual(receipt);
  expect(a.radio.sent.some(frame => frame.fdr===1 && frame.id===receiptId)).toBe(false);

  await a.nf.flushFriendOutbox(now+100,true,'link');
  await pump();
  expect(a.chat.getState().pendingAcks[user]?.tries).toBe(1);
  expect(a.chat.getState().pendingReceipts[receiptId]?.tries).toBe(1);
  expect(a.radio.sent.some(frame => frame.fdr===1 && frame.id===receiptId)).toBe(true);
});

it('keeps an authenticated replacement due when the old envelope handoff finishes late', async () => {
  const {a,b} = await chattingPair();
  const user = friendOf(a).userId;
  const text = 'queued text during a session reset';
  b.radio.running = false;
  expect(await a.nf.sendFriendDm(user,text)).toMatchObject({ok:true,links:0});
  await pump();
  const original = Object.values(a.chat.getState().outbox).find((row: any) => !row.hidden) as {id:string;body:object;tries:number};
  expect(original).toBeDefined();

  b.sessions.dropSession(friendOf(b).userId);
  b.radio.running = true;
  const send = a.radio.sendPublic.bind(a.radio);
  let handedOff!: () => void;
  const started = new Promise<void>(resolve => { handedOff = resolve; });
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let held = false;
  const spy = jest.spyOn(a.radio,'sendPublic').mockImplementation(async body => {
    const result = await send(body);
    if (!held && (body as {id?:string}).id === original.id) {
      held = true;
      handedOff();
      await blocked;
    }
    return result;
  });
  const flushing = a.nf.flushFriendOutbox(Date.now(),true,'bridge');
  try {
    await started;
    await pump();
    expect(b.radio.sent.some(frame => frame.fdr === 1 && frame.rs === 1 && frame.id === original.id)).toBe(true);
    const replacement = a.chat.getState().outbox[original.id];
    expect(replacement.body).not.toBe(original.body);
    expect(replacement.nextAt).toBeLessThanOrEqual(Date.now());
    expect(replacement.tries).toBe(original.tries);
    release();
    await flushing;
    expect(a.chat.getState().outbox[original.id]).toBe(replacement);

    await a.nf.flushFriendOutbox();
    await pump();
    expect(textsOf(b).filter((line: string) => line === text)).toHaveLength(1);
    expect(a.chat.getState().outbox[original.id]).toBeUndefined();
    expect(a.chat.getState().chats[user].find((row: any) => row.id === original.id)?.st).toBe('delivered');
  } finally {
    release();
    await flushing;
    spy.mockRestore();
  }
});


it('delivers the legacy receipt after the first encrypted chat commit and restart without a sender retransmit', async () => {
  const text = 'legacy receipt crash fixture';
  const a = await install(8701,'PS-A',4701,true);
  const b = await install(8702,'PS-B',4702,true);
  link(a,b);
  await befriend(a,b);
  const userId = friendOf(a).userId as string;
  // The sender has the verified static recipient key from an older friend. No v3 downgrade is requested.
  a.friends.setState({friends:a.friends.getState().friends.map((friend: any) =>
    friend.userId===userId ? {...friend,ed25519PublicKeyHex:undefined} : friend)});
  b.disk.stopAfterText = text;
  b.radio.blockReceiptHandoff = true;
  expect((await a.nf.sendFriendDm(userId,text)).ok).toBe(true);
  await pump();
  const sent = a.chat.getState().chats[userId].find((row: {text:string}) => row.text===text);
  expect(sent).toBeDefined();
  expect(a.radio.sent.find(wire => wire.fdm===1 && wire.id===sent.id)?.s).toBeDefined();
  expect(a.chat.getState().outbox[sent.id]).toBeDefined();
  const committed = JSON.parse(b.disk.encrypted!.get('hajj-friend-chat-v1')!);
  expect(committed.state.chats[friendOf(b).userId].filter((row:{text:string}) => row.text===text)).toHaveLength(1);
  expect(committed.state.pendingReceipts[sent.id]).toMatchObject({id:sent.id,userId:friendOf(b).userId,atomicLegacyText:true});
  b.disk.stopAfterText = undefined;
  b.disk.failChatWrite = false;
  const {phone:resumed} = await forceStopAndStart(b,8703);
  await resumed.nf.flushFriendOutbox(committed.state.pendingReceipts[sent.id].nextAt+1);
  await pump();
  expect(a.radio.sent.filter(wire => wire.fdm===1 && wire.id===sent.id)).toHaveLength(1);
  expect(textsOf(resumed).filter((row: string) => row===text)).toHaveLength(1);
  expect(a.chat.getState().outbox[sent.id]).toBeUndefined();
  expect((a.chat.getState().chats[userId].find((row: {text:string}) => row.text===text)).st).toBe('delivered');
});
