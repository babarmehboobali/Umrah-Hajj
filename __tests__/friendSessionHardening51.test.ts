/**
 * Port of RoamMesh 5.1 security fixes F5 and F6 to Hajj's forward-secret friend sessions (GAP_ANALYSIS P4).
 * Neither changes the wire: no new field, no new frame, nothing new is advertised.
 *
 *  F5 — an X3DH first message could rebuild its old session (after its digest left the 300-entry `opened` list, or
 *       after a reset cleared that list), replace the current session and bring back that session's message keys.
 *       Now an ephemeral key builds a session once per friend.
 *  F6 — the ratchet state was written after the frame left; a crash in between brought back a used sending chain.
 *       Now a v3 frame / a receipt leaves only after the session store write resolved (write-ahead).
 *
 * Not ported (they need RoamMesh's `rk` re-key protocol, which would change what Hajj advertises): F1–F4, F7. See the
 * P4 commit message.
 */
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn((n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  digestStringAsync: jest.fn(async () => 'abc'),
  randomUUID: () => require('crypto').randomUUID(),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

import { randomBytes } from 'crypto';
import { x25519 } from '@noble/curves/ed25519';
import { toBase64 } from '@/crypto/bytes';
import type { PartyIdentity } from '@/crypto/friendRatchet';

type Sessions = typeof import('@/features/nearby/friendSessions');
const rnd = (n: number) => new Uint8Array(randomBytes(n));

interface Side {
  s: Sessions;
  me: PartyIdentity;
  priv: Uint8Array;
}

function side(userId: string): Side {
  let s!: Sessions;
  jest.isolateModules(() => {
    s = require('@/features/nearby/friendSessions');
  });
  s.__resetFriendSessionsForTests(rnd);
  const priv = rnd(32);
  return { s, priv, me: { userId, ed25519Hex: randomBytes(32).toString('hex'), x25519B64: toBase64(x25519.getPublicKey(priv)) } };
}

/** A ('HUR-A' sorts lower) starts the session; both know each other's advert. */
function pair(): { a: Side; b: Side } {
  const a = side('HUR-A');
  const b = side('HUR-B');
  const now = Date.now();
  a.s.notePeerCap(b.me.userId, b.s.myCapAdvert(now)!, now);
  b.s.notePeerCap(a.me.userId, a.s.myCapAdvert(now)!, now);
  return { a, b };
}

const seal = (from: Side, to: Side, text: string) => {
  const env = from.s.sealV3(from.me, from.priv, to.me, text, Date.now());
  expect(env).toBeTruthy();
  return env!;
};
const open = (at: Side, from: Side, env: object) => at.s.openV3(at.me, at.priv, from.me, env as never, Date.now());

describe('F5: an X3DH ephemeral key builds a session only once', () => {
  it('several first messages of the same handshake still open (same ephemeral key, before any reply)', () => {
    const { a, b } = pair();
    const m1 = seal(a, b, 'm1');
    const m2 = seal(a, b, 'm2');
    expect(m1.x?.ek).toBeTruthy();
    expect(m2.x?.ek).toBe(m1.x?.ek);
    expect(open(b, a, m1)).toEqual({ ok: true, text: 'm1' });
    expect(open(b, a, m2)).toEqual({ ok: true, text: 'm2' });
  });

  it('a replayed first message after its digest aged out does not rebuild the old session or re-deliver its text', () => {
    const { a, b } = pair();
    const first = seal(a, b, 'first');
    expect(open(b, a, first)).toEqual({ ok: true, text: 'first' });
    expect(open(a, b, seal(b, a, 'reply'))).toMatchObject({ ok: true });
    const later = seal(a, b, 'later');
    expect(later.x).toBeUndefined();
    expect(open(b, a, later)).toEqual({ ok: true, text: 'later' });
    // The 300-entry digest list moved on (simulated): only the ephemeral-key rule can refuse it now.
    const snap = b.s.__exportFriendSessions();
    b.s.__importFriendSessions({ ...snap, opened: {} });
    const before = JSON.stringify(b.s.__exportFriendSessions().sessions);
    expect(open(b, a, first)).toEqual({ ok: false, replay: false });
    // The current session is untouched: the friend's next message still opens, and B can still answer.
    expect(JSON.stringify(b.s.__exportFriendSessions().sessions)).toBe(before);
    expect(open(b, a, seal(a, b, 'next'))).toEqual({ ok: true, text: 'next' });
    expect(open(a, b, seal(b, a, 'answer'))).toMatchObject({ ok: true, text: 'answer' });
  });

  it('after a reset (dropSession clears the digest list) an old first message still cannot rebuild its session', () => {
    const { a, b } = pair();
    const first = seal(a, b, 'before reset');
    expect(open(b, a, first)).toMatchObject({ ok: true });
    b.s.dropSession(a.me.userId);
    expect(b.s.hasSession(a.me.userId)).toBe(false);
    expect(open(b, a, first)).toEqual({ ok: false, replay: false });
    expect(b.s.hasSession(a.me.userId)).toBe(false);
  });

  it('a genuinely new session from the friend (fresh ephemeral key) is still accepted and replaces the old one', () => {
    const { a, b } = pair();
    expect(open(b, a, seal(a, b, 'old session'))).toMatchObject({ ok: true });
    // A loses its state (reinstall) and starts again.
    a.s.dropSession(b.me.userId);
    const fresh = seal(a, b, 'new session');
    expect(fresh.x).toBeTruthy();
    expect(open(b, a, fresh)).toEqual({ ok: true, text: 'new session' });
    expect(open(a, b, seal(b, a, 'on the new session'))).toMatchObject({ ok: true, text: 'on the new session' });
  });

  it('used ephemeral keys are bounded, persisted with the sessions, and forgotten with the friend', () => {
    const { a, b } = pair();
    expect(open(b, a, seal(a, b, 'x'))).toMatchObject({ ok: true });
    const eks = b.s.__exportFriendSessions().eks[a.me.userId];
    expect(eks).toHaveLength(1);
    expect(b.s.USED_EK_MAX).toBe(64);
    // A store written before this field existed still loads (and accepts sessions).
    const legacy = { ...b.s.__exportFriendSessions() } as Record<string, unknown>;
    delete legacy.eks;
    b.s.__importFriendSessions(legacy as never);
    expect(b.s.__exportFriendSessions().eks).toEqual({});
    b.s.__importFriendSessions({ ...b.s.__exportFriendSessions(), eks: { [a.me.userId]: eks! } });
    b.s.forgetFriend(a.me.userId);
    expect(b.s.__exportFriendSessions().eks[a.me.userId]).toBeUndefined();
  });
});

// ---- F6: two phones over a simulated public Nearby channel (same pattern as fdm3DualOpen1180) ------------------------

type Hooks = { keyBase64: string; onLinkUp?: () => void; onBody: (raw: unknown, senderId: number, hops: number, frameId: string) => void } | null;
const queue: (() => void)[] = [];

class FakeRadio {
  running = true;
  publicChannel: Hooks = null;
  peers: FakeRadio[] = [];
  sent: Record<string, unknown>[] = [];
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
    return this.peers.length;
  }
  async sendPublic(body: object) {
    if (!this.publicChannel || !this.running) return null;
    const wire = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
    this.sent.push(wire);
    for (const p of this.peers) {
      const from = this.nid;
      queue.push(() => p.publicChannel?.onBody(JSON.parse(JSON.stringify(wire)), from, 1, `f${Math.random()}`));
    }
    return { links: this.peers.length, frameId: 'f', senderId: this.nid };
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
  sessions: Sessions;
  /** While set, writes of the friend-session store wait for it (a slow / interrupted disk write). */
  hold: { gate: Promise<void> | null };
  stop: () => void;
}
const SESSION_STORE = 'smartpath-fdm3-v1';
const alive: Phone[] = [];

async function makePhone(nid: number, name: string, memberId: number): Promise<Phone> {
  const radio = new FakeRadio(nid);
  const hold: Phone['hold'] = { gate: null };
  let phone!: Phone;
  jest.isolateModules(() => {
    jest.doMock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: radio, isMeshHeadless: () => false, SOLO_GROUP_PREFIX: 'solo:' }));
    jest.doMock('@/store/secureKv', () => {
      const real = jest.requireActual('@/store/secureKv');
      return {
        ...real,
        secureSetItem: async (k: string, v: string) => {
          if (k === SESSION_STORE && hold.gate) await hold.gate;
          return real.secureSetItem(k, v);
        },
      };
    });
    const app = require('@/store/useAppStore').useAppStore;
    const people = require('@/features/nearby/usePeopleNearbyStore').usePeopleNearbyStore;
    const friends = require('@/store/useFriendsStore').useFriendsStore;
    const chat = require('@/features/nearby/useFriendChatStore').useFriendChatStore;
    const nf = require('@/features/nearby/nearbyFriends');
    const svc = require('@/features/nearby/peopleNearbyService');
    const sessions = require('@/features/nearby/friendSessions');
    phone = { radio, app, people, friends, chat, nf, svc, sessions, hold, stop: () => {} };
  });
  await phone.people.persist.rehydrate();
  await phone.app.persist.rehydrate();
  phone.app.setState({ profile: { ...phone.app.getState().profile, memberId, displayName: name } });
  phone.people.getState().setVisible(true);
  phone.stop = phone.svc.startPeopleNearby();
  await phone.sessions.ensureFriendSessions();
  alive.push(phone);
  return phone;
}

