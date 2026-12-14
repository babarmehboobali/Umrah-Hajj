/**
 * 11.7.1 (= RoamMesh 1.2.1; t509u/t510u/t511u/t512u) — real-phone bugs, reproduced on a two-phone simulated Nearby radio:
 *  1. "showing nearby but not connecting, and not sending msg, until he is added into the group" /
 *     "if we added as friend we should be able to chat, but it is not chat until added in the group";
 *  2. "initially not showing the name of user" / "if added still showing guest name".
 * Each phone is a separate module registry (its own stores, keys and identity); the fake controller only moves the
 * sealed public bodies between phones that are "in range" — like the real public Nearby frame.
 */
import { assertOwnStorageModules, assertWritesLandOnOwnDisk, phoneStorageModules, type PhoneStorageModules } from './helpers/phoneIsolation';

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
        queue.push(() => p.publicChannel?.onBody(JSON.parse(JSON.stringify(wire)), from, 1, `f${Math.random()}`, 'nearby',p.routes.get(this)?.token));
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
  incomingAlert: jest.Mock;
  setBackground: (background: boolean) => void;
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
  let storage!: PhoneStorageModules;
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
    const incomingAlert = jest.fn().mockResolvedValue(undefined);
    jest.doMock('@/engines/NotificationEngine', () => ({ notificationEngine: { onIncoming: incomingAlert } }));
    const nativeState = require('react-native').AppState;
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
    storage = phoneStorageModules();
    assertOwnStorageModules(`phone ${nid}`, storage);
    phone = { incomingAlert, setBackground: background => { nativeState.currentState = background ? 'background' : 'active'; }, signingKey: () => identity.publicKeyHex(), radio, app, people, friends, chat, nf, svc,
      persistedChatSnapshot: () => persistStateStorage.getItem(chat.persist.getOptions().name),
      setTextStorageUnavailable: unavailable => { receiptStorageUnavailable = unavailable; }, stop: () => {} };
  });
  await phone.people.persist.rehydrate();
  if (disk) await assertWritesLandOnOwnDisk(`phone ${nid}`, storage, disk);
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


it('anchors each private retry cooldown to its own selection after a blocked batch item', async () => {
  const a = await makePhone(9901,'Sender',3991,true);
  const b = await makePhone(9902,'Receiver',3992,true);
  link(a,b);
  await befriend(a,b);
  const peer = a.friends.getState().friends[0].userId;
  inRange = false;
  expect(await a.nf.sendFriendDm(peer,'Hold native handoff')).toMatchObject({ok:true,queued:true,links:0});
  expect(await a.nf.sendFriendDm(peer,'Follow in same batch')).toMatchObject({ok:true,queued:true,links:0});
  const [first, second] = Object.values(a.chat.getState().outbox) as {id:string}[];
  let wall = Date.now();
  const batchAt = wall;
  a.chat.getState().updateOutbox(first!.id,{tries:1,firstAt:batchAt - 2,nextAt:batchAt - 1});
  a.chat.getState().updateOutbox(second!.id,{tries:1,firstAt:batchAt - 1,nextAt:batchAt - 1});
  const clock = jest.spyOn(Date,'now').mockImplementation(() => wall);
  const count = (id: string) => a.radio.sent.filter(frame => frame.fdm === 1 && frame.id === id).length;
  const originalFirst = count(first!.id), originalSecond = count(second!.id);
  let unlock = () => {};
  a.radio.gate = new Promise<void>(resolve => { unlock = resolve; });
  const active = a.nf.flushFriendOutbox(batchAt);
  try {
    await pump();
    expect(count(first!.id)).toBe(originalFirst + 1);
    expect(count(second!.id)).toBe(originalSecond);
    wall += 6_000;
    a.radio.gate = null;
    unlock();
    await active;
    expect(count(second!.id)).toBe(originalSecond + 1);
    const pending = a.chat.getState().outbox[second!.id];
    // Try two has 3,200–4,800 ms of normal jittered backoff from individual selection.
    expect(pending.nextAt - wall).toBeGreaterThanOrEqual(3_200);
    expect(pending.nextAt - wall).toBeLessThanOrEqual(4_800);
    await a.nf.flushFriendOutbox(wall);
    expect(count(second!.id)).toBe(originalSecond + 1);
    expect(a.chat.getState().outbox[second!.id].tries).toBe(2);
  } finally {
    a.radio.gate = null;
    unlock();
    await active;
    clock.mockRestore();
  }
});

describe('1.2.1 friends chat 1:1 with NO shared group (t509u/t510u)', () => {
  it('Add -> accept -> both are friends and a DM arrives and is confirmed (no group anywhere)', async () => {
    const a = await makePhone(1111, 'Mehboob', 2001, true);
    const b = await makePhone(2222, 'Ali', 2002, true);
    link(a, b);
    await befriend(a, b);
    const aFriend = a.friends.getState().friends[0];
    const bFriend = b.friends.getState().friends[0];
    expect(aFriend?.displayName).toBe('Ali');
    expect(bFriend?.displayName).toBe('Mehboob');

    const sent = await a.nf.sendFriendDm(aFriend.userId, 'Salam, where are you?');
    expect(sent.ok).toBe(true);
    await pump();
    expect(textsOf(b, bFriend.userId)).toEqual(['Salam, where are you?']);
    // Sealed receipt came back: two ticks, outbox empty.
    const mine = a.chat.getState().chats[aFriend.userId].find((m: any) => m.mine);
    expect(mine.st).toBe('delivered');
    expect(Object.keys(a.chat.getState().outbox)).toHaveLength(0);
    // Never plaintext on the radio.
    for (const w of a.radio.sent) expect(JSON.stringify(w)).not.toContain('where are you');

    const back = await b.nf.sendFriendDm(bFriend.userId, 'Near gate 79');
    expect(back.ok).toBe(true);
    await pump();
    expect(textsOf(a, aFriend.userId)).toEqual(['Near gate 79']);
    a.stop();
    b.stop();
  });

  it('a friend who hid from People nearby still receives and sends private messages', async () => {
    const a = await makePhone(3333, 'Sara', 2003, true);
    const b = await makePhone(4444, 'Omar', 2004, true);
    link(a, b);
    await befriend(a, b);
    // B hides from People nearby (the bug: this also unplugged the friend channel, so nothing arrived any more).
    b.people.getState().setVisible(false);
    const aFriend = a.friends.getState().friends[0];
    const bFriend = b.friends.getState().friends[0];
    await a.nf.sendFriendDm(aFriend.userId, 'hello while your room is off');
    await pump();
    expect(textsOf(b, bFriend.userId)).toEqual(['hello while your room is off']);
    const r = await b.nf.sendFriendDm(bFriend.userId, 'got it');
    expect(r.ok).toBe(true);
    await pump();
    expect(textsOf(a, aFriend.userId)).toEqual(['got it']);
    a.stop();
    b.stop();
  });

  it('a message typed while out of range is kept and delivered when the friend comes back (store-and-forward)', async () => {
    const a = await makePhone(5555, 'Hina', 2005, true);
    const b = await makePhone(6666, 'Bilal', 2006, true);
    link(a, b);
    await befriend(a, b);
    const aFriend = a.friends.getState().friends[0];
    const bFriend = b.friends.getState().friends[0];
    inRange = false;
    const res = await a.nf.sendFriendDm(aFriend.userId, 'see you at the hotel');
    expect(res.ok).toBe(true);
    await pump();
    expect(textsOf(b, bFriend.userId)).toEqual([]);
    expect(a.chat.getState().chats[aFriend.userId].find((m: any) => m.mine).st).toBe('pending');
    inRange = true;
    await a.nf.flushFriendOutbox(Date.now(), true);
    await pump();
    expect(textsOf(b, bFriend.userId)).toEqual(['see you at the hotel']);
    expect(a.chat.getState().chats[aFriend.userId].find((m: any) => m.mine).st).toBe('delivered');
    a.stop();
    b.stop();
  });

  it('accepting after BOTH apps restarted (Nearby ids rotated) still makes them friends', async () => {
    const a = await makePhone(7777, 'Zara', 2007, true);
    const b = await makePhone(8888, 'Usman', 2008, true);
    link(a, b);
    await a.nf.sendNearbyFriendRequest(b.radio.nid);
    await pump();
    const incoming = b.friends.getState().requests.find((r: any) => r.direction === 'incoming');
    expect(incoming).toBeTruthy();
    restart(a, 7001);
    restart(b, 8001);
    expect(b.friends.getState().acceptRequest(incoming.userId)).toBeTruthy();
    await b.nf.sendNearbyFriendAck(incoming.userId);
    await pump();
    expect(a.friends.getState().friends.map((f: any) => f.displayName)).toEqual(['Usman']);
    a.stop();
    b.stop();
  });

  it('the ack is repeated until the requester confirms it (requester was out of range at accept time)', async () => {
    const a = await makePhone(9101, 'Ayesha', 2009, true);
    const b = await makePhone(9202, 'Hamza', 2010, true);
    link(a, b);
    await a.nf.sendNearbyFriendRequest(b.radio.nid);
    await pump();
    const incoming = b.friends.getState().requests.find((r: any) => r.direction === 'incoming');
    b.friends.getState().acceptRequest(incoming.userId);
    inRange = false;
    await b.nf.sendNearbyFriendAck(incoming.userId);
    await pump();
    expect(a.friends.getState().friends).toHaveLength(0);
    inRange = true;
    await b.nf.flushFriendOutbox(Date.now(), true);
    await pump();
    expect(a.friends.getState().friends).toHaveLength(1);
    expect(b.chat.getState().pendingAcks[incoming.userId]).toBeUndefined();
    a.stop();
    b.stop();
  });

  it('sends a friend DM radio-first after an authenticated direct receipt, then adds the bridge on retry', async () => {
    const a = await makePhone(1451, 'A', 2451, true);
    const b = await makePhone(1452, 'B', 2452, true);
    link(a, b);
    await befriend(a, b);
    const friend = a.friends.getState().friends[0];

    await a.nf.sendFriendDm(friend.userId, 'Establish the direct route');
    await pump();
    const primer = a.chat.getState().chats[friend.userId].find((m: any) => m.text === 'Establish the direct route');
    expect(primer.st).toBe('delivered');

    a.radio.bridgeOnline = true;
    // A native link can be handed a frame while the friend cannot consume it yet.
    b.radio.setPublicChannel(null);
    const result = await a.nf.sendFriendDm(friend.userId, 'Local first');
    expect(result).toMatchObject({ ok: true, links: 1 });
    const item = Object.values(a.chat.getState().outbox).find((m: any) => m.userId === friend.userId) as { id: string; nextAt: number };
    expect(item).toBeDefined();
    expect(a.radio.bridged.filter((frame) => frame.id === item.id)).toHaveLength(0);

    await a.nf.flushFriendOutbox(item.nextAt + 1);
    expect(a.radio.bridged.filter((frame) => frame.id === item.id)).toHaveLength(1);
  });

  it('uses the internet immediately when an authenticated nearby friend has zero radio handoffs', async () => {
    const a = await makePhone(1453, 'A', 2453, true);
    const b = await makePhone(1454, 'B', 2454, true);
    link(a, b);
    await befriend(a, b);
    const friend = a.friends.getState().friends[0];

    await a.nf.sendFriendDm(friend.userId, 'Establish the direct route');
    await pump();
    a.radio.bridgeOnline = true;
    inRange = false;
    const result = await a.nf.sendFriendDm(friend.userId, 'Radio is gone');
    expect(result).toMatchObject({ ok: true, links: 1 });
    const message = a.chat.getState().chats[friend.userId].find((m: any) => m.text === 'Radio is gone');
    expect(a.radio.bridged.filter((frame) => frame.id === message.id)).toHaveLength(1);
  });

  it('skips the bridge when the authenticated receipt arrived before the radio call returned', async () => {
    const a = await makePhone(1455, 'A', 2455, true);
    const b = await makePhone(1456, 'B', 2456, true);
    link(a, b);
    await befriend(a, b);
    const friend = a.friends.getState().friends[0];
    a.radio.bridgeOnline = true;
    let finishSend!: () => void;
    a.radio.gate = new Promise<void>((resolve) => { finishSend = resolve; });
    const sending = a.nf.sendFriendDm(friend.userId, 'Confirmed before the radio returns');
    try {
      await pump();
      const sent = a.chat.getState().chats[friend.userId].find((m: any) => m.text === 'Confirmed before the radio returns');
      expect(sent.st).toBe('delivered');
      expect(a.chat.getState().outbox[sent.id]).toBeUndefined();
    } finally {
      finishSend();
    }
    await sending;
    expect(a.radio.bridged.filter((frame) => frame.fdm === 1)).toHaveLength(0);
  });

  it('a new friend appears in Chats right away (row per friend, no group)', () => {
    const { friendThreadRows, friendThreadId, friendUserIdFromThread } = require('@/features/nearby/friendThreads');
    const rows = friendThreadRows(
      [{ userId: 'U1', memberId: 5, displayName: 'Ali', addedAtMs: 10 }],
      { U1: [{ id: 'sys', mine: false, text: '', ts: 10, sys: 'added' }] },
      {},
      { empty: 'e2e', added: 'Friend added', you: 'You: ' },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'f:U1', title: 'Ali', preview: 'Friend added', unread: 0 });
    expect(friendUserIdFromThread(friendThreadId('U1'))).toBe('U1');
    const withMsg = friendThreadRows(
      [{ userId: 'U1', memberId: 5, displayName: 'Ali', addedAtMs: 10 }],
      { U1: [{ id: 'm', mine: false, text: 'hi', ts: 20, rxAt: 30 }] },
      { U1: 25 },
      { empty: 'e2e', added: 'Friend added', you: 'You: ' },
    );
    expect(withMsg[0]).toMatchObject({ preview: 'hi', unread: 1, lastMs: 30 });
  });

  it('is wired: Chats opens friend chat, Friends "Message" always opens friend chat, store persists request state', () => {
    const fs = require('fs');
    const path = require('path');
    const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
    expect(read('app/(tabs)/chat.tsx')).toContain("item.kind === 'friend'");
    expect(read('src/hooks/useThreads.ts')).toContain('friendThreadRows');
    const friends = read('app/(modals)/friends.tsx');
    expect(friends).not.toContain('/(tabs)/chat?dm=');
    const store = read('src/features/nearby/useFriendChatStore.ts');
    for (const k of ['requested: s.requested', 'requesterNearbyId: s.requesterNearbyId', 'outbox: s.outbox', 'myReqIds: s.myReqIds']) expect(store).toContain(k);
    // Without a group and with community relay off, a phone with friends still runs the radio (friend chat needs it).
    expect(read('src/engines/MeshSession.ts')).toMatch(/nearbyAllowed\(\) \|\| useFriendsStore\.getState\(\)\.friends\.length > 0/);
  });
});

