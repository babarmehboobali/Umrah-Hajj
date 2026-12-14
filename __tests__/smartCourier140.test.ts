/**
 * 11.9.0 Smart Courier wiring on the 11.8.0 crypto (same tests as RoamMesh 1.4.0): a friend who advertised `carry` gets
 * sealed DMs and receipts on the courier channel; everyone else keeps the classic Nearby route.
 */
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn((n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  digestStringAsync: jest.fn(async () => 'abc'),
  randomUUID: () => require('crypto').randomUUID(),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

type Hooks = { keyBase64: string; onLinkUp?: () => void; onBody: (raw: unknown, senderId: number, hops: number, frameId: string) => void } | null;

const queue: (() => void)[] = [];
let inRange = true;
let hearingHops = 1;

class FakeRadio {
  running = true;
  publicChannel: Hooks = null;
  peers: FakeRadio[] = [];
  sent: Record<string, unknown>[] = [];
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
  /** Courier sends (validated by the real isFriendCarryBody, like P2PMeshBridge.sendFriendCarry). */
  carried: Record<string, unknown>[] = [];
  carryDown = false;
  dropCarryDelivery = false;
  async sendFriendCarry(body: object) {
    const { isFriendCarryBody } = require('@/mesh/FriendCarry') as typeof import('@/mesh/FriendCarry');
    if (this.carryDown || !this.publicChannel || !this.running || !isFriendCarryBody(body, Date.now())) return null;
    const wire = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
    this.carried.push(wire);
    let links = 0;
    if (inRange) {
      for (const p of this.peers) {
        if (!p.running) continue;
        links++;
        const from = this.nid;
        if (!this.dropCarryDelivery) queue.push(() => p.publicChannel?.onBody(JSON.parse(JSON.stringify(wire)), from, hearingHops, `c${Math.random()}`));
      }
    }
    return { links, frameId: 'c', senderId: this.nid };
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
        queue.push(() => p.publicChannel?.onBody(JSON.parse(JSON.stringify(wire)), from, hearingHops, `f${Math.random()}`));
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
  sessions: typeof import('@/features/nearby/friendSessions');
  stop: () => void;
}

async function makePhone(nid: number, name: string, memberId: number, roomOn: boolean, legacy = false): Promise<Phone> {
  const radio = new FakeRadio(nid);
  let phone!: Phone;
  jest.isolateModules(() => {
    jest.doMock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: radio, isMeshHeadless: () => false, SOLO_GROUP_PREFIX: 'solo:' }));
    if (legacy) {
      // A phone still on the RELEASED 11.7.1 build (frozen copy of its friend-chat code).
      jest.doMock('@/features/nearby/useFriendChatStore', () => require('./fixtures/legacy1171/useFriendChatStore'));
      jest.doMock('@/features/nearby/nearbyFriends', () => require('./fixtures/legacy1171/nearbyFriends'));
    } else {
      jest.dontMock('@/features/nearby/useFriendChatStore');
      jest.dontMock('@/features/nearby/nearbyFriends');
    }
    const app = require('@/store/useAppStore').useAppStore;
    const people = require('@/features/nearby/usePeopleNearbyStore').usePeopleNearbyStore;
    const friends = require('@/store/useFriendsStore').useFriendsStore;
    const chat = require('@/features/nearby/useFriendChatStore').useFriendChatStore;
    const nf = require('@/features/nearby/nearbyFriends');
    const svc = require('@/features/nearby/peopleNearbyService');
    const sessions = require('@/features/nearby/friendSessions');
    phone = { radio, app, people, friends, chat, nf, svc, sessions, stop: () => {} };
  });
  await phone.people.persist.rehydrate();
  await phone.app.persist.rehydrate();
  phone.app.setState({ profile: { ...phone.app.getState().profile, memberId, displayName: name } });
  phone.people.getState().setVisible(roomOn);
  phone.stop = phone.svc.startPeopleNearby();
  if (!legacy) await phone.sessions.ensureFriendSessions();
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
afterEach(() => {
  while (alive.length) alive.pop()!.stop();
});

beforeEach(() => {
  queue.length = 0;
  inRange = true;
  hearingHops = 1;
});

const lastSentDm = (p: Phone) => [...p.radio.sent].reverse().find((w: any) => w.fdm === 1) as any;
const myMsg = (p: Phone, uid: string, text: string) => p.chat.getState().chats[uid].find((m: any) => m.mine && m.text === text);

async function talk(a: Phone, b: Phone, text: string) {
  const aF = a.friends.getState().friends[0];
  const bF = b.friends.getState().friends[0];
  const r = await a.nf.sendFriendDm(aF.userId, text);
  expect(r.ok).toBe(true);
  await pump();
  expect(textsOf(b, bF.userId)).toContain(text);
  expect(myMsg(a, aF.userId, text).st).toBe('delivered');
}

describe('Smart Courier on 11.8.0 crypto', () => {
  async function pair() {
    const a = await makePhone(8101, 'Aya', 4101, true);
    const b = await makePhone(8102, 'Bilal', 4102, true);
    link(a, b);
    await befriend(a, b);
    // first v3 messages establish the capability adverts both ways
    await talk(a, b, 'hello');
    await talk(b, a, 'hello back');
    return { a, b, aF: a.friends.getState().friends[0], bF: b.friends.getState().friends[0] };
  }

  it('delivers with Courier and returns a receipt after a missed first attempt', async () => {
    hearingHops = 2;
    const { a, b, aF, bF } = await pair();
    expect(a.sessions.peerCap(aF.userId)?.carry).toBe(1);
    a.radio.carried.length = 0; b.radio.carried.length = 0; a.radio.sent.length = 0;
    inRange = false;
    expect(await a.nf.sendFriendDm(aF.userId, 'over the courier')).toMatchObject({ ok: true, queued: true });
    expect(a.radio.sent.filter((w) => w.fdm === 1)).toHaveLength(1);
    expect(a.radio.carried).toHaveLength(0);
    const id = myMsg(a, aF.userId, 'over the courier').id;
    a.chat.getState().updateOutbox(id, { nextAt: 0 });
    inRange = true;
    await a.nf.flushFriendOutbox(Date.now());
    await pump();
    const carried = a.radio.carried.find((w) => w.id === id && w.fdm === 1);
    expect(carried).toMatchObject({ r: expect.anything(), cs: { v: 2, n: expect.any(String), c: expect.any(String), m: expect.any(String) } });
    expect(b.radio.carried.some((w) => w.id === id && w.fdr === 1)).toBe(true);
    expect(a.radio.sent.filter((w) => w.fdm === 1)).toHaveLength(1);
    expect(textsOf(b, bF.userId)).toContain('over the courier');
    expect(myMsg(a, aF.userId, 'over the courier').st).toBe('delivered');
  });

  it('every courier body is accepted by the strict courier validator and keeps the sealed 1.3.0 shape', async () => {
    const { a, b } = await pair();
    await talk(a, b, 'shape check');
    const { isFriendCarryBody } = require('@/mesh/FriendCarry');
    for (const w of [...a.radio.carried, ...b.radio.carried]) expect(isFriendCarryBody(w, Date.now())).toBe(true);
    // no plaintext field can ride on the courier
    for (const w of a.radio.carried) { expect('text' in w).toBe(false); expect(JSON.stringify(w)).not.toContain('shape check'); }
  });

  it('a friend WITHOUT the carry advert (1.3.0 / 1.2.1 phone) never gets courier frames', async () => {
    const { a, b, aF } = await pair();
    const cap = a.sessions.peerCap(aF.userId)!;
    a.sessions.notePeerCap(aF.userId, { cap: cap.cap, spk: cap.spk, sid: cap.sid }, Date.now());
    expect(a.sessions.peerCap(aF.userId)?.carry).toBeUndefined();
    a.radio.carried.length = 0;
    const r = await a.nf.sendFriendDm(aF.userId, 'classic only');
    expect(r.ok).toBe(true);
    await pump();
    expect(a.radio.carried.length).toBe(0);
    expect(lastSentDm(a).r).toBeTruthy();
    expect(textsOf(b, b.friends.getState().friends[0].userId)).toContain('classic only');
  });

  it('falls back to the classic route when the courier is unavailable', async () => {
    const { a, b } = await pair();
    a.radio.carryDown = true;
    await talk(a, b, 'courier down');
    expect(a.radio.sent.some((w) => w.fdm === 1)).toBe(true);
  });

  it('every third retry uses the classic route (tolerates a courier black hole)', async () => {
    hearingHops = 2;
    const { a, b, aF, bF } = await pair();
    inRange = false; // nothing is delivered, the message stays in the outbox
    const r = await a.nf.sendFriendDm(aF.userId, 'retry me');
    expect(r.ok).toBe(true);
    a.radio.carried.length = 0; a.radio.sent.length = 0;
    const id = Object.keys(a.chat.getState().outbox).find((k) => a.chat.getState().outbox[k].pl && JSON.parse(a.chat.getState().outbox[k].pl).t === 'retry me')!;
    inRange = true;
    a.radio.dropCarryDelivery = true;
    for (const tries of [1, 2, 3, 4]) {
      a.chat.setState((s: any) => ({ outbox: { ...s.outbox, [id]: { ...s.outbox[id], tries, nextAt: 0 } } }));
      await a.nf.flushFriendOutbox(Date.now());
    }
    expect(a.radio.carried.filter((w) => w.id === id).length).toBe(3); // tries 1, 2, 4
    expect(a.radio.sent.filter((w) => w.id === id).length).toBe(1); // try 3 = classic
    await pump();
    expect(textsOf(b, bF.userId).filter((text: string) => text === 'retry me')).toHaveLength(1);
    expect(myMsg(a, aF.userId, 'retry me').st).toBe('delivered');
  });

  it('a reset receipt (rs) or any extra field is refused by the courier validator', async () => {
    const { a, b } = await pair();
    await talk(a, b, 'for a real receipt');
    const { isFriendCarryBody } = require('@/mesh/FriendCarry');
    const rc: any = b.radio.carried.find((w) => w.fdr === 1);
    const dm: any = a.radio.carried.find((w) => w.fdm === 1);
    expect(isFriendCarryBody(rc, Date.now())).toBe(true);
    expect(isFriendCarryBody({ ...rc, rs: 1 }, Date.now())).toBe(false);
    expect(isFriendCarryBody({ ...rc, extra: 1 }, Date.now())).toBe(false);
    expect(isFriendCarryBody({ ...dm, text: 'plain' }, Date.now())).toBe(false);
    expect(isFriendCarryBody({ ...dm, ts: Date.now() - 80 * 3600_000 }, Date.now())).toBe(false);
  });
});

describe('capability advert carry flag', () => {
  it('parses carry only when exactly 1 and ignores it on old adverts', async () => {
    // A4 harness hygiene: friendSessions loads the storage modules; never instantiate them outside isolateModules.
    let parseCapAdvert!: typeof import('@/features/nearby/friendSessions').parseCapAdvert;
    jest.isolateModules(() => { ({ parseCapAdvert } = require('@/features/nearby/friendSessions')); });
    const spk = Buffer.alloc(32, 1).toString('base64');
    expect(parseCapAdvert(JSON.stringify({ cap: 3, spk, sid: 1 }))?.carry).toBeUndefined();
    expect(parseCapAdvert(JSON.stringify({ cap: 3, spk, sid: 1, carry: 1 }))?.carry).toBe(1);
    expect(parseCapAdvert(JSON.stringify({ cap: 3, spk, sid: 1, carry: 2 }))?.carry).toBeUndefined();
    expect(parseCapAdvert(JSON.stringify({ cap: 2, spk, sid: 1, carry: 1 }))).toBeNull();
  });
});

describe('1.4.0 small policy fixes', () => {
  const { parseFriendDmBody, setFriendChatStatus } = require('@/features/nearby/nearbyFriendsPolicy');
  const sealed = { v: 2, n: 'AAAAAAAAAAAAAAAAAAAAAA==', c: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA', m: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' };
  const base = { pub: 1, fdm: 1, to: 'b', from: 'a', fm: 1, id: 'm1', ts: 1 };
  it('rejects a DM with an empty id, with both legacy and v3 payloads, or with neither', () => {
    expect(parseFriendDmBody({ ...base, s: sealed })).not.toBeNull();
    expect(parseFriendDmBody({ ...base, id: '', s: sealed })).toBeNull();
    expect(parseFriendDmBody({ ...base })).toBeNull();
  });
  it('a delivered message is never downgraded (not even to failed)', () => {
    const list = [{ id: 'm1', mine: true, text: 't', ts: 1, links: 0, st: 'delivered' }];
    expect(setFriendChatStatus(list, 'm1', 'failed')[0].st).toBe('delivered');
    expect(setFriendChatStatus(list, 'm1', 'sent')[0].st).toBe('delivered');
    const pend = [{ id: 'm1', mine: true, text: 't', ts: 1, links: 0, st: 'sent' }];
    expect(setFriendChatStatus(pend, 'm1', 'delivered')[0].st).toBe('delivered');
  });
});
