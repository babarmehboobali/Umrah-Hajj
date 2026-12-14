/**
 * 11.9.0 (= RoamMesh 1.4.0) (t558u) "request accepted but still not showing accepted" — regression tests on the two-phone Nearby radio.
 * Causes fixed: (1) the accept (ack) was repeated for only 10 minutes, then forgotten, so a requester who was out of range or
 * had the app closed for longer never saw it; (2) the row the user tapped "Add" on was not linked to the friend when the
 * accepter's anonymous id had rotated; (3) a stale stored profile.userId could make the requester reject the ack;
 * (4) the group-mesh accept route sent the packet as a raw group text (member id passed as the options object) and nothing
 * read it on the other side; (5) it was single-shot and not persisted.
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

class FakeRadio {
  running = true;
  publicChannel: Hooks = null;
  peers: FakeRadio[] = [];
  sent: Record<string, unknown>[] = [];
  /** When set, sendPublic delivers the frame but only returns once this resolves (slow native send). */
  gate: Promise<void> | null = null;
  /** Test hook: rewrite a frame on the wire (e.g. to imitate an older build's stale ids). */
  mutate: ((wire: Record<string, unknown>) => void) | null = null;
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
    this.mutate?.(wire);
    this.sent.push(wire);
    let links = 0;
    if (inRange) {
      for (const p of this.peers) {
        if (!p.running) continue;
        links++;
        const from = this.nid;
        queue.push(() => p.publicChannel?.onBody(JSON.parse(JSON.stringify(wire)), from, 1, `f${Math.random()}`));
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
  fmp: typeof import('@/engines/FriendMeshProtocol');
  stop: () => void;
}

async function makePhone(nid: number, name: string, memberId: number, roomOn: boolean): Promise<Phone> {
  const radio = new FakeRadio(nid);
  let phone!: Phone;
  let identity!: typeof import('@/engines/ProfileIdentity').profileIdentity;
  jest.isolateModules(() => {
    jest.doMock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: radio, isMeshHeadless: () => false, SOLO_GROUP_PREFIX: 'solo:' }));
    const app = require('@/store/useAppStore').useAppStore;
    const people = require('@/features/nearby/usePeopleNearbyStore').usePeopleNearbyStore;
    const friends = require('@/store/useFriendsStore').useFriendsStore;
    const chat = require('@/features/nearby/useFriendChatStore').useFriendChatStore;
    const nf = require('@/features/nearby/nearbyFriends');
    const svc = require('@/features/nearby/peopleNearbyService');
    const fmp = require('@/engines/FriendMeshProtocol');
    identity = require('@/engines/ProfileIdentity').profileIdentity;
    phone = { radio, app, people, friends, chat, nf, svc, fmp, stop: () => {} };
  });
  await phone.people.persist.rehydrate();
  await phone.app.persist.rehydrate();
  phone.app.setState({ profile: { ...phone.app.getState().profile, memberId, displayName: name } });
  // Each synthetic phone finishes its own identity initialization before nearby traffic starts.
  await identity.ensure();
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
afterEach(() => {
  while (alive.length) alive.pop()!.stop();
});

beforeEach(() => {
  queue.length = 0;
  inRange = true;
});

const DAY = 24 * 3600_000;
/** Storage is shared by every phone in this file: start each phone from empty friend / chat state. */
async function fresh(nid: number, name: string, memberId: number): Promise<Phone> {
  const p = await makePhone(nid, name, memberId, true);
  p.friends.setState({ friends: [], requests: [], blocked: [], sessionBlocked: {} });
  p.chat.setState({ chats: {}, requested: {}, myReqIds: {}, requesterNearbyId: {}, requesterRid: {}, requesterAt: {}, pendingReqs: {}, requesterQ: {}, seen: {}, outbox: {}, pendingAcks: {}, nearbyToUser: {}, lastRead: {} });
  return p;
}
async function requestOnly(a: Phone, b: Phone) {
  const res = await a.nf.sendNearbyFriendRequest(b.radio.nid);
  expect(res).toEqual({ ok: true, links: 1 });
  await pump();
  const incoming = b.friends.getState().requests.find((r: any) => r.direction === 'incoming');
  expect(incoming).toBeTruthy();
  expect(b.friends.getState().acceptRequest(incoming.userId)).toBeTruthy();
  return incoming.userId as string;
}