describe('1.2.1 real names instead of "Guest-####" (t511u/t512u)', () => {
  it('the real profile name is never broadcast to strangers; only a CHOSEN nickname is announced', async () => {
    const a = await makePhone(1212, 'Mehboob Ali', 2011, true);
    expect(a.svc.myNearbyNick()).toBe('');
    const nearby = require('@/features/nearby/nearbyPolicy');
    const policy = require('@/features/nearby/nearbyFriendsPolicy');
    expect(policy.announcedNick('Traveller', 'custom', nearby.sanitizeNick)).toBe('Traveller');
    expect(policy.announcedNick('Guest-0042', 'generated', nearby.sanitizeNick)).toBe('');
    expect(policy.announcedNick('Guest-0042', 'custom', nearby.sanitizeNick)).toBe('');
    expect(policy.announcedNick('', 'unset', nearby.sanitizeNick)).toBe('');
    await (a.svc as { sendNearby?: (t: string) => Promise<unknown> }).sendNearby?.('hello room');
    for (const w of a.radio.sent) expect(JSON.stringify(w)).not.toContain('Mehboob');
    a.stop();
  });

  it('migration: a persisted Guest-#### from older builds is "generated", never treated as a chosen name', () => {
    const { migrateNickOrigin } = require('@/features/nearby/nearbyFriendsPolicy');
    expect(migrateNickOrigin('Guest-0042', undefined)).toEqual({ nick: 'Guest-0042', origin: 'generated' });
    expect(migrateNickOrigin('Ali', undefined)).toEqual({ nick: 'Ali', origin: 'custom' });
    expect(migrateNickOrigin('', undefined)).toEqual({ nick: '', origin: 'unset' });
    expect(migrateNickOrigin('Guest-0042', 'custom')).toEqual({ nick: 'Guest-0042', origin: 'generated' });
    let store: any;
    jest.isolateModules(() => {
      store = require('@/features/nearby/usePeopleNearbyStore').usePeopleNearbyStore;
    });
    const merged = store.persist.getOptions().merge({ nick: 'Guest-0042' }, store.getState());
    expect(merged.nickOrigin).toBe('generated');
    store.getState().setNick('Bilal');
    expect(store.getState().nickOrigin).toBe('custom');
    store.getState().setNick('');
    expect(store.getState().nickOrigin).toBe('unset');
  });

  it('People nearby shows a friend by their real name (never Guest-#### once known)', async () => {
    const { nearbyPersonName } = require('@/features/nearby/nearbyFriendsPolicy');
    expect(nearbyPersonName('', 'Ali Raza', 'Guest-0042')).toBe('Ali Raza');
    expect(nearbyPersonName('Ali', undefined, 'Guest-0042')).toBe('Ali');
    expect(nearbyPersonName('', undefined, 'Guest-0042')).toBe('Guest-0042');
    expect(nearbyPersonName('Ali', 'Member #77', 'Guest-0042')).toBe('Ali');

    const a = await makePhone(1313, 'Nadia', 2012, true);
    const b = await makePhone(1414, 'Kamran', 2013, true);
    link(a, b);
    await befriend(a, b);
    const bUser = a.friends.getState().friends[0].userId;
    // A learned which anonymous Nearby id is its friend Kamran (from the verified ack).
    expect(a.chat.getState().nearbyToUser[b.radio.nid]).toBe(bUser);
    a.stop();
    b.stop();
  });

  it('a friend who renames is shown with the new name (sealed name rides on each DM)', async () => {
    const a = await makePhone(1515, 'Fatima', 2014, true);
    const b = await makePhone(1616, 'Guest', 2015, true);
    link(a, b);
    await befriend(a, b);
    const bFriend = b.friends.getState().friends[0];
    b.app.setState({ profile: { ...b.app.getState().profile, displayName: 'Tariq Mahmood' } });
    await b.nf.sendFriendDm(bFriend.userId, 'new name');
    await pump();
    expect(a.friends.getState().friends[0].displayName).toBe('Tariq Mahmood');
    for (const w of b.radio.sent) expect(JSON.stringify(w)).not.toContain('Tariq');
    a.stop();
    b.stop();
  });
});