afterEach(() => {
  while (alive.length) alive.pop()!.stop();
  jest.dontMock('@/store/secureKv');
  jest.dontMock('@/engines/P2PMeshBridge');
});
beforeEach(() => {
  queue.length = 0;
});

function link(a: Phone, b: Phone) {
  a.radio.peers.push(b.radio);
  b.radio.peers.push(a.radio);
}
async function befriend(a: Phone, b: Phone) {
  expect(await a.nf.sendNearbyFriendRequest(b.radio.nid)).toEqual({ ok: true, links: 1 });
  await pump();
  const incoming = b.friends.getState().requests.find((r: any) => r.direction === 'incoming');
  expect(b.friends.getState().acceptRequest(incoming.userId)).toBeTruthy();
  await b.nf.sendNearbyFriendAck(incoming.userId);
  await pump();
}
const uid = (p: Phone) => p.friends.getState().friends[0].userId as string;
const myMsg = (p: Phone, text: string) => p.chat.getState().chats[uid(p)].find((m: any) => m.mine && m.text === text);
async function talk(a: Phone, b: Phone, text: string) {
  expect((await a.nf.sendFriendDm(uid(a), text)).ok).toBe(true);
  await pump();
  expect(myMsg(a, text).st).toBe('delivered');
}
async function v3Pair(base: number): Promise<{ a: Phone; b: Phone }> {
  const a = await makePhone(base + 1, 'Wa', base + 11);
  const b = await makePhone(base + 2, 'Wb', base + 12);
  link(a, b);
  await befriend(a, b);
  await talk(a, b, 'w1');
  await talk(b, a, 'w2');
  await pump();
  await talk(a, b, 'w3');
  await talk(b, a, 'w4');
  expect(a.nf.friendSupportsV3(uid(a))).toBe(true);
  expect(b.nf.friendSupportsV3(uid(b))).toBe(true);
  return { a, b };
}
function deferred() {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  return { gate, release };
}