describe('accept is retried until the requester confirms (t558u)', () => {
  it('retry back-off: 20 s, then 2 min after 30 tries, then 10 min after 60 tries', async () => {
    const p = await fresh(3001, 'Backoff', 3000);
    const nf = p.nf;
    expect(nf.ackRetryDelay(0)).toBe(20_000);
    expect(nf.ackRetryDelay(29)).toBe(20_000);
    expect(nf.ackRetryDelay(30)).toBe(120_000);
    expect(nf.ackRetryDelay(59)).toBe(120_000);
    expect(nf.ackRetryDelay(60)).toBe(600_000);
    p.stop();
  });

  it('a requester that was away for 3 hours still sees "accepted" when the phones meet again (used to give up after 10 min)', async () => {
    const a = await fresh(3101, 'Sender', 3001);
    const b = await fresh(3202, 'Receiver', 3002);
    link(a, b);
    inRange = false;
    // the request itself reached B (it was in range), then A walked away before B tapped Accept
    inRange = true;
    const uid = await requestOnly(a, b);
    inRange = false;
    await b.nf.sendNearbyFriendAck(uid);
    await pump();
    expect(a.friends.getState().friends).toHaveLength(0);
    expect(b.chat.getState().pendingAcks[uid]).toBeTruthy();
    // 3 hours later the radio links up again (every link-up forces a flush)
    inRange = true;
    await b.nf.flushFriendOutbox(Date.now() + 3 * 3600_000, true);
    await pump();
    expect(a.friends.getState().friends.map((f: any) => f.displayName)).toEqual(['Receiver']);
    expect(b.chat.getState().pendingAcks[uid]).toBeUndefined(); // A's ack receipt stopped the retries
    a.stop(); b.stop();
  });

  it('the timer keeps trying on its own (not only on link-up): due acks go out again after 20 s, then slower', async () => {
    const a = await fresh(3301, 'Sender2', 3011);
    const b = await fresh(3402, 'Receiver2', 3012);
    link(a, b);
    const uid = await requestOnly(a, b);
    inRange = false;
    await b.nf.sendNearbyFriendAck(uid);
    const first = b.chat.getState().pendingAcks[uid];
    expect(first.until - Date.now()).toBeGreaterThan(6 * DAY);
    const t0 = Date.now();
    inRange = true;
    await b.nf.flushFriendOutbox(t0 + 5_000); // not due yet
    expect(a.friends.getState().friends).toHaveLength(0);
    await b.nf.flushFriendOutbox(t0 + 25_000); // due
    await pump();
    expect(a.friends.getState().friends).toHaveLength(1);
    a.stop(); b.stop();
  });

  it('still retried 2 days later, and forgotten only after the 7-day request lifetime', async () => {
    const a = await fresh(3501, 'Sender3', 3021);
    const b = await fresh(3602, 'Receiver3', 3022);
    link(a, b);
    const uid = await requestOnly(a, b);
    inRange = false;
    await b.nf.sendNearbyFriendAck(uid);
    await b.nf.flushFriendOutbox(Date.now() + 2 * DAY, true);
    expect(b.chat.getState().pendingAcks[uid]).toBeTruthy();
    await b.nf.flushFriendOutbox(Date.now() + 8 * DAY, true);
    expect(b.chat.getState().pendingAcks[uid]).toBeUndefined();
    a.stop(); b.stop();
  });

  it('survives a restart of the accepting phone: the pending accept is persisted and goes out after the restart', async () => {
    const a = await fresh(3701, 'Sender4', 3031);
    const b = await fresh(3802, 'Receiver4', 3032);
    link(a, b);
    const uid = await requestOnly(a, b);
    inRange = false;
    await b.nf.sendNearbyFriendAck(uid);
    restart(b, 3899);
    expect(b.chat.getState().pendingAcks[uid]).toBeTruthy();
    inRange = true;
    await b.nf.flushFriendOutbox(Date.now(), true);
    await pump();
    expect(a.friends.getState().friends).toHaveLength(1);
    a.stop(); b.stop();
  });

  it('the requester sees it live: the friends store notifies, the chat gets "Friend added", and it is persisted for after a restart', async () => {
    const a = await fresh(3901, 'Sender5', 3041);
    const b = await fresh(3902, 'Receiver5', 3042);
    link(a, b);
    const seen: number[] = [];
    const unsub = a.friends.subscribe((s: any) => seen.push(s.friends.length));
    const uid = await requestOnly(a, b);
    await b.nf.sendNearbyFriendAck(uid);
    await pump();
    unsub();
    expect(seen).toContain(1);
    const bId = a.friends.getState().friends[0].userId;
    expect(a.chat.getState().chats[bId].some((m: any) => m.sys === 'added')).toBe(true);
    const saved = a.friends.persist.getOptions().partialize(a.friends.getState());
    expect(saved.friends.map((f: any) => f.userId)).toEqual([bId]);
    a.stop(); b.stop();
  });
});