describe('11.7.1 ChatGPT P0 review: handshake, outbox, dedup, blocking', () => {
  it('ACK race: an ack that arrives while the request send is still in flight is accepted', async () => {
    const a = await makePhone(2101, 'Rabia', 2101, true);
    const b = await makePhone(2202, 'Saad', 2202, true);
    link(a, b);
    let release!: () => void;
    a.radio.gate = new Promise<void>((r) => (release = r));
    const pending = a.nf.sendNearbyFriendRequest(b.radio.nid);
    await pump();
    const incoming = b.friends.getState().requests.find((r: any) => r.direction === 'incoming');
    expect(incoming).toBeTruthy();
    b.friends.getState().acceptRequest(incoming.userId);
    a.radio.gate = null;
    await b.nf.sendNearbyFriendAck(incoming.userId);
    await pump();
    // The ack was processed before A's sendPublic returned.
    expect(a.friends.getState().friends.map((f: any) => f.displayName)).toEqual(['Saad']);
    release();
    expect((await pending).ok).toBe(true);
  });

  it('the handshake survives Nearby id rotation + restart through the random request id alone', async () => {
    const a = await makePhone(2303, 'Noor', 2303, true);
    const b = await makePhone(2404, 'Faisal', 2404, true);
    link(a, b);
    await a.nf.sendNearbyFriendRequest(b.radio.nid);
    await pump();
    const req = a.radio.sent.find((w: any) => w.fr === 'req') as any;
    expect(req.q).toMatch(/^[0-9a-f]{32}$/);
    const incoming = b.friends.getState().requests.find((r: any) => r.direction === 'incoming');
    restart(a, 2999);
    restart(b, 2998);
    // Even the old Nearby-id bookkeeping is gone: only the persisted request id can match the ack.
    a.chat.setState({ requested: {}, myReqIds: {} });
    b.friends.getState().acceptRequest(incoming.userId);
    await b.nf.sendNearbyFriendAck(incoming.userId);
    await pump();
    const ack = b.radio.sent.find((w: any) => w.fr === 'ack') as any;
    expect(ack.q).toBe(req.q);
    expect(a.friends.getState().friends.map((f: any) => f.displayName)).toEqual(['Faisal']);
    expect(a.chat.getState().pendingReqs[req.q]).toBeUndefined();
  });

  it('an ack that does not answer one of OUR requests never adds a friend (no friend injection)', async () => {
    const a = await makePhone(2505, 'Iqra', 2505, true);
    const b = await makePhone(2606, 'Kashif', 2606, true);
    const c = await makePhone(2707, 'Stranger', 2707, true);
    link(a, b);
    link(a, c);
    await a.nf.sendNearbyFriendRequest(b.radio.nid);
    await pump();
    const aUserId = b.friends.getState().requests.find((r: any) => r.direction === 'incoming').userId;
    // C saw A's request and answers it itself, once with a made-up request id and once with B's id as rid.
    c.friends.setState({ friends: [{ userId: aUserId, memberId: 2505, displayName: 'Iqra', role: 'pilgrim', ed25519PublicKeyHex: '', addedAtMs: 1 }] });
    for (const extra of [{ requesterQ: { [aUserId]: 'f'.repeat(32) } }, { requesterRid: { [aUserId]: b.radio.nid } }]) {
      c.chat.setState({ requesterNearbyId: { [aUserId]: a.radio.nid }, requesterQ: {}, requesterRid: {}, ...extra });
      await c.nf.sendNearbyFriendAck(aUserId);
      await pump();
    }
    expect(a.friends.getState().friends).toHaveLength(0);
  });

  it('a send with links == 0 is NOT marked sent; it stays queued and goes out later', async () => {
    const a = await makePhone(2707, 'Huma', 2707, true);
    const b = await makePhone(2808, 'Adeel', 2808, true);
    link(a, b);
    await befriend(a, b);
    const aFriend = a.friends.getState().friends[0];
    inRange = false;
    const res = await a.nf.sendFriendDm(aFriend.userId, 'queued one');
    expect(res).toEqual({ ok: true, links: 0, queued: true });
    const m = a.chat.getState().chats[aFriend.userId].find((x: any) => x.mine);
    expect(m.st).toBe('pending');
    expect(Object.keys(a.chat.getState().outbox)).toHaveLength(1);
  });

  it('outbox: 2 s exponential back-off with jitter capped at 5 min, 72 h give-up, 50 per friend / 200 per phone', async () => {
    const P = require('@/features/nearby/nearbyFriendsPolicy');
    expect(P.outboxRetryDelay(1, 0.5)).toBe(2000);
    expect(P.outboxRetryDelay(2, 0.5)).toBe(4000);
    expect(P.outboxRetryDelay(1, 0)).toBe(1600);
    expect(P.outboxRetryDelay(1, 0.999)).toBeLessThanOrEqual(2400);
    expect(P.outboxRetryDelay(30, 0.999)).toBe(300000);
    expect(P.OUTBOX_GIVE_UP_MS).toBe(72 * 3600 * 1000);
    const box: Record<string, any> = {};
    for (let i = 0; i < 50; i++) box[`m${i}`] = { id: `m${i}`, userId: 'U1', firstAt: i, tries: 1, nextAt: 0 };
    expect(P.outboxHasRoom(box, 'U1')).toBe(false);
    expect(P.outboxHasRoom(box, 'U2')).toBe(true);
    for (let i = 0; i < 150; i++) box[`n${i}`] = { id: `n${i}`, userId: `V${i}`, firstAt: i, tries: 1, nextAt: 0 };
    expect(P.outboxHasRoom(box, 'U3')).toBe(false);

    const a = await makePhone(2909, 'Sana', 2909, true);
    const b = await makePhone(3010, 'Talha', 3010, true);
    link(a, b);
    await befriend(a, b);
    const aFriend = a.friends.getState().friends[0];
    inRange = false;
    for (let i = 0; i < 50; i++) expect((await a.nf.sendFriendDm(aFriend.userId, `m${i}`)).ok).toBe(true);
    expect(await a.nf.sendFriendDm(aFriend.userId, 'one too many')).toEqual({ ok: false, reason: 'queue_full' });
    // After 72 h without a receipt the message shows as failed (tap to retry), never silently lost.
    await a.nf.flushFriendOutbox(Date.now() + P.OUTBOX_GIVE_UP_MS + 1000);
    expect(a.chat.getState().chats[aFriend.userId].filter((m: any) => m.mine).every((m: any) => m.st === 'failed')).toBe(true);
    expect(Object.keys(a.chat.getState().outbox)).toHaveLength(0);
  });

  it('a re-sent DM is stored once, even after a restart and after the chat was cleared (persistent dedup)', async () => {
    const a = await makePhone(3111, 'Mariam', 3111, true);
    const b = await makePhone(3212, 'Junaid', 3212, true);
    link(a, b);
    await befriend(a, b);
    const aFriend = a.friends.getState().friends[0];
    const bFriend = b.friends.getState().friends[0];
    await a.nf.sendFriendDm(aFriend.userId, 'only once');
    await pump();
    const dm = a.radio.sent.find((w: any) => w.fdm === 1) as any;
    restart(b, 3999);
    b.chat.getState().clearChat(bFriend.userId);
    b.nf.handleNearbyFriendBody(JSON.parse(JSON.stringify(dm)), a.radio.nid);
    b.nf.handleNearbyFriendBody(JSON.parse(JSON.stringify(dm)), a.radio.nid);
    await pump();
    expect(textsOf(b, bFriend.userId)).toEqual([]);
    expect(b.chat.getState().seen[dm.id]).toBeDefined();
  });

  it('alerts once for a durable background friend text and skips foreground messages and replays', async () => {
    const a = await makePhone(4721, 'Mariam', 4721, true);
    const b = await makePhone(4722, 'Junaid', 4722, true);
    link(a, b);
    await befriend(a, b);
    const destination = a.friends.getState().friends[0].userId;
    const sender = b.friends.getState().friends[0].userId;
    b.setBackground(true);
    try {
      expect((await a.nf.sendFriendDm(destination, 'background fixture')).ok).toBe(true);
      await pump();
      expect(textsOf(b, sender)).toContain('background fixture');
      expect(b.incomingAlert).toHaveBeenCalledTimes(1);
      expect(b.incomingAlert).toHaveBeenCalledWith(expect.objectContaining({
        thread: 'f:' + sender, text: 'background fixture', kind: 'text', isMine: false,
      }));
      const frame = a.radio.sent.find((w: any) => w.fdm === 1);
      b.nf.handleNearbyFriendBody(JSON.parse(JSON.stringify(frame)), a.radio.nid);
      await pump();
      b.setBackground(false);
      expect((await a.nf.sendFriendDm(destination, 'foreground fixture')).ok).toBe(true);
      await pump();
      expect(textsOf(b, sender)).toContain('foreground fixture');
      expect(b.incomingAlert).toHaveBeenCalledTimes(1);
    } finally {
      b.setBackground(false);
    }
  });

  it('messages from a blocked friend are rejected', async () => {
    const a = await makePhone(3313, 'Kiran', 3313, true);
    const b = await makePhone(3414, 'Waqas', 3414, true);
    link(a, b);
    await befriend(a, b);
    const aFriend = a.friends.getState().friends[0];
    const bFriend = b.friends.getState().friends[0];
    b.friends.getState().blockUser({ userId: bFriend.userId, memberId: bFriend.memberId, displayName: bFriend.displayName });
    await a.nf.sendFriendDm(aFriend.userId, 'you blocked me');
    await pump();
    expect(textsOf(b, bFriend.userId)).toEqual([]);
    // No receipt from a phone that blocked us: the message is not shown as delivered.
    expect(a.chat.getState().chats[aFriend.userId].find((m: any) => m.mine).st).not.toBe('delivered');
  });
});


describe('friend request with no radio handoff', () => {
  it('does not leave a sent request when no links accept the broadcast', async () => {
    const a = await makePhone(61001, 'Amina', 61001, true);
    const result = await a.nf.sendNearbyFriendRequest(61002);
    expect(result).toEqual({ ok: false, reason: 'radio' });
    expect(a.chat.getState().requested[61002]).toBeUndefined();
    expect(Object.keys(a.chat.getState().pendingReqs)).toHaveLength(0);
  });

  it('allows a user retry as soon as a zero-handoff peer reconnects', async () => {
    const a = await makePhone(63001, 'Amina', 63001, true);
    const b = await makePhone(63002, 'Bilal', 63002, true);
    expect(await a.nf.sendNearbyFriendRequest(b.radio.nid)).toEqual({ ok: false, reason: 'radio' });
    link(a, b);
    await befriend(a, b);
    expect(a.friends.getState().friends[0]?.displayName).toBe('Bilal');
    expect(await a.nf.sendNearbyFriendRequest(b.radio.nid)).toEqual({ ok: false, reason: 'rate' });
  });

  it('charges zero-handoff attempts against the global spam limit', async () => {
    const a = await makePhone(64001, 'Amina', 64001, true);
    for (let i = 0; i < 5; i++) {
      const target = 64002 + i;
      expect(await a.nf.sendNearbyFriendRequest(target)).toEqual({ ok: false, reason: 'radio' });
      expect(await a.nf.sendNearbyFriendRequest(target)).toEqual({ ok: false, reason: 'radio' });
      expect(await a.nf.sendNearbyFriendRequest(target)).toEqual({ ok: false, reason: 'rate' });
    }
    expect(await a.nf.sendNearbyFriendRequest(64009)).toEqual({ ok: false, reason: 'rate' });
  });

  it('clears only the failed request and preserves newer state', async () => {
    const a = await makePhone(62001, 'Amina', 62001, true);
    const st = a.chat.getState();
    st.notePendingReq('old', { nid: 62002, myNid: 62001, at: 100, expiresAt: 10000 });
    st.noteRequested(62002, 100, 62001);
    st.noteRequested(62002, 200, 62001);
    st.failPendingReq('old');
    expect(a.chat.getState().requested[62002]).toBe(200);
    expect(a.chat.getState().pendingReqs.old).toBeUndefined();
  });
});