describe('F6: write-ahead — nothing forward-secret leaves before the session state is on disk', () => {
  it('a v3 DM is put on the air only after the ratchet state that sealed it was written', async () => {
    const { a, b } = await v3Pair(8100);
    const d = deferred();
    a.hold.gate = d.gate;
    const mark = a.radio.sent.length;
    const sending = a.nf.sendFriendDm(uid(a), 'write-ahead');
    await pump();
    expect(a.radio.sent.slice(mark).filter((w: any) => w.fdm === 1)).toHaveLength(0);
    a.hold.gate = null;
    d.release();
    expect((await sending).ok).toBe(true);
    await pump();
    const out = a.radio.sent.slice(mark).filter((w: any) => w.fdm === 1);
    expect(out.length).toBeGreaterThan(0);
    expect(out[0]!.r).toBeTruthy();
    expect(b.chat.getState().chats[uid(b)].some((m: any) => !m.mine && m.text === 'write-ahead')).toBe(true);
  });

  it('a delivery receipt for a v3 message waits for the receiver\'s session write', async () => {
    const { a, b } = await v3Pair(8200);
    const d = deferred();
    b.hold.gate = d.gate;
    const markB = b.radio.sent.length;
    expect((await a.nf.sendFriendDm(uid(a), 'held receipt')).ok).toBe(true);
    await pump();
    // B opened the message (its ratchet advanced) but its session write has not finished: no receipt yet.
    expect(b.radio.sent.slice(markB).filter((w: any) => w.fdr === 1)).toHaveLength(0);
    expect(myMsg(a, 'held receipt').st).not.toBe('delivered');
    b.hold.gate = null;
    d.release();
    await pump();
    expect(b.radio.sent.slice(markB).filter((w: any) => w.fdr === 1).length).toBeGreaterThan(0);
    expect(myMsg(a, 'held receipt').st).toBe('delivered');
  });
});