describe('the row the user tapped "Add" on flips to the friend (t558u)', () => {
  it('accepter restarted (new anonymous id) before accepting: only the id on the verified direct acceptance maps to the friend', async () => {
    const a = await fresh(4101, 'Sender6', 3051);
    const b = await fresh(4202, 'Receiver6', 3052);
    link(a, b);
    const uid = await requestOnly(a, b);
    b.radio.nid = 4299; // B's app restarted: its Nearby id rotated
    await b.nf.sendNearbyFriendAck(uid);
    await pump();
    const map = a.chat.getState().nearbyToUser;
    const bId = a.friends.getState().friends[0].userId;
    expect(map[4202]).toBeUndefined(); // a different phone can advertise the retired short id
    expect(map[4299]).toBe(bId); // the id the accept came from
    a.stop(); b.stop();
  });

  it('a stale stored profile.userId on the requester cannot make it reject the accept', async () => {
    const a = await fresh(4301, 'Sender7', 3061);
    const b = await fresh(4402, 'Receiver7', 3062);
    a.app.setState({ profile: { ...a.app.getState().profile, userId: 'HUR-ZZZZ' } });
    link(a, b);
    const uid = await requestOnly(a, b);
    await b.nf.sendNearbyFriendAck(uid);
    await pump();
    expect(a.friends.getState().friends).toHaveLength(1);
    a.stop(); b.stop();
  });
});

describe('works with 1.3.0 / 11.8.0 phones both ways (wire format unchanged)', () => {
  it('the accept body has exactly the fields 1.3.0 reads; nothing new on the wire', async () => {
    const a = await fresh(4501, 'Sender8', 3071);
    const b = await fresh(4602, 'Receiver8', 3072);
    link(a, b);
    const uid = await requestOnly(a, b);
    await b.nf.sendNearbyFriendAck(uid);
    const ack = b.radio.sent.find((w: any) => w.fr === 'ack') as Record<string, unknown>;
    expect(ack).toBeTruthy();
    expect(Object.keys(ack).sort().filter((k) => !['pub', 'fr', 'to', 'pkt', 'ts', 'rid', 'q'].includes(k))).toEqual([]);
    const req = a.radio.sent.find((w: any) => w.fr === 'req') as Record<string, unknown>;
    expect(Object.keys(req).sort().filter((k) => !['pub', 'fr', 'to', 'pkt', 'ts', 'rid', 'q'].includes(k))).toEqual([]);
    a.stop(); b.stop();
  });
});