describe('authenticated friend identity across discovery-id reuse', () => {
  it('retires the last direct sample on a verified rotation but keeps an unrelated same-name person', () => {
    jest.isolateModules(() => {
      const chat = require('@/features/nearby/useFriendChatStore').useFriendChatStore;
      const people = require('@/features/nearby/usePeopleNearbyStore').usePeopleNearbyStore;
      const now = Date.now();
      const sample = (id: number, time: number, token?: string) => {
        chat.getState().observeAnonymousId(id,time,token);
        people.getState().notePerson({senderKey:'m'+id,nick:'Bilal',lastSeen:time,hops:1,app:'rm'});
      };
      chat.getState().noteNearbyUser(301,'peer-a',now-3000,'route-1');
      sample(301,now-2400,'route-1');
      sample(302,now-2200,'route-2');
      expect(people.getState().people.m301).toBeDefined();
      chat.getState().noteNearbyUser(303,'peer-a',now-2000,'route-3');
      expect(people.getState().people.m301).toBeUndefined();
      expect(people.getState().people.m302).toBeDefined();
      expect(chat.getState().nearbyToUser[301]).toBeUndefined();
      expect(chat.getState().nearbyToUser[303]).toBe('peer-a');
      sample(303,now-1800,'route-3');
      sample(303,now-1500);
      chat.getState().noteNearbyUser(304,'peer-a',now-1000,'route-4');
      expect(people.getState().people.m303).toBeDefined();
      sample(304,now-500,'different-person');
      chat.getState().noteNearbyUser(305,'peer-a',now,'route-5');
      expect(people.getState().people.m304).toBeDefined();
      chat.getState().observeAnonymousId(305,now+65_000,'route-5');
      chat.getState().observeAnonymousId(305,now+95_001,'route-5');
      expect(chat.getState().nearbyToUser[305]).toBeUndefined();
    });
  });

  it('expires presentation bindings without updating the other same-name contact', async () => {
    const a = await makePhone(30001, 'Anna', 30001, true);
    const state = a.chat.getState();
    state.noteNearbyUser(42, 'signed-A', 1000, 'session-1');
    state.observeAnonymousId(42, 2000, 'session-2');
    expect(a.chat.getState().nearbyToUser[42]).toBeUndefined();
    state.noteNearbyUser(42, 'signed-B', 3000);
    state.observeAnonymousId(42, 3000 + 95_001);
    expect(a.chat.getState().nearbyToUser[42]).toBeUndefined();
    const common = { memberId: 42, displayName: 'Bilal', role: 'pilgrim', addedAtMs: 100, lastSeenMs: 100 };
    a.friends.setState({ friends: [{ ...common, userId: 'signed-A' }, { ...common, userId: 'signed-B' }] });
    a.friends.getState().updateFriendLastSeen('signed-B', 5000);
    expect(a.friends.getState().friends.map((f: any) => f.lastSeenMs)).toEqual([100, 5000]);
    a.friends.getState().updateFriendLastSeen(42, 6000);
    expect(a.friends.getState().friends.map((f: any) => f.lastSeenMs)).toEqual([100, 5000]);
  });

  it('keeps history and queued messages with the friend when an unrelated same-name phone takes the old id', async () => {
    const a = await makePhone(31001, 'Anna', 31001, true);
    const b = await makePhone(31002, 'Bilal', 31002, true);
    link(a, b);
    await befriend(a, b);
    const stable = a.friends.getState().friends[0].userId;
    const receiver = b.friends.getState().friends[0].userId;
    const oldId = b.radio.nid;
    await b.nf.sendFriendDm(receiver, 'original thread');
    await pump();
    inRange = false;
    await a.nf.sendFriendDm(stable, 'while disconnected');
    const queued = Object.values(a.chat.getState().outbox).find((item: any) => item.userId === stable);
    expect(queued).toBeDefined();
    restart(b, 31003);
    inRange = true;
    await b.nf.sendFriendDm(receiver, 'same friend, new link');
    await pump();
    expect(a.chat.getState().nearbyToUser[b.radio.nid]).toBe(stable);
    expect(a.chat.getState().nearbyToUser[oldId]).toBeUndefined();
    expect(a.chat.getState().requested[oldId]).toBeUndefined();
    const stranger = await makePhone(oldId, 'Bilal', 32000, true);
    link(a, stranger);
    await stranger.svc.sendPresence(true);
    await pump();
    expect(a.chat.getState().nearbyToUser[oldId]).toBeUndefined();
    expect(textsOf(a, stable)).toEqual(['original thread', 'same friend, new link']);
    await a.nf.flushFriendOutbox(Date.now(), true);
    await pump();
    expect(textsOf(b, receiver)).toContain('while disconnected');
    expect(stranger.friends.getState().friends).toHaveLength(0);
    expect(Object.values(stranger.chat.getState().chats)).toHaveLength(0);
    expect(a.friends.getState().friends).toHaveLength(1);

    // A genuine encrypted message delivered by the internet bridge still belongs in the same thread.
    // Its envelope sender id provides no evidence that the phone owning that number is nearby.
    inRange = false;
    a.radio.bridgeOnline = true;
    await b.nf.sendFriendDm(receiver, 'over the bridge');
    const wires = b.radio.sent.filter(w => w.fdm === 1);
    const wire = wires[wires.length - 1]!;
    a.nf.handleNearbyFriendBody(wire, oldId, Date.now(), 2, 'internet');
    await pump();
    expect(textsOf(a, stable)).toContain('over the bridge');
    expect(a.radio.bridged.some(frame => frame.fdr === 1 && frame.id === wire.id)).toBe(true);
    expect(a.chat.getState().nearbyToUser[oldId]).toBeUndefined();
    expect(a.chat.getState().nearbyToUser[b.radio.nid]).toBe(stable);
  });
});
// isolateModules reads the flags at module initialization, just as an APK bundle would.
function withReceiptBuild(privateRequests: boolean): void {
  const names = ['EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS', 'EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS'] as const;
  const previous = names.map(name => process.env[name]);
  beforeEach(() => {
    process.env[names[0]] = '1';
    process.env[names[1]] = privateRequests ? '1' : '0';
  });
  afterEach(() => {
    names.forEach((name, index) => {
      if (previous[index] === undefined) delete process.env[name];
      else process.env[name] = previous[index];
    });
  });
}

describe('opt-in authenticated request receipt and recovery', () => {
  withReceiptBuild(false);

  it('retries a lost request after sender restart and proves storage independently of acceptance', async () => {
    const disk = new Map<string,string>();
    const a = await makePhone(11001, 'Anna', 11001, true, disk);
    const bDisk = new Map<string,string>();
    const b = await makePhone(12001, 'Bilal', 12001, true, bDisk);
    link(a, b);
    await b.svc.sendPresence(true);
    await pump();
    const initial = a.radio.sendPublic.bind(a.radio);
    a.radio.sendPublic = async body => (body as any).fr === 'req'
      ? { links: 1, frameId: 'lost', senderId: a.radio.nid } : initial(body);
    expect((await a.nf.sendNearbyFriendRequest(b.radio.nid)).ok).toBe(true);
    const q = Object.keys(a.chat.getState().pendingReqs)[0]!;
    const started = a.chat.getState().pendingReqs[q];
    expect(started.retry.attempts).toBe(1);
    expect(b.friends.getState().requests).toHaveLength(0);
    a.stop();
    const fresh = await makePhone(11002, 'Anna', 11001, true, disk);
    b.radio.peers = [];
    link(fresh, b);
    await b.svc.sendPresence(true);
    await pump();
    // Reopen the per-device keys as a real cold start does.
    await fresh.nf.refreshFriendBridgeTags();
    await b.nf.refreshFriendBridgeTags();
    fresh.nf.handleNearbyFriendBody({ pub: 1, frStored: 1, q, sig: '00'.repeat(64) }, b.radio.nid);
    expect(fresh.chat.getState().pendingReqs[q].retry.receivedAt).toBeUndefined();
    await fresh.nf.flushFriendOutbox(started.at + 3000, true);
    await pump();
    expect(b.friends.getState().requests).toHaveLength(1);
    const request = fresh.radio.sent.find(w => w.fr === 'req')!;
    expect(fresh.chat.getState().pendingReqs[q].retry.receivedAt).toEqual(expect.any(Number));
    expect(fresh.friends.getState().friends).toHaveLength(0);
    b.nf.handleNearbyFriendBody(request, fresh.radio.nid);
    await pump();
    expect(b.friends.getState().requests).toHaveLength(1);
    const from = b.friends.getState().requests[0].userId;
    b.stop();
    const restartedB = await makePhone(12002, 'Bilal', 12001, true, bDisk);
    await restartedB.nf.refreshFriendBridgeTags();
    fresh.radio.peers = [];
    link(fresh, restartedB);
    const original = restartedB.radio.sendPublic.bind(restartedB.radio);
    const acks: any[] = [];
    restartedB.radio.sendPublic = async (body: any) => {
      if (body.fr !== 'ack') return original(body);
      acks.push(body);
      return { links: 1, frameId: 'ack', senderId: restartedB.radio.nid };
    };
    expect(restartedB.friends.getState().acceptRequest(from)).toBeTruthy();
    await restartedB.nf.sendNearbyFriendAck(from);
    expect(acks[0].approval).toMatch(/^[0-9a-f]{128}$/);
    fresh.nf.handleNearbyFriendBody({ ...acks[0], approval: undefined }, restartedB.radio.nid);
    fresh.nf.handleNearbyFriendBody({ ...acks[0], approval: undefined, q: undefined }, restartedB.radio.nid);
    expect(fresh.friends.getState().friends).toHaveLength(0);
    fresh.nf.handleNearbyFriendBody(acks[0], restartedB.radio.nid);
    await pump();
    expect(fresh.friends.getState().friends[0]?.displayName).toBe('Bilal');
    expect(fresh.chat.getState().pendingReqs[q]).toBeUndefined();
  });

  it('deduplicates manual retries, stops at the attempt cap, and requires reselect after receiver session rotation', async () => {
    const a = await makePhone(13001, 'Anna', 13001, true, new Map());
    const b = await makePhone(14001, 'Bilal', 14001, true, new Map());
    link(a,b);
    await b.svc.sendPresence(true);
    await pump();
    let attempts = 0;
    const original = a.radio.sendPublic.bind(a.radio);
    a.radio.sendPublic = async (body: any) => {
      if (body.fr !== 'req') return original(body);
      attempts++;
      return { links: 0, frameId: 'f', senderId: a.radio.nid };
    };
    expect(await a.nf.sendNearbyFriendRequest(b.radio.nid)).toEqual({ok:false,reason:'queued'});
    const [q] = Object.keys(a.chat.getState().pendingReqs);
    const at = a.chat.getState().pendingReqs[q!].at;
    expect(await a.nf.sendNearbyFriendRequest(b.radio.nid)).toEqual({ok:false,reason:'queued'});
    expect(Object.keys(a.chat.getState().pendingReqs)).toEqual([q]);
    expect(attempts).toBe(1);
    expect(a.chat.getState().pendingReqs[q!].retry).toMatchObject({ attempts: 0, zeroHandoffs: 1 });
    await a.nf.retryFriendRequests(at+2000,true);
    await a.nf.retryFriendRequests(at+2100,true);
    expect(attempts).toBe(2);
    await a.nf.retryFriendRequests(at+12000,false);
    await a.nf.retryFriendRequests(at+30000,true);
    expect(attempts).toBe(3);
    const c = await makePhone(14001, 'Bilal', 14001, true, new Map());
    a.radio.peers = [];
    link(a,c);
    await c.svc.sendPresence(true);
    await pump();
    // A colliding anonymous id and display name never substitutes a new key for the queued one.
    const preserved = a.chat.getState().pendingReqs[q!];
    a.chat.getState().notePendingReq(q!, { ...preserved, retry: { ...preserved.retry, attempts: 1 } });
    await a.nf.retryFriendRequests(at+45000,true);
    expect(attempts).toBe(3);
  });

  it('does not transmit a negotiated request when the write-ahead record fails readback', async () => {
    class FailingDisk extends Map<string,string> {
      set(key: string, value: string): this {
        if (key.includes('friend-chat') && Object.keys(JSON.parse(value).state.pendingReqs ?? {}).length) return this;
        return super.set(key, value);
      }
    }
    const a = await makePhone(15001, 'Anna', 15001, true, new FailingDisk());
    const b = await makePhone(16001, 'Bilal', 16001, true, new Map());
    link(a,b);
    await b.svc.sendPresence(true);
    await pump();
    expect((await a.nf.sendNearbyFriendRequest(b.radio.nid)).ok).toBe(false);
    expect(a.radio.sent.some(w => w.fr === 'req')).toBe(false);
  });
  it('withdraws the anonymous receipt key on visibility changes', async () => {
    const a = await makePhone(17001, 'Anna', 17001, true, new Map());
    const b = await makePhone(18001, 'Bilal', 18001, true, new Map());
    link(a,b);
    await b.svc.sendPresence(true);
    await pump();
    const firstKey = b.radio.sent.find(w => w.here)?.rk;
    expect(firstKey).toMatch(/^[0-9a-f]{64}$/);
    b.app.setState({ visibility: 'hidden' });
    await a.nf.sendNearbyFriendRequest(b.radio.nid);
    await pump();
    expect(b.friends.getState().requests).toHaveLength(0);
    expect(b.radio.sent.some(w => w.frStored)).toBe(false);
    b.app.setState({ visibility: 'everyone' });
    await b.svc.sendPresence(true);
    await pump();
    const visible = b.radio.sent.filter(w => w.here);
    expect(visible[visible.length - 1]!.rk).not.toBe(firstKey);
  });
  it('returns confirmed only for the matching acceptance when a zero native count arrives late', async () => {
    const a = await makePhone(19001, 'Anna', 19001, true, new Map());
    const b = await makePhone(20001, 'Bilal', 20001, true, new Map());
    link(a,b);
    await b.svc.sendPresence(true);
    await b.nf.refreshFriendBridgeTags();
    await pump();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const original = a.radio.sendPublic.bind(a.radio);
    a.radio.sendPublic = async (body: any) => {
      const sent = await original(body);
      if (body.fr !== 'req') return sent;
      await gate;
      return { links: 0, frameId: 'f', senderId: a.radio.nid };
    };
    const sending = a.nf.sendNearbyFriendRequest(b.radio.nid);
    await pump();
    const incoming = b.friends.getState().requests[0];
    expect(incoming).toBeTruthy();
    b.friends.getState().acceptRequest(incoming.userId);
    await b.nf.sendNearbyFriendAck(incoming.userId);
    await pump();
    expect(Object.keys(a.chat.getState().pendingReqs)).toHaveLength(0);
    release();
    expect(await sending).toEqual({ ok: true, links: 0, confirmed: true });
  });
});

