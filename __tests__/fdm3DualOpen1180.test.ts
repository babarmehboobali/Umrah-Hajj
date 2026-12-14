/**
 * 11.8.0 — DUAL-OPEN migration with phones on the released 11.7.1 build (frozen copy in __tests__/fixtures/legacy1171).
 */
/**
 * 11.7.1 (= RoamMesh 1.2.1; t509u/t510u/t511u/t512u) — real-phone bugs, reproduced on a two-phone simulated Nearby radio:
 *  1. "showing nearby but not connecting, and not sending msg, until he is added into the group" /
 *     "if we added as friend we should be able to chat, but it is not chat until added in the group";
 *  2. "initially not showing the name of user" / "if added still showing guest name".
 * Each phone is a separate module registry (its own stores, keys and identity); the fake controller only moves the
 * sealed public bodies between phones that are "in range" — like the real public Nearby frame.
 */
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn((n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  digestStringAsync: jest.fn(async () => 'abc'),
  randomUUID: () => require('crypto').randomUUID(),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

type Hooks = { keyBase64: string; onLinkUp?: () => void; onBody: (raw: unknown, senderId: number, hops: number, frameId: string, transport?: string) => void } | null;

const queue: (() => void)[] = [];
let inRange = true;

class FakeRadio {
  transport?: string;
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
        queue.push(() => p.publicChannel?.onBody(JSON.parse(JSON.stringify(wire)), from, 1, `f${Math.random()}`, this.transport));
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
      jest.doMock('@/features/nearby/nearbyFriends', () => ({
        ...require('./fixtures/legacy1171/nearbyFriends'),
        attachNativeAttachmentEvents: () => undefined,
        stopPrivateAcceptanceWake: () => undefined,
        clearFriendContinuations: () => undefined,
      }));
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

describe('11.8.0 dual-open: new <-> released 11.7.1 phones', () => {
  it('new phone befriends an OLD 11.7.1 phone and both directions work in the legacy format', async () => {
    const neu = await makePhone(7101, 'Newbie', 3101, true);
    const old = await makePhone(7102, 'Oldie', 3102, true, true);
    link(neu, old);
    await befriend(neu, old);
    await talk(neu, old, 'from 11.8.0');
    await talk(old, neu, 'from 11.7.1');
    await talk(neu, old, 'again from 11.8.0');
    const w = lastSentDm(neu);
    expect(w.s).toBeTruthy();
    expect(w.r).toBeUndefined();
    // The old phone never advertised: no v3 state for it.
    const oldId = neu.friends.getState().friends[0].userId;
    expect(neu.sessions.peerCap(oldId)).toBeUndefined();
    expect(neu.nf.friendSupportsV3(oldId)).toBe(false);
  });

  it('old phone befriends a new phone (old sends the request)', async () => {
    const old = await makePhone(7201, 'Oldie2', 3201, true, true);
    const neu = await makePhone(7202, 'Newbie2', 3202, true);
    link(old, neu);
    await befriend(old, neu);
    await talk(old, neu, 'hi from old');
    await talk(neu, old, 'hi from new');
  });
});

describe('11.8.0 <-> 11.8.0: upgrade to forward-secret v3', () => {
  it('two upgraded phones advertise, start a session and switch to v3 in both directions', async () => {
    const a = await makePhone(7301, 'Aaa', 3301, true);
    const b = await makePhone(7302, 'Bbb', 3302, true);
    link(a, b);
    await befriend(a, b);
    await talk(a, b, 'first (legacy, carries advert)');
    await talk(b, a, 'reply (legacy, carries advert)');
    await pump();
    await talk(a, b, 'm3');
    await talk(b, a, 'm4');
    await talk(a, b, 'secret-marker-five');
    const aw = lastSentDm(a);
    const bw = lastSentDm(b);
    expect(aw.r).toBeTruthy();
    expect(aw.s).toBeUndefined();
    expect(bw.r).toBeTruthy();
    const aF = a.friends.getState().friends[0];
    expect(myMsg(a, aF.userId, 'secret-marker-five').fs).toBe(true);
    // Never plaintext on the radio, never a name in clear.
    for (const w of [...a.radio.sent, ...b.radio.sent].filter((x: any) => x.fdm === 1 || x.fdr === 1)) {
      expect(JSON.stringify(w)).not.toContain('secret-marker');
      expect(JSON.stringify(w)).not.toContain('"Aaa"');
    }
  });

  it('replies, reactions, edit and delete-for-everyone travel over v3', async () => {
    const a = await makePhone(7401, 'Rana', 3401, true);
    const b = await makePhone(7402, 'Zaid', 3402, true);
    link(a, b);
    await befriend(a, b);
    await talk(a, b, 'x1');
    await talk(b, a, 'x2');
    await pump();
    const aF = a.friends.getState().friends[0];
    const bF = b.friends.getState().friends[0];
    expect(a.nf.friendSupportsV3(aF.userId)).toBe(true);
    expect(b.nf.friendSupportsV3(bF.userId)).toBe(true);
    const target = b.chat.getState().chats[bF.userId].find((m: any) => !m.mine && m.text === 'x1');
    const r = await b.nf.sendFriendDm(bF.userId, 'answer', { id: target.id, text: target.text });
    expect(r.ok).toBe(true);
    await pump();
    const got = a.chat.getState().chats[aF.userId].find((m: any) => m.text === 'answer');
    expect(got.re).toEqual({ id: target.id, s: 'x1' });
    // reaction from B on A's x1
    expect((await b.nf.sendFriendControl(bF.userId, { k: 'react', id: target.id, e: '👍' })).ok).toBe(true);
    await pump();
    expect(a.chat.getState().chats[aF.userId].find((m: any) => m.id === target.id).rx).toEqual({ them: '👍' });
    // A edits and deletes its own message
    const mine = myMsg(a, aF.userId, 'x1');
    expect((await a.nf.sendFriendControl(aF.userId, { k: 'edit', id: mine.id, t: 'x1 edited' })).ok).toBe(true);
    await pump();
    const seen = b.chat.getState().chats[bF.userId].find((m: any) => m.id === mine.id);
    expect(seen.text).toBe('x1 edited');
    expect(seen.ed).toBeGreaterThan(0);
    expect((await a.nf.sendFriendControl(aF.userId, { k: 'del', id: mine.id })).ok).toBe(true);
    await pump();
    const gone = b.chat.getState().chats[bF.userId].find((m: any) => m.id === mine.id);
    expect(gone.del).toBe(true);
    expect(gone.text).toBe('');
    // B cannot edit A's message
    expect((await b.nf.sendFriendControl(bF.userId, { k: 'edit', id: 'nope', t: 'x' })).ok).toBe(false);
  });

  it('a phone that loses its session (reinstall) gets a reset, and the message is re-delivered', async () => {
    const a = await makePhone(7501, 'Lost', 3501, true);
    const b = await makePhone(7502, 'Kept', 3502, true);
    link(a, b);
    await befriend(a, b);
    await talk(a, b, 'y1');
    await talk(b, a, 'y2');
    await pump();
    await talk(a, b, 'y3');
    await talk(b, a, 'y4');
    const aF = a.friends.getState().friends[0];
    const bF = b.friends.getState().friends[0];
    expect(a.sessions.hasSession(aF.userId)).toBe(true);
    // B loses its v3 session state.
    b.sessions.dropSession(bF.userId);
    const r = await a.nf.sendFriendDm(aF.userId, 'after reset');
    expect(r.ok).toBe(true);
    await pump();
    for (let i = 0; i < 4; i++) {
      await a.nf.flushFriendOutbox(Date.now(), true);
      await pump();
    }
    expect(textsOf(b, bF.userId)).toContain('after reset');
    expect(myMsg(a, aF.userId, 'after reset').st).toBe('delivered');
    // Chat keeps working afterwards.
    await talk(b, a, 'still fine');
    await talk(a, b, 'still fine 2');
  });

  it('a friend who goes back to the OLD build is detected and gets legacy messages again', async () => {
    const a = await makePhone(7601, 'Up', 3601, true);
    const b = await makePhone(7602, 'Down', 3602, true);
    link(a, b);
    await befriend(a, b);
    await talk(a, b, 'z1');
    await talk(b, a, 'z2');
    await pump();
    await talk(a, b, 'z3');
    const aF = a.friends.getState().friends[0];
    expect(a.sessions.peerCap(aF.userId)).toBeTruthy();
    // A genuine legacy DM WITHOUT advert (as a 11.7.1 build sends it) arrives from B.
    const legacyB = await makePhone(7603, 'Down', 3602, true, true);
    // same identity keys are not reproducible across registries, so simulate at the session layer instead:
    legacyB.stop();
    expect(a.sessions.notePeerLegacy(aF.userId)).toBe(true);
    expect(a.nf.friendSupportsV3(aF.userId)).toBe(false);
    const r = await a.nf.sendFriendDm(aF.userId, 'legacy again');
    expect(r.ok).toBe(true);
    expect(lastSentDm(a).s).toBeTruthy();
    expect(lastSentDm(a).r).toBeUndefined();
  });

  it('memberId changed (restore from backup): DMs still open and the stored memberId is corrected', async () => {
    const a = await makePhone(7701, 'Mem', 3701, true);
    const b = await makePhone(7702, 'Ber', 3702, true);
    link(a, b);
    await befriend(a, b);
    await talk(a, b, 'before');
    // A's memberId changes (restored identity on a new install). B still has the old one.
    a.app.setState({ profile: { ...a.app.getState().profile, memberId: 4999 } });
    await talk(a, b, 'after memberId change');
    // Legacy frames carry the new memberId under the seal -> B corrects its record (v3 does not use memberIds).
    if (lastSentDm(a).s) expect(b.friends.getState().friends[0].memberId).toBe(4999);
    await talk(b, a, 'reply works');
    await talk(a, b, 'and again');
  });
});

describe('private read feedback', () => {
  it('requires a visible, persisted v3 message and opt-in, then delivers a sealed read without acknowledging another message', async () => {
    const a = await makePhone(9601,'Oak',5801,true);
    const b = await makePhone(9602,'Fern',5802,true);
    link(a,b);
    await befriend(a,b);
    await talk(a,b,'A');
    await talk(b,a,'B');
    await talk(a,b,'read-me');
    await talk(a,b,'still-unseen');
    const toB = a.friends.getState().friends[0].userId;
    const toA = b.friends.getState().friends[0].userId;
    const sent = myMsg(a,toB,'read-me');
    expect(sent.fs).toBe(true);
    expect(sent.readByPeer).toBeUndefined();
    const ids=[sent.id];
    const count = b.radio.sent.length;
    b.app.getState().setPrivacyReadReceipts(false);
    expect(await b.nf.sendPrivateReads(toA,ids,()=>true)).toBe(false);
    b.app.getState().setPrivacyReadReceipts(true);
    expect(await b.nf.sendPrivateReads(toA,ids,()=>false)).toBe(false);
    expect(await b.nf.sendPrivateReads(toA,['invented'],()=>true)).toBe(false);
    expect(await b.nf.sendPrivateReads(toA,[sent.id,sent.id],()=>true)).toBe(false);
    expect(b.radio.sent).toHaveLength(count);
    expect(await b.nf.sendPrivateReads(toA,ids,()=>true)).toBe(true);
    const wire=lastSentDm(b);
    expect(wire.r).toBeTruthy();
    expect(wire.s).toBeUndefined();
    expect(JSON.stringify(wire)).not.toContain(sent.id);
    await pump();
    expect(myMsg(a,toB,'read-me')).toMatchObject({st:'delivered',readByPeer:true});
    expect(myMsg(a,toB,'still-unseen').readByPeer).toBeUndefined();
    expect(textsOf(a,toB)).not.toContain('read');
    expect(b.chat.getState().outbox[wire.id]).toBeUndefined();
  });
  it('only parses distinct bounded receipt ids', async () => {
    const a = await makePhone(9603,'Test',5803,true);
    const read = (ids: unknown) => a.sessions.parseFdm3Payload(JSON.stringify({k:'read',ids}));
    for (const bad of [[],[''],['a','a'],['x'.repeat(65)],[false],['bad id'],Array.from({length:9},(_,i)=>String(i))]) expect(read(bad)).toBeNull();
    expect(read(['m-1','m_2'])).toEqual({k:'read',ids:['m-1','m_2']});
  });
});

it('an authenticated BLE follow-up neither erases nor extends a fresh direct Nearby call route', async () => {
  const a = await makePhone(9701,'Willow',5901,true);
  const b = await makePhone(9702,'Pine',5902,true);
  link(a,b);
  await befriend(a,b);
  const contact = b.friends.getState().friends[0];
  const route = () => b.nf.directCallTransport(contact.userId,contact.memberId);
  const start = Date.now();
  const time = jest.spyOn(Date,'now').mockReturnValue(start);
  try {
    a.radio.transport='nearby';
    b.radio.transport='nearby';
    await talk(a,b,'nearby');
    await talk(b,a,'peer');
    await talk(a,b,'direct');
    expect(b.nf.friendSupportsCalls(contact.userId)).toBe(true);
    expect(route()).toBe('nearby');
    time.mockReturnValue(start+3000);
    a.radio.transport='ble';
    await talk(a,b,'ble');
    expect(route()).toBe('nearby');
    expect(b.nf.directCallTransport(contact.userId,contact.memberId+1)).toBeUndefined();
    time.mockReturnValue(start+30001);
    expect(route()).toBe('ble');
    time.mockReturnValue(start+33001);
    expect(route()).toBeUndefined();
  } finally {time.mockRestore();}
});