describe('group-mesh accept route: behaviour', () => {
  it('a signed accept that arrives as a group-mesh text makes the requester a friend (and is never shown as chat)', async () => {
    const a = await fresh(5101, 'SenderM', 3101);
    const b = await fresh(5202, 'ReceiverM', 3102);
    link(a, b);
    const uid = await requestOnly(a, b);
    inRange = false; // the Nearby copy never arrives; only the group-mesh copy does
    await b.nf.sendNearbyFriendAck(uid);
    expect(a.friends.getState().friends).toHaveLength(0);
    const pkt = (b.radio.sent.find((w: any) => w.fr === 'ack') as any).pkt as string;
    expect(a.fmp.handleIncomingFriendMeshText(pkt)).toBe(true);
    expect(a.friends.getState().friends.map((f: any) => f.displayName)).toEqual(['ReceiverM']);
    a.stop(); b.stop();
  });
  it('dispatchFriendPacketOverMesh sends to ONE member with an options object', async () => {
    const send = jest.fn(async () => ({ id: 'x' }));
    let out: boolean | undefined;
    await jest.isolateModulesAsync(async () => {
      jest.doMock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { sendTextMessage: send }, isMeshHeadless: () => false, SOLO_GROUP_PREFIX: 'solo:' }));
      const link = require('@/store/useMeshLinkStore').useMeshLinkStore;
      link.setState({ members: { 777: { memberId: 777, lastHeardMs: Date.now() } } });
      const fmp = require('@/engines/FriendMeshProtocol');
      out = await fmp.dispatchFriendPacketOverMesh('friend_req', { v: 1, userId: 'HUR-AAAA', name: 'T', role: 'pilgrim', ed25519Pk: 'aa', memberId: 777, ts: Date.now() });
    });
    expect(out).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    const args = send.mock.calls[0] as unknown as [string, { to: number }];
    expect(args[0].startsWith('HUR_FR1:')).toBe(true);
    expect(args[1]).toEqual({ to: 777 });
  });
});

describe('group-mesh accept route (QR / same group)', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  it('the private text is sent to ONE member with an options object, never as a group-wide raw line', () => {
    const fm = read('src/engines/FriendMeshProtocol.ts');
    expect(fm).toContain('sendTextMessage(wireText, { to: targetClaims.memberId })');
    expect(fm).not.toMatch(/sendTextMessage\?: \(text: string, toId/);
  });
  it('incoming signed friend packets are consumed by the session (never shown) and outgoing ones are not echoed locally', () => {
    const ms = read('src/engines/MeshSession.ts');
    expect(ms).toMatch(/m\.text\.startsWith\(FRIEND_PACKET_PREFIX\)/);
    expect(ms).toContain('handleIncomingFriendMeshText(m.text)');
  });
  it('Friends "Accept" uses the one retried path, not a single fire-and-forget dispatch', () => {
    const fr = read('app/(modals)/friends.tsx');
    expect(fr).toContain('await sendNearbyFriendAck(accepted.userId)');
    expect(fr).not.toContain("dispatchFriendPacketOverMesh('friend_ack'");
  });
  it('the accept is also sent on the group mesh, at most 6 times, and a QR request without a Nearby id is still answered', () => {
    const nf = read('src/features/nearby/nearbyFriends.ts');
    expect(nf).toContain("dispatchFriendPacketOverMesh('friend_ack'");
    expect(nf).toContain('ACK_MESH_MAX_TRIES = 6');
    expect(nf).toMatch(/\(!nearbyId && !findFriend\(userId\)\)/);
  });
});


/* ------------------------------------------------------------------------------------------------------------------ */
/* t560u: "the other phone received my message but I only ever see ONE tick" — the receipt travels the same return path  */
/* ------------------------------------------------------------------------------------------------------------------ */
async function pair(an: number, bn: number, base: number) {
  const a = await fresh(an, 'Aaa' + base, base);
  const b = await fresh(bn, 'Bbb' + base, base + 1);
  link(a, b);
  const aId = await requestOnly(a, b);
  await b.nf.sendNearbyFriendAck(aId);
  await pump();
  const bId = a.friends.getState().friends[0].userId as string;
  expect(a.friends.getState().friends).toHaveLength(1);
  expect(b.friends.getState().friends).toHaveLength(1);
  return { a, b, aId, bId };
}
const mineOf = (p: Phone, uid: string) => (p.chat.getState().chats[uid] ?? []).filter((m: any) => m.mine && !m.sys);
const statusOf = (p: Phone, uid: string) => mineOf(p, uid)[0]?.st;
const cut = (from: Phone) => { const keep = from.radio.peers.slice(); from.radio.peers.length = 0; return () => { from.radio.peers.push(...keep); }; };