describe('private one-hop friend requests across recipient process death', () => {
  withReceiptBuild(true);
  it.each([true, false])('preserves signed receipt interoperability with one older build (private sender %s)', async privateSender => {
    process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS = privateSender ? '1' : '0';
    const a = await makePhone(45001, 'Anna', 45001, true, new Map());
    process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS = privateSender ? '0' : '1';
    const b = await makePhone(45002, 'Sam', 45002, true, new Map());
    link(a,b);
    await b.svc.sendPresence(true);
    await pump();
    await a.nf.sendNearbyFriendRequest(b.radio.nid);
    await pump();
    const request = a.radio.sent.find(x => x.fr === 'req')!;
    expect(request.binding).toBeDefined();
    expect(a.chat.getState().pendingReqs[request.q as string].retry.receivedAt).toEqual(expect.any(Number));
    expect(b.friends.getState().requests).toHaveLength(1);
    expect(a.friends.getState().friends).toHaveLength(0);
    const from = b.friends.getState().requests[0].userId;
    expect(b.friends.getState().acceptRequest(from)).toBeTruthy();
    await b.nf.sendNearbyFriendAck(from);
    await pump();
    expect(a.friends.getState().friends).toHaveLength(1);
  });
  it('grants the exact request only for a signed receipt on the current Nearby generation and confirms durable acceptance', async () => {
    const a = await makePhone(45101,'Requester',45101,true,new Map());
    const b = await makePhone(45102,'Responder',45102,true,new Map());
    link(a,b);
    const binding = '1'.repeat(64);
    a.radio.routes.set(b.radio,{token:'local-a',binding});
    b.radio.routes.set(a.radio,{token:'local-b',binding});
    b.radio.dropScoped = true;
    await b.svc.sendPresence(true);
    await pump();
    expect((await a.nf.sendNearbyFriendRequest(b.radio.nid)).ok).toBe(true);
    await pump();
    const q = Object.keys(a.chat.getState().pendingReqs)[0]!;
    const received = b.friends.getState().requests[0];
    const sent = b.radio.scopedSent[0]!;
    expect(sent.wire).toMatchObject({frBox:'reply'});
    expect(Object.keys(sent.wire)).not.toContain('q');
    expect(a.chat.getState().pendingReqs[q].retry.receivedAt).toBeUndefined();
    // A replay of the genuine encrypted receipt on a different authenticated link cannot establish a permit.
    a.radio.routes.set(b.radio,{token:'replacement',binding:'2'.repeat(64)});
    a.nf.handlePrivateFriendBox(sent.wire,b.radio.nid,Date.now(),'nearby','replacement',true);
    await pump();
    expect(a.nf.friendContinuationAdmission('replacement',Date.now()).permit).toBeUndefined();
    expect(a.chat.getState().pendingReqs[q].retry.receivedAt).toBeUndefined();
    a.radio.routes.set(b.radio,{token:'local-a',binding});
    a.nf.handlePrivateFriendBox(sent.wire,b.radio.nid,Date.now(),'nearby','local-a',true);
    await pump();
    expect(a.nf.friendContinuationAdmission('local-a',Date.now()).permit?.requestId).toBe(q);
    expect(a.chat.getState().pendingReqs[q].retry.receivedAt).toEqual(expect.any(Number));
    expect(a.friends.getState().friends).toHaveLength(0);
    expect(b.friends.getState().acceptRequest(received.userId)).toBeTruthy();
    await b.nf.sendNearbyFriendAck(received.userId);
    await pump();
    const acceptance = b.radio.scopedSent.find(x=>x.requestId===q)!;
    expect(acceptance).toBeTruthy();
    a.nf.handlePrivateFriendBox(acceptance.wire,b.radio.nid,Date.now(),'nearby','local-a',
      {requestId:'0'.repeat(32)});
    await pump();
    expect(a.friends.getState().friends).toHaveLength(0);
    a.nf.handlePrivateFriendBox(acceptance.wire,b.radio.nid,Date.now(),'nearby','local-a',
      {requestId:q});
    await pump();
    expect(a.friends.getState().friends).toHaveLength(1);
    expect(b.chat.getState().pendingAcks[received.userId]).toBeUndefined();

    a.app.setState({visibility:'hidden'});
    expect(a.nf.friendContinuationAdmission('local-a',Date.now()).permit).toBeUndefined();
    a.app.setState({visibility:'everyone'});
    a.nf.handlePrivateFriendBox(sent.wire,b.radio.nid,Date.now(),'nearby','local-a',true);
    await pump();
    expect(a.nf.friendContinuationAdmission('local-a',Date.now()).permit).toBeUndefined();
  });

  async function prepare() {
    const a = await makePhone(41001, 'Anna', 41001, true, new Map());
    const disk = new Map<string, string>();
    const b = await makePhone(42001, 'Sam', 42001, true, disk);
    link(a, b);
    await b.svc.sendPresence(true);
    await pump();
    expect(b.radio.sent.find(x => x.here)).toMatchObject({ rb: 1 });
    b.radio.running = false; // process death before a single request is stored
    expect(await a.nf.sendNearbyFriendRequest(b.radio.nid)).toEqual({ ok: false, reason: 'queued' });
    const q = Object.keys(a.chat.getState().pendingReqs)[0]!;
    const body = a.radio.sent.find(x => x.frBox === 'request')!;
    expect(body).toBeDefined();
    expect(b.friends.getState().requests).toHaveLength(0);
    return { a, b, disk, q, body };
  }

  it('a bridge reservation reaches the genuine private request even after generic box inspection is exhausted', async () => {
    const { a, disk, body } = await prepare();
    const fresh = await makePhone(42002, 'Sam', 42001, true, disk);
    const now = Date.now();
    const tampered = { ...body, s: { ...(body.s as any), m: 'AAAAAAAAAAAAAAAAAAAAAA==' } };
    for (let n = 0; n < 16; n++) fresh.nf.handleNearbyFriendBody(tampered, a.radio.nid, now, 1, 'nearby');
    fresh.nf.handleNearbyFriendBody({ ...body, reservation: true }, a.radio.nid, now, 1, 'nearby');
    await pump();
    expect(fresh.friends.getState().requests).toHaveLength(0);
    const refused = jest.fn(() => false);
    fresh.nf.handlePrivateFriendBox(body, a.radio.nid, now, 'nearby', undefined, refused);
    await pump();
    expect(refused).toHaveBeenCalledTimes(1);
    expect(fresh.friends.getState().requests).toHaveLength(0);
    fresh.nf.handlePrivateFriendBox(body, a.radio.nid, now, 'nearby', undefined, true);
    await pump();
    expect(fresh.friends.getState().requests).toHaveLength(1);
  });

  it('allows one durable early retry on a fresh direct contact and preserves the pinned target and retry cap', async () => {
    const { a, b, q } = await prepare();
    const st = a.chat.getState(), pending = st.pendingReqs[q];
    const at = pending.at + 4000;
    st.notePendingReq(q, { ...pending, retry: { ...pending.retry, attempts: 3, zeroHandoffs: 0, lastAt: at - 1000, nextAt: at + 10000 } });
    const wrong = await makePhone(44001, 'Sam', 44001, true, new Map());
    a.radio.peers = [];
    link(a, wrong);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(at);
    try {
      await wrong.svc.sendPresence(true);
      await pump();
      const early = a.chat.getState().pendingReqs[q];
      expect(early.retry).toMatchObject({ attempts: 4, earlyWake: true, proof: pending.retry.proof });
      expect(early.nid).toBe(b.radio.nid);
      expect(wrong.friends.getState().requests).toHaveLength(0);
      clock.mockReturnValue(at + 1000);
      await wrong.svc.sendPresence(true);
      await a.nf.retryFriendRequests(Date.now(), true, undefined, true);
      expect(a.chat.getState().pendingReqs[q].retry.attempts).toBe(4);
      expect(a.chat.getState().pendingReqs[q].retry.receivedAt).toBeUndefined();
    } finally { clock.mockRestore(); }
  });

  it('wakes only a pending acceptance after a fresh authenticated one-hop LAN receipt', async () => {
    const { a, b, q } = await prepare();
    b.radio.running = true;
    await a.nf.retryFriendRequests(a.chat.getState().pendingReqs[q].at + 2500, true);
    await pump();
    const [request] = b.friends.getState().requests;
    expect(b.friends.getState().acceptRequest(request.userId)).toBeTruthy();
    const original = a.radio.sendPublic.bind(a.radio);
    let dropConfirmation = true;
    const receipts: Record<string, unknown>[] = [];
    a.radio.sendPublic = async wire => {
      const body = wire as Record<string, unknown>;
      if (body.fdr === 1) receipts.push(body);
      if (body.fdr === 1 || (dropConfirmation && body.frBox === 'reply')) {
        return { links: 1, frameId: 'held', senderId: a.radio.nid };
      }
      return original(wire);
    };
    await b.nf.sendNearbyFriendAck(request.userId);
    await pump();
    dropConfirmation = false;
    const accepted = b.chat.getState().pendingAcks[request.userId];
    expect(accepted.q).toBe(q);
    const now = accepted.lastAt + 2000;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    try {
      b.chat.getState().setPendingAck(request.userId, { ...accepted, nextAt: now + 60000 });
      await b.nf.sendFriendDm(request.userId, 'relay acknowledgement');
      await b.nf.sendFriendDm(request.userId, 'local acknowledgement');
      await pump();
      expect(receipts).toHaveLength(2);
      const hear = (wire: object, hops: number, transport: string) => b.nf.handleNearbyFriendBody(wire, a.radio.nid, now, hops, transport);
      hear({ ...receipts[1], s: { v: 2, n: '', c: '', m: '' } }, 1, 'lan_udp');
      hear(receipts[0]!, 2, 'lan_udp');
      hear(receipts[0]!, 1, 'lan_udp'); // Already consumed, so this copy proves no fresh contact.
      expect(b.chat.getState().pendingAcks[request.userId].nextAt).toBe(now + 60000);
      hear(receipts[1]!, 1, 'lan_udp');
      expect(b.chat.getState().pendingAcks[request.userId]).toMatchObject({ q, nextAt: now, lastWakeAt: now });
      // The rescheduled timer delivers the signed acceptance without a poll or a native connected event.
      await new Promise<void>(resolve => setTimeout(resolve, 10));
      await pump();
      expect(b.chat.getState().pendingAcks[request.userId]).toBeUndefined();
    } finally { clock.mockRestore(); }
  });

  it('charges no successful attempt on a zero-link acceptance and requires the signed final confirmation', async () => {
    const { a, b, q } = await prepare();
    b.radio.running = true;
    await a.nf.retryFriendRequests(a.chat.getState().pendingReqs[q].at + 2_500, true);
    await pump();
    const [request] = b.friends.getState().requests;
    expect(b.friends.getState().acceptRequest(request.userId)).toBeTruthy();
    const send = b.radio.sendPublic.bind(b.radio);
    let handoffs = 0;
    b.radio.sendPublic = async wire => {
      if ((wire as any).frBox === 'reply' && handoffs++ < 2) {
        return { links: handoffs === 1 ? 0 : 1, frameId: 'lost', senderId: b.radio.nid };
      }
      return send(wire);
    };
    expect(await b.nf.sendNearbyFriendAck(request.userId)).toBe(false);
    const first = b.chat.getState().pendingAcks[request.userId];
    expect(first).toMatchObject({ q, tries: 0, misses: 1 });
    expect(first.lastAt).toBeDefined();
    expect(await b.nf.flushPrivateFriendAcks(first.lastAt! + 950, true)).toBe(true);
    const waiting = b.chat.getState().pendingAcks[request.userId];
    expect(waiting).toMatchObject({ q, tries: 1, misses: 0 });
    expect(a.friends.getState().friends).toHaveLength(0);
    expect(await b.nf.flushPrivateFriendAcks(waiting.nextAt)).toBe(true);
    await pump();
    expect(a.friends.getState().friends).toHaveLength(1);
    expect(b.chat.getState().pendingAcks[request.userId]).toBeUndefined();
    expect(handoffs).toBe(3);
  });

  it('recovers privately on a new id, rejects the wrong phone reusing the old id and confirms acceptance after a lost return packet', async () => {
    const { a, b, disk, q, body } = await prepare();
    const fresh = await makePhone(42002, 'Sam', 42001, true, disk);
    const wrong = await makePhone(42001, 'Sam', 43000, true, new Map());
    a.radio.peers = [];
    link(a, fresh);
    link(a, wrong);
    await fresh.svc.sendPresence(true);
    await wrong.svc.sendPresence(true);
    await pump();
    const oldKey = b.radio.sent.find(x => x.here)!.rk;
    expect(fresh.radio.sent.find(x => x.here)!.rk).not.toBe(oldKey);
    await a.nf.retryFriendRequests(a.chat.getState().pendingReqs[q].at + 2500, true, fresh.radio.nid);
    await pump();
    expect(fresh.friends.getState().requests).toHaveLength(1);
    expect(a.chat.getState().pendingReqs[q].retry.receivedAt).toEqual(expect.any(Number));
    expect(wrong.friends.getState().requests).toHaveLength(0);
    expect(a.chat.getState().requested[wrong.radio.nid]).toBeUndefined();
    expect(a.chat.getState().nearbyToUser[wrong.radio.nid]).toBeUndefined();
    expect(a.friends.getState().friends).toHaveLength(0);
    expect(a.radio.sent.filter(x => x.frBox === 'request').slice(-1)[0]!.epk).not.toBe(body.epk);
    const received = fresh.friends.getState().requests[0];
    const send = a.radio.sendPublic.bind(a.radio);
    let dropped = false;
    a.radio.sendPublic = async packet => {
      if (!dropped && (packet as any).frBox === 'reply') {
        dropped = true;
        return { links: 1, frameId: 'dropped', senderId: a.radio.nid };
      }
      return send(packet);
    };
    expect(fresh.friends.getState().acceptRequest(received.userId)).toBeTruthy();
    await fresh.nf.sendNearbyFriendAck(received.userId);
    await pump();
    expect(dropped).toBe(true);
    expect(a.friends.getState().friends).toHaveLength(1);
    const friend = a.friends.getState().friends[0];
    expect(friend.displayName).toBe('Sam');
    expect(fresh.chat.getState().pendingAcks[received.userId]).toBeDefined();
    await a.nf.sendFriendDm(friend.userId, 'Authenticated text has a different delivery proof');
    await pump();
    expect(fresh.chat.getState().pendingAcks[received.userId]).toBeDefined();
    await fresh.nf.flushFriendOutbox(Date.now() + 25000, true);
    await pump();
    expect(fresh.chat.getState().pendingAcks[received.userId]).toBeUndefined();
    expect(a.friends.getState().friends).toHaveLength(1);
    for (const packet of [...a.radio.sent, ...fresh.radio.sent].filter(x => x.frBox)) {
      expect(Object.keys(packet).sort()).toEqual(['epk', 'frBox', 'pub', 's']);
      const json = JSON.stringify(packet);
      for (const secret of [q, oldKey as string, friend.userId, received.userId]) expect(json).not.toContain(secret);
    }
    expect([...a.radio.sent, ...fresh.radio.sent].some(x => x.fr || x.frStored || x.rc)).toBe(false);
  });

  it('only labels a stored receipt for the current request to that address', () => {
    // A4 root cause: this require ran outside isolateModules and bound the per-phone storage mocks to one phone, so every
    // later phone in this file read and wrote that phone's stores (and identity). Load it in its own registry.
    let hasStoredRequest!: (requests: Record<string, unknown>, nid: number, at: number, now: number) => boolean;
    jest.isolateModules(() => { ({ hasStoredRequest } = require('@/features/nearby/useFriendChatStore')); });
    const old = { nid: 42001, at: 1000, expiresAt: 100000, retry: { receivedAt: 2000 } };
    const current = { nid: 42001, at: 3000, expiresAt: 100000 };
    expect(hasStoredRequest({ old, current }, old.nid, old.at, 4000)).toBe(true);
    expect(hasStoredRequest({ old, current }, old.nid, current.at, 4000)).toBe(false);
    expect(hasStoredRequest({ old: { ...old, acceptedUser: 'friend' } }, old.nid, old.at, 4000)).toBe(false);
    expect(hasStoredRequest({ old, ambiguous: { ...current, at: old.at } }, old.nid, old.at, 4000)).toBe(false);
  });

  it('withholds the private beacon when the device-only store cannot retain its endpoint', async () => {
    class LockedStore extends Map<string, string> {
      set(k: string, v: string): this {
        if (k === 'device-smartpath.visible-friend-session.v1') throw new Error('device locked');
        return super.set(k, v);
      }
    }
    const p = await makePhone(45001, 'Sam', 45001, true, new LockedStore());
    expect(await p.svc.sendPresence(true)).toBe(false);
    expect(p.radio.sent.some(x => x.here)).toBe(false);
  });

  it('withdraws the retained epoch on hide and never revives it when visible again', async () => {
    const { a, b, disk, body } = await prepare();
    b.app.setState({ visibility: 'hidden' });
    await pump();
    expect(disk.has('device-smartpath.visible-friend-session.v1')).toBe(false);
    const fresh = await makePhone(42002, 'Sam', 42001, true, disk);
    fresh.app.setState({ visibility: 'everyone' });
    await fresh.svc.sendPresence(true);
    fresh.nf.handleNearbyFriendBody(body, a.radio.nid, Date.now(), 1, 'nearby');
    await pump();
    expect(fresh.friends.getState().requests).toHaveLength(0);
    expect(fresh.radio.sent.some(x => x.frBox)).toBe(false);
  });

  it('rejects a stale signed request even when the endpoint received a more recent beacon lease', async () => {
    const { a, b, disk, q, body } = await prepare();
    const started = a.chat.getState().pendingReqs[q].at;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(started + 75000);
    try {
      b.radio.running = true;
      await b.svc.sendPresence(true);
      b.radio.running = false;
      clock.mockReturnValue(started + 94000);
      const fresh = await makePhone(42002, 'Sam', 42001, true, disk);
      await fresh.svc.sendPresence(true);
      fresh.nf.handleNearbyFriendBody(body, a.radio.nid, Date.now(), 1, 'nearby');
      await pump();
      expect(fresh.friends.getState().requests).toHaveLength(0);
    } finally { clock.mockRestore(); }
  });

  it('rejects expired endpoint leases, ciphertext tampering and relayed retries', async () => {
    const { a, disk, q, body } = await prepare();
    const fresh = await makePhone(42002, 'Sam', 42001, true, disk);
    const sealed = body.s as any;
    fresh.nf.handleNearbyFriendBody({ ...body, s: { ...sealed, m: 'AAAA' + sealed.m.slice(4) } }, a.radio.nid, Date.now(), 1, 'nearby');
    fresh.nf.handleNearbyFriendBody(body, a.radio.nid, Date.now(), 2, 'nearby');
    fresh.nf.handleNearbyFriendBody(body, a.radio.nid, Date.now(), 1, 'internet');
    await pump();
    expect(fresh.friends.getState().requests).toHaveLength(0);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(a.chat.getState().pendingReqs[q].at + 95000);
    try {
      fresh.nf.handleNearbyFriendBody(body, a.radio.nid, Date.now(), 1, 'nearby');
      await pump();
      expect(fresh.friends.getState().requests).toHaveLength(0);
    } finally { clock.mockRestore(); }
  });
});

it('retries a waiting text when the link returns during its first submission', async () => {
  const a = await makePhone(1101, 'First', 4101, true, new Map());
  const b = await makePhone(1102, 'Second', 4102, true, new Map());
  link(a,b);
  await befriend(a,b);
  const to = a.friends.getState().friends[0].userId;
  const from = b.friends.getState().friends[0].userId;

  let release!: () => void;
  a.radio.gate = new Promise<void>(resolve => { release = resolve; });
  inRange = false;
  const sentBefore = a.radio.sent.length;
  const courierDmCount = () => a.radio.courierSubmissions.filter(body => (body as {fdm?:number}).fdm === 1).length;
  const courierBefore = courierDmCount();
  const sending = a.nf.sendFriendDm(to,'text on a returning link');
  await pump();
  expect(a.radio.sent.slice(sentBefore).some(body => body.fdm === 1)).toBe(true);
  expect(courierDmCount()).toBe(courierBefore);
  inRange = true;
  await a.nf.flushFriendOutbox(Date.now(), true);
  a.radio.gate = null;
  release();
  await sending;
  await new Promise(resolve => setTimeout(resolve,0));
  await pump();

  expect(courierDmCount()).toBe(courierBefore);
  expect(textsOf(b,from)).toContain('text on a returning link');
  const message = a.chat.getState().chats[to].find((item: any) => item.text === 'text on a returning link');
  expect(message.st).toBe('delivered');
});