describe('delivery receipts are retried, idempotent and applied live / after restart (t560u)', () => {
  it('the receipt is lost on the way back: the message stays on one tick, then turns to two ticks when the receiver retries (no re-send from the sender)', async () => {
    const { a, b, bId } = await pair(6101, 6202, 6001);
    const restore = cut(b); // B -> A frames vanish; A -> B still works (the screenshot)
    await a.nf.sendFriendDm(bId, 'Hi');
    await pump();
    expect(textsOf(b, a.friends.getState().friends[0] ? b.friends.getState().friends[0].userId : '')).toEqual(['Hi']);
    expect(statusOf(a, bId)).toBe('sent');
    expect(Object.keys(b.chat.getState().pendingReceipts).length).toBe(1);
    restore();
    await b.nf.flushFriendOutbox(Date.now() + 25_000); // first retry is due after 20 s
    await pump();
    expect(statusOf(a, bId)).toBe('delivered');
    a.stop(); b.stop();
  });

  it('receipts are also pushed on every link-up (force flush), at most every 15 s per receipt', async () => {
    const { a, b, bId } = await pair(6301, 6402, 6011);
    const restore = cut(b);
    await a.nf.sendFriendDm(bId, 'Hello');
    await pump();
    restore();
    const t = Date.now();
    await b.nf.flushFriendOutbox(t + 1_000, true); // too soon after the first try: skipped
    await pump();
    expect(statusOf(a, bId)).toBe('sent');
    await b.nf.flushFriendOutbox(t + 20_000, true);
    await pump();
    expect(statusOf(a, bId)).toBe('delivered');
    a.stop(); b.stop();
  });

  it('survives a restart of the SENDER: the status is applied to the stored chat and stays after another restart', async () => {
    const { a, b, bId } = await pair(6501, 6602, 6021);
    const restore = cut(b);
    await a.nf.sendFriendDm(bId, 'Salam');
    await pump();
    restart(a, 6599);
    restore();
    await b.nf.flushFriendOutbox(Date.now() + 25_000);
    await pump();
    expect(statusOf(a, bId)).toBe('delivered');
    const saved = a.chat.persist.getOptions().partialize(a.chat.getState());
    expect(saved.chats[bId].find((m: any) => m.mine && !m.sys).st).toBe('delivered');
    a.stop(); b.stop();
  });

  it('survives a restart of the RECEIVER: the owed receipt is persisted and goes out after the restart', async () => {
    const { a, b, bId } = await pair(6701, 6802, 6031);
    const restore = cut(b);
    await a.nf.sendFriendDm(bId, 'After restart');
    await pump();
    restart(b, 6899);
    expect(Object.keys(b.chat.getState().pendingReceipts).length).toBe(1);
    restore();
    await b.nf.flushFriendOutbox(Date.now() + 25_000);
    await pump();
    expect(statusOf(a, bId)).toBe('delivered');
    a.stop(); b.stop();
  });

  it('idempotent: duplicates change nothing, delivered never goes back, and the owed receipt is forgotten after 24 h', async () => {
    const { a, b, bId } = await pair(6901, 7002, 6041);
    await a.nf.sendFriendDm(bId, 'Once');
    await pump();
    expect(statusOf(a, bId)).toBe('delivered');
    const t = Date.now();
    for (let i = 1; i <= 4; i++) { await b.nf.flushFriendOutbox(t + i * 60_000, true); await pump(); }
    expect(statusOf(a, bId)).toBe('delivered');
    expect(mineOf(a, bId)).toHaveLength(1);
    await b.nf.flushFriendOutbox(t + 25 * 3600_000, true);
    expect(Object.keys(b.chat.getState().pendingReceipts)).toHaveLength(0);
    a.stop(); b.stop();
  });

  it('both directions: B -> A is confirmed to B just like A -> B', async () => {
    const { a, b, aId, bId } = await pair(7101, 7202, 6051);
    await b.nf.sendFriendDm(aId, 'Reply');
    await a.nf.sendFriendDm(bId, 'Question');
    await pump();
    expect(statusOf(b, aId)).toBe('delivered');
    expect(statusOf(a, bId)).toBe('delivered');
    a.stop(); b.stop();
  });

  it('1.3.0 interop: a receipt stamped with a STALE userId (older builds used the stored profile id) is still accepted via the claimed member id', async () => {
    const { a, b, bId } = await pair(7301, 7402, 6061);
    b.radio.mutate = (w: any) => { if (w.fdr === 1) w.from = 'HUR-ZZZZ'; };
    await a.nf.sendFriendDm(bId, 'Stale id');
    await pump();
    expect(statusOf(a, bId)).toBe('delivered');
    a.stop(); b.stop();
  });

  it('1.3.0 interop: a receipt addressed to the stored (stale) profile id of this phone is accepted too', async () => {
    const { a, b, bId } = await pair(7501, 7602, 6071);
    a.app.setState({ profile: { ...a.app.getState().profile, userId: 'HUR-YYYY' } });
    b.radio.mutate = (w: any) => { if (w.fdr === 1) w.to = 'HUR-YYYY'; };
    await a.nf.sendFriendDm(bId, 'Stale to');
    await pump();
    expect(statusOf(a, bId)).toBe('delivered');
    a.stop(); b.stop();
  });

  it('the receipt on the wire has only the fields 1.3.0 reads', async () => {
    const { a, b, bId } = await pair(7701, 7802, 6081);
    await a.nf.sendFriendDm(bId, 'Wire');
    await pump();
    const rc = b.radio.sent.find((w: any) => w.fdr === 1) as Record<string, unknown>;
    expect(rc).toBeTruthy();
    expect(Object.keys(rc).filter((k) => !['pub', 'fdr', 'to', 'from', 'fm', 'id', 's', 'tm', 'cs', 'rs'].includes(k))).toEqual([]);
    a.stop(); b.stop();
  });

  it('back-off schedule: 20 s, 1 min, 3 min, 10 min, 30 min, 1 h, 2 h, 4 h, 8 h, 12 h (then stays 12 h)', async () => {
    const p = await fresh(7901, 'Sched', 6090);
    const d = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 40].map((i) => p.nf.receiptRetryDelay(i));
    expect(d).toEqual([20e3, 60e3, 180e3, 600e3, 1800e3, 3600e3, 7200e3, 14400e3, 28800e3, 43200e3, 43200e3, 43200e3]);
    p.stop();
  });

  it('a friend whose x25519 key / member id changed is refreshed from a SIGNED accept, only when the signing key matches', async () => {
    const p = await fresh(8001, 'Keys', 6100);
    p.friends.setState({ friends: [{ userId: 'HUR-AAAA', memberId: 11, displayName: 'F', role: 'pilgrim', ed25519PublicKeyHex: 'ed1', x25519PublicKey: 'oldKey', addedAtMs: 1, lastSeenMs: 1 }] });
    const bad = p.friends.getState().refreshFriendFromClaims({ userId: 'HUR-AAAA', ed25519Pk: 'OTHER', x25519Pk: 'evil', memberId: 12 });
    expect(bad).toEqual({ changed: false, keyChanged: false });
    expect(p.friends.getState().friends[0].x25519PublicKey).toBe('oldKey');
    const ok = p.friends.getState().refreshFriendFromClaims({ userId: 'HUR-AAAA', ed25519Pk: 'ed1', x25519Pk: 'newKey', memberId: 12 });
    expect(ok).toEqual({ changed: true, keyChanged: true });
    expect(p.friends.getState().friends[0]).toMatchObject({ x25519PublicKey: 'newKey', memberId: 12 });
    expect(p.friends.getState().refreshFriendFromClaims({ userId: 'HUR-AAAA', ed25519Pk: 'ed1', x25519Pk: 'newKey', memberId: 12 })).toEqual({ changed: false, keyChanged: false });
    p.stop();
  });
});