it('withholds the text receipt until the simulated durable write completes after retransmission', async () => {
  const a = await makePhone(9711, 'Sender', 4171, true, new Map());
  const b = await makePhone(9722, 'Recipient', 4172, true, new Map());
  link(a, b);
  await pump();
  await befriend(a, b);
  const to = a.friends.getState().friends[0].userId;
  const from = b.friends.getState().friends[0].userId;
  b.setTextStorageUnavailable(true);
  expect((await a.nf.sendFriendDm(to, 'durable receipt fixture')).ok).toBe(true);
  await pump();
  const message = a.chat.getState().chats[to].find((item: any) => item.text === 'durable receipt fixture');
  const frame = a.radio.sent.find(item => item.fdm === 1 && item.id === message.id);
  expect(frame).toBeDefined();
  expect(textsOf(b,from)).toEqual(['durable receipt fixture']);
  expect(a.chat.getState().chats[to].find((item: any) => item.id === message.id).st).toBe('sent');
  expect(b.radio.sent.some(item => item.fdr === 1 && item.id === message.id)).toBe(false);

  b.setTextStorageUnavailable(false);
  b.nf.handleNearbyFriendBody(frame!,a.radio.nid,Date.now(),1,'lan_udp');
  await pump();
  expect(textsOf(b,from)).toEqual(['durable receipt fixture']);
  expect(a.chat.getState().chats[to].find((item: any) => item.id === message.id).st).toBe('delivered');
  expect(a.chat.getState().outbox[message.id]).toBeUndefined();
});


it('completes an authenticated first offer while the receiver has no reciprocal proof in flight', async () => {
  const previousFlag = process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS;
  const previousRequests = process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS;
  const previousReceipts = process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS;
  process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS = '1';
  process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS = '1';
  process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS = '1';
  let release = () => {};
  let deliverProof = () => {};
  let a: Phone | undefined;
  let b: Phone | undefined;
  const settle = async () => {
    for (let round = 0; round < 6; round++) {
      await new Promise(resolve => setTimeout(resolve,4));
      await pump();
    }
  };
  try {
    a = await makePhone(9701,'Sender',2971,true,new Map(),true);
    b = await makePhone(9702,'Receiver',2972,true,new Map(),true);
    link(a,b);
    await befriend(a,b);
    const recipient = a.friends.getState().friends[0].userId;
    const sender = b.friends.getState().friends[0].userId;
    const binding = 'b'.repeat(64);
    a.radio.routes.set(b.radio,{token:'sender-token',binding});
    b.radio.routes.set(a.radio,{token:'receiver-token',binding});
    // The network delivers the receiver's proof reply, but its local native handoff is still
    // resolving, so it has not yet started the reciprocal challenge in the reply's continuation.
    b.radio.holdNextProof = new Promise(resolve => { release = resolve; });
    expect(b.nf.canStageNativeMedia(sender)).toBe(true);
    const queueProbe = b.nf.prepareNativeAttachment(sender,true)!;
    await queueProbe('pending.bin',new Uint8Array([9]));
    await settle();
    expect(b.radio.scopedSent.some(item => item.wire.fatSeek === 1)).toBe(true);
    expect(a.radio.scopedSent.some(item => item.wire.fdl === 1)).toBe(true);
    expect(b.radio.scopedSent.some(item => item.wire.fdl === 1)).toBe(true);
    expect(a.nf.canSendNativeAttachment(recipient)).toBe(true);
    expect(b.nf.canSendNativeAttachment(sender)).toBe(false);
    const data = new Uint8Array([1,2,3,4,5]);
    a.radio.delayNextProofDelivery = new Promise(resolve => { deliverProof = resolve; });
    const id = await a.nf.queueNativeAttachment(recipient,'readiness.bin',data);
    await settle();
    expect(a.radio.scopedSent.filter(item => item.wire.fat === 1)).toHaveLength(1);
    expect(b.nf.canSendNativeAttachment(sender)).toBe(false);
    expect((await b.nf.listNativeAttachments(sender)).find(item => item.id === id && !item.mine)).toBeUndefined();
    expect((await a.nf.listNativeAttachments(recipient)).find(item => item.id === id)).toMatchObject({ complete:false });
    deliverProof();
    await settle();
    // Proof allows an offer. The receiver must also choose Download before any file bytes.
    const pending=(await b.nf.listNativeAttachments(sender)).find(item=>item.id===id && !item.mine)!;
    expect(pending).toMatchObject({hold:'wait',offset:0,complete:false});
    expect(await b.nf.readNativeAttachment(sender,id,false)).toBeNull();
    expect(await b.nf.controlPrivateTransfer(sender,pending,'download')).toBe(true);
    await settle();
    expect(await b.nf.readNativeAttachment(sender,id,false)).toMatchObject({ data });
    expect((await a.nf.listNativeAttachments(recipient)).find(item => item.id === id)).toMatchObject({ complete:true });
  } finally {
    deliverProof();
    release();
    await pump();
    if (previousFlag === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS;
    else process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS = previousFlag;
    if (previousRequests === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS;
    else process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS = previousRequests;
    if (previousReceipts === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS;
    else process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS = previousReceipts;
    jest.dontMock('@modules/umrah-p2p-bridge');
  }
});

it.each([
  { routeRemainsLive:true, expectation:'wakes only the newly authenticated peer' },
  { routeRemainsLive:false, expectation:'skips the superseded authenticated route' },
])('$expectation after an active outbox flush', async ({routeRemainsLive}) => {
  const keys = ['EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS', 'EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS',
    'EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS'];
  const previous = keys.map(key => process.env[key]);
  keys.forEach(key => { process.env[key] = '1'; });
  let release = () => {};
  let returnReceipt = () => {};
  let active: Promise<number> | undefined;
  try {
    const recipientDisk = new Map<string,string>();
    const a = await makePhone(9801, 'Sender', 3981, true, new Map(), true, true);
    const b = await makePhone(9802, 'Recipient', 3982, true, recipientDisk, true, true);
    const c = await makePhone(9803, 'Other', 3983, true, new Map(), true, true);
    link(a,b);
    await befriend(a,b);
    const recipient = a.friends.getState().friends[0].userId;
    const sender = b.friends.getState().friends[0].userId;
    b.radio.running = false;
    link(a,c);
    await befriend(c,a);
    const other = a.friends.getState().friends.find((f: {userId:string}) => f.userId !== recipient).userId;
    // A genuine frame from C independently makes its parked retries due. Isolate B's proof until that check finishes.
    c.radio.running = false;

    inRange = false;
    const text = 'P05 synthetic text';
    const sendAt = performance.now();
    expect(await a.nf.sendFriendDm(recipient,text)).toMatchObject({ok:true,queued:true,links:0});
    expect(await a.nf.sendFriendDm(other,'Hold the outbox')).toMatchObject({ok:true,queued:true,links:0});
    expect(await a.nf.sendFriendDm(other,'Keep unrelated retry parked')).toMatchObject({ok:true,queued:true,links:0});
    const items = Object.values(a.chat.getState().outbox) as {id:string; userId:string}[];
    const id = items.find(item => item.userId === recipient)!.id;
    const related = items.filter(item => item.userId === other);
    expect(related).toHaveLength(2);
    const held = related[0]!.id;
    const parked = related[1]!.id;
    const now = Date.now();
    for (const key of [id, parked]) a.chat.getState().updateOutbox(key,{nextAt:now + 60_000});
    a.chat.getState().updateOutbox(held,{nextAt:now - 1});
    const sends = (messageId: string) => a.radio.sent.filter(wire => wire.fdm === 1 && wire.id === messageId).length;
    const receipts = () => b.radio.sent.filter(wire => wire.fdr === 1 && wire.id === id);
    const durable = async () => JSON.parse(await b.persistedChatSnapshot() ?? '{}').state;
    const ownStatus = () => a.chat.getState().chats[recipient].find((row: {id:string}) => row.id === id)?.st;
    const sendPublic = b.radio.sendPublic.bind(b.radio);
    const receiptGate = new Promise<void>(resolve => { returnReceipt = resolve; });
    let receiptOfferedAt: number | undefined;
    jest.spyOn(b.radio,'sendPublic').mockImplementation(async body => {
      if ('fdr' in body && body.fdr === 1 && 'id' in body && body.id === id) {
        receiptOfferedAt = performance.now();
        await receiptGate;
      }
      return sendPublic(body);
    });

    inRange = true;
    const before = sends(id);
    const unrelatedBefore = sends(parked);
    const heldBefore = sends(held);
    a.radio.gate = new Promise<void>(resolve => { release = resolve; });
    active = a.nf.flushFriendOutbox(now);
    await pump();
    expect(sends(held)).toBe(heldBefore + 1);
    b.radio.running = true;
    const binding = 'e'.repeat(64);
    a.radio.routes.set(b.radio,{token:'busy-sender',binding});
    b.radio.routes.set(a.radio,{token:'fresh-recipient',binding});
    expect(a.nf.canSendNativeAttachment(recipient)).toBe(false);
    const queueProbe = b.nf.prepareNativeAttachment(sender,true)!;
    await queueProbe('proof.bin',new Uint8Array([9]));
    for (let round = 0; round < 4 && !a.nf.canSendNativeAttachment(recipient); round++) {
      await new Promise(resolve => setTimeout(resolve,4));
      await pump();
    }
    expect(a.nf.canSendNativeAttachment(recipient)).toBe(true);
    const observedReady = performance.now();
    expect(sends(id)).toBe(before);
    expect((await durable())?.seen?.[id]).toBeUndefined();
    expect(receipts()).toHaveLength(0);
    expect(ownStatus()).toBe('pending');

    if (!routeRemainsLive) a.radio.routes.delete(b.radio);
    a.radio.gate = null;
    release();
    await active;
    const releasedAt = performance.now();
    for (let round = 0; round < 4 && receiptOfferedAt === undefined; round++) {
      await new Promise(resolve => setTimeout(resolve,4));
      await pump();
    }
    const snapshot = await durable();
    const persisted = typeof snapshot?.seen?.[id] === 'number';
    const pendingBeforeReceipt = a.chat.getState().outbox[id] !== undefined && ownStatus() !== 'delivered';
    returnReceipt();
    await pump();
    if (process.env.SMARTPATH_P05_TRACE === '1') process.stdout.write(JSON.stringify({case:'P05 busy flush',
      proofVerified: true, routeRemainsLive, targetHandoffs: sends(id) - before, receiptFrames: receipts().length,
      persistedBeforeReceipt: persisted, pendingBeforeReceipt, senderState: ownStatus(),
      sendToObservationMs: Math.round(performance.now() - sendAt),
      proofObservationToFlushReleaseMs: Math.round(releasedAt - observedReady),
      flushReleaseToReceiptOfferMs: receiptOfferedAt === undefined ? null : Math.round(receiptOfferedAt - releasedAt),
      flushReleaseToObservationMs: Math.round(performance.now() - releasedAt),
    }) + '\n');
    expect(sends(id)).toBe(before + Number(routeRemainsLive));
    expect(sends(held)).toBe(heldBefore + 1);
    expect(sends(parked)).toBe(unrelatedBefore);
    if (!routeRemainsLive) {
      expect((await durable())?.seen?.[id]).toBeUndefined();
      expect(receipts()).toHaveLength(0);
      expect(ownStatus()).toBe('pending');
      expect(a.chat.getState().outbox[id]).toMatchObject({nextAt:now + 60_000});
      return;
    }
    expect(persisted).toBe(true);
    expect(pendingBeforeReceipt).toBe(true);
    expect(snapshot.chats[sender]).toContainEqual(expect.objectContaining({id,text,mine:false}));
    expect(receipts()).toHaveLength(1);
    expect(ownStatus()).toBe('delivered');
    expect(a.chat.getState().outbox[id]).toBeUndefined();

    // Positive control: now an actual authenticated DM from C must wake C's parked message.
    expect(a.chat.getState().outbox[parked]).toMatchObject({nextAt:now + 60_000});
    c.radio.running = true;
    const senderOnOther = c.friends.getState().friends[0].userId;
    // Pairing may already have used C's five-second authenticated-hearing allowance.
    // Move only the test clock past that allowance while its ordinary retry is still parked.
    const independentAt = Date.now() + 5_001;
    expect(independentAt).toBeLessThan(a.chat.getState().outbox[parked].nextAt);
    const clock = jest.spyOn(Date,'now').mockReturnValue(independentAt);
    try {
      expect(await c.nf.sendFriendDm(senderOnOther,'Independent live peer')).toMatchObject({ok:true});
      await pump();
      expect(sends(parked)).toBe(unrelatedBefore + 1);
    } finally {
      clock.mockRestore();
    }
  } finally {
    returnReceipt();
    release();
    await pump();
    await active;
    keys.forEach((key,index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
    jest.dontMock('@modules/umrah-p2p-bridge');
  }
});

describe('ConsentMesh compatibility with older request protocols', () => {
  withReceiptBuild(false);

  const makeIndependentPhone = (nid: number, name: string, strict: boolean) => {
    // Reset retained Jest mock instances before loading each synthetic phone.
    jest.resetModules();
    return makePhone(nid, name, nid, true, new Map(), false, false, strict);
  };

  it('refuses unbound legacy requests in both directions for an opted-in peer', async () => {
    const modern = await makeIndependentPhone(29001, 'Modern QA', true);
    const older = await makeIndependentPhone(29002, 'Older QA', false);
    link(modern, older);
    expect(await modern.nf.sendNearbyFriendRequest(older.radio.nid)).toEqual({ok:false,reason:'identity'});
    expect(modern.radio.sent.some(w => w.fr === 'req')).toBe(false);
    expect(await older.nf.sendNearbyFriendRequest(modern.radio.nid)).toMatchObject({ok:true,links:1});
    await pump();
    expect(older.radio.sent.find(w => w.fr === 'req')?.binding).toBeUndefined();
    expect(modern.friends.getState().requests).toHaveLength(0);
    expect(modern.friends.getState().friends).toHaveLength(0);
    expect(older.friends.getState().friends).toHaveLength(0);
  });

  it.each([true, false])('completes an older proof-capable exchange with strict sender=%s', async strictSender => {
    const sender = await makeIndependentPhone(29011, 'Requester QA', strictSender);
    const receiver = await makeIndependentPhone(29012, 'Recipient QA', !strictSender);
    link(sender, receiver);
    await receiver.svc.sendPresence(true);
    await pump();
    expect(await sender.nf.sendNearbyFriendRequest(receiver.radio.nid)).toMatchObject({ok:true});
    await pump();
    const wire = sender.radio.sent.find(w => w.fr === 'req');
    expect(wire?.binding).toBeDefined();
    const request = receiver.friends.getState().requests[0];
    expect(request).toMatchObject({direction:'incoming'});
    const q = Object.keys(sender.chat.getState().pendingReqs)[0]!;
    expect(sender.chat.getState().pendingReqs[q]?.retry?.receivedAt).toEqual(expect.any(Number));
    expect(sender.friends.getState().friends).toHaveLength(0);
    expect(receiver.friends.getState().acceptRequest(request.userId)).toBeTruthy();
    await receiver.nf.sendNearbyFriendAck(request.userId);
    await pump();
    expect(sender.friends.getState().friends).toHaveLength(1);
    expect(receiver.friends.getState().friends).toHaveLength(1);
    expect(sender.friends.getState().friends[0]?.ed25519PublicKeyHex).toBe(receiver.signingKey());
    expect(receiver.friends.getState().friends[0]?.ed25519PublicKeyHex).toBe(sender.signingKey());
  });
});

describe('A4 identity continuity on simulated phones (owner directive 2026-12-07)', () => {
  it('three phones keep distinct identities; a restarted phone keeps its identity and shows a re-delivered message once', async () => {
    const disks = [new Map<string, string>(), new Map<string, string>(), new Map<string, string>()];
    const a = await makePhone(47001, 'Ada', 47001, true, disks[0]);
    const b = await makePhone(47002, 'Ben', 47002, true, disks[1]);
    const c = await makePhone(47003, 'Cyd', 47003, true, disks[2]);
    link(a, b);
    await befriend(a, b);
    link(a, c);
    await befriend(c, a);
    const keys = [a, b, c].map((p) => p.signingKey());
    for (const k of keys) expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(keys).size).toBe(3);
    const seeds = disks.map((d) => d.get('device-umrah_identity_ed25519_v10_2'));
    for (const s of seeds) expect(s).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(seeds).size).toBe(3);
    const dmKeys = disks.map((d) => d.get('device-umrah_dm_x25519_v10_2'));
    for (const s of dmKeys) expect(s).toBeTruthy();
    expect(new Set(dmKeys).size).toBe(3);
    const ben = a.friends.getState().friends.find((f: { ed25519PublicKeyHex: string }) => f.ed25519PublicKeyHex === keys[1]).userId;
    const ada = b.friends.getState().friends[0].userId;
    expect(b.friends.getState().friends[0].ed25519PublicKeyHex).toBe(keys[0]);

    expect(await a.nf.sendFriendDm(ben, 'before restart')).toMatchObject({ ok: true });
    await pump();
    expect(textsOf(b, ada)).toEqual(['before restart']);
    const frame = [...a.radio.sent].reverse().find((w) => w.fdm === 1)!;
    expect(frame).toBeDefined();

    // Process death of Ben: memory is gone, his disk survives; he comes back on a new anonymous Nearby id.
    b.stop();
    b.radio.running = false;
    a.radio.peers = a.radio.peers.filter((r) => r !== b.radio);
    const b2 = await makePhone(47012, 'Ben', 47002, true, disks[1]);
    link(a, b2);
    b2.radio.publicChannel?.onBody(JSON.parse(JSON.stringify(frame)), a.radio.nid, 1, 'dup-after-restart', 'nearby');
    await pump();
    expect(b2.signingKey()).toBe(keys[1]);
    expect(disks[1]!.get('device-umrah_identity_ed25519_v10_2')).toBe(seeds[1]);
    expect(disks[1]!.get('device-umrah_dm_x25519_v10_2')).toBe(dmKeys[1]);
    expect(textsOf(b2, ada)).toEqual(['before restart']);

    expect(await a.nf.sendFriendDm(ben, 'after restart')).toMatchObject({ ok: true });
    await pump();
    expect(textsOf(b2, ada)).toEqual(['before restart', 'after restart']);
    expect(b2.friends.getState().friends[0].ed25519PublicKeyHex).toBe(keys[0]);
    expect(a.friends.getState().friends.find((f: { userId: string }) => f.userId === ben).ed25519PublicKeyHex).toBe(keys[1]);
  });
});
