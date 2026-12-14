/**
 * Instruction 01B (B3): friend-to-friend calls without a shared group, and ONE call evaluator for header / button / dial.
 * The radio is simulated (two channel instances wired back-to-back); real two-phone audio is NOT covered here.
 */
import { randomBytes } from 'crypto';
import { FriendCallChannel, type FriendCallInvite } from '@/features/call/friendCallChannel';
import { ReplayWindow, deriveCallKeys, frameAad, openCallFrame, sealCallFrame, type FriendCallWire } from '@/features/call/friendCallCrypto';
import { CALL_TERMINAL_WINDOW_MS, callReducer, friendCallPlan, IDLE_CALL, type CallAudioBody, type CallSignalBody } from '@/mesh/CallProtocol';

let mockProtectedStorageMode: 'encrypted' | 'locked' = 'encrypted';
jest.mock('@/store/secureKv', () => ({
  secureStorageStatus: () => ({ mode: mockProtectedStorageMode, error: '', recovered: false, recoveryRequired: false }),
}));
beforeEach(() => { mockProtectedStorageMode = 'encrypted'; });

const rnd = (n: number) => new Uint8Array(randomBytes(n));
const FAST = new Set(['nearby', 'lan_udp', 'multipeer', 'wifi_aware']);
const NOW = 1_800_000_000_000;

describe('friendCallCrypto', () => {
  const key = rnd(32);
  it('both phones derive matching per-direction keys; directions differ', () => {
    const a = deriveCallKeys(key, 'c1abc', 'HUR-AAAA', 'HUR-BBBB', true);
    const b = deriveCallKeys(key, 'c1abc', 'HUR-BBBB', 'HUR-AAAA', false);
    expect(Buffer.from(a.tx).equals(Buffer.from(b.rx))).toBe(true);
    expect(Buffer.from(a.rx).equals(Buffer.from(b.tx))).toBe(true);
    expect(Buffer.from(a.tx).equals(Buffer.from(a.rx))).toBe(false);
  });
  it('a frame opens only for the same call, direction, sender, recipient and sequence', () => {
    const k = deriveCallKeys(key, 'c1abc', 'HUR-AAAA', 'HUR-BBBB', true).tx;
    const n = rnd(24);
    const ct = sealCallFrame(k, n, frameAad('c1abc', 'HUR-AAAA', 'HUR-BBBB', 5), new TextEncoder().encode('hi'));
    expect(new TextDecoder().decode(openCallFrame(k, n, frameAad('c1abc', 'HUR-AAAA', 'HUR-BBBB', 5), ct)!)).toBe('hi');
    expect(openCallFrame(k, n, frameAad('c1abc', 'HUR-AAAA', 'HUR-BBBB', 6), ct)).toBeNull(); // other seq
    expect(openCallFrame(k, n, frameAad('c2xyz', 'HUR-AAAA', 'HUR-BBBB', 5), ct)).toBeNull(); // other call
    expect(openCallFrame(k, n, frameAad('c1abc', 'HUR-BBBB', 'HUR-AAAA', 5), ct)).toBeNull(); // reflected
    const bad = new Uint8Array(ct); bad[0]! ^= 1;
    expect(openCallFrame(k, n, frameAad('c1abc', 'HUR-AAAA', 'HUR-BBBB', 5), bad)).toBeNull(); // tampered
  });
  it('replay window: each seq once, reordering tolerated, old frames rejected', () => {
    const w = new ReplayWindow(4);
    for (const s of [0, 2, 1]) { expect(w.check(s)).toBe(true); w.commit(s); }
    expect(w.check(1)).toBe(false);
    for (const s of [10]) { expect(w.check(s)).toBe(true); w.commit(s); }
    expect(w.check(5)).toBe(false); // older than the window
    expect(w.check(-1)).toBe(false);
  });
});

/** Two phones, each with its own FriendCallChannel; invites cross on the "friend channel", frames on the "live link". */
function pair() {
  const delivered: Record<'A' | 'B', Array<{ from: number; body: CallSignalBody | CallAudioBody }>> = { A: [], B: [] };
  const wireLog: FriendCallWire[] = [];
  const A = new FriendCallChannel();
  const B = new FriendCallChannel();
  let clock = NOW;
  const mk = (self: 'A' | 'B', me: string, mid: number, other: () => FriendCallChannel) => ({
    sendLive: async (w: FriendCallWire) => { wireLog.push(w); other().onLive(JSON.parse(JSON.stringify(w))); return 1; },
    myUserId: () => me,
    peerAllowed: () => true,
    selfMemberId: () => mid,
    deliver: (from: number, body: CallSignalBody | CallAudioBody) => { delivered[self].push({ from, body }); return true; },
    random: rnd,
    now: () => clock,
  });
  A.configure(mk('A', 'HUR-AAAA', 11, () => B));
  B.configure(mk('B', 'HUR-BBBB', 22, () => A));
  // Friend channel (already authenticated in the app): A's invite reaches B as "from HUR-AAAA, member 11".
  A.setInviteSender(async (_uid, inv: FriendCallInvite) => B.onInvite('HUR-AAAA', 11, JSON.parse(JSON.stringify(inv)), 'Ali (my contact)'));
  B.setInviteSender(async (_uid, inv: FriendCallInvite) => A.onInvite('HUR-BBBB', 22, JSON.parse(JSON.stringify(inv)), 'Sara'));
  return { A, B, delivered, wireLog, tick: (ms: number) => { clock += ms; } };
}

describe('FriendCallChannel — two friends, NO shared group', () => {
  it('D-OWN-3-B: friend call audio and nonterminal controls stop while locked; one terminal remains allowed', async () => {
    mockProtectedStorageMode = 'encrypted';
    const { A, B, delivered } = pair();
    expect(A.registerOutgoing('c3lock', 'HUR-BBBB', 22)).toBe(true);
    expect(await A.send({ k: 'call', t: 'invite', cid: 'c3lock', to: 22, n: 'Ali', at: NOW }, A.binding('c3lock', 22)!)).toBe(1);
    mockProtectedStorageMode = 'locked';

    expect(await B.send({ k: 'call', t: 'ring', cid: 'c3lock', to: 11, at: NOW }, B.binding('c3lock', 11)!)).toBe(0);
    expect(await B.send({ k: 'call', t: 'terminal_ack', cid: 'c3lock', to: 11, at: NOW }, B.binding('c3lock', 11)!)).toBe(0);
    expect(await B.send({ k: 'calla', cid: 'c3lock', to: 11, seq: 0, op: 'T3B1cw==', at: NOW }, B.binding('c3lock', 11)!)).toBe(0);
    expect(await B.send({ k: 'call', t: 'end', cid: 'c3lock', to: 11, at: NOW }, B.binding('c3lock', 11)!)).toBe(1);
    expect(delivered.A.filter(item => item.body.k === 'call' && item.body.t === 'end')).toHaveLength(1);

    const C = new FriendCallChannel();
    const deps = {
      sendLive: async () => 1, myUserId: () => 'HUR-CCCC',
      peerAllowed: () => true, selfMemberId: () => 33,
      deliver: () => true, random: rnd, now: () => NOW,
    };
    C.configure(deps);
    expect(C.onInvite('HUR-BBBB', 22, { k: 'call', cid: 'c3new', key: Buffer.from(rnd(32)).toString('base64'), at: NOW }, 'Peer')).toBe(false);
    expect(C.owns('c3new')).toBe(false);
  });

  it('invite rings the friend; ring/accept/audio come back authenticated; names come from OUR contacts', async () => {
    mockProtectedStorageMode = 'encrypted';
    const { A, B, delivered, wireLog } = pair();
    expect(A.registerOutgoing('c1abc', 'HUR-BBBB', 22)).toBe(true);
    expect(await A.send({ k: 'call', t: 'invite', cid: 'c1abc', to: 22, n: 'evil spoofed name', at: NOW }, A.binding('c1abc', 22)!)).toBe(1);
    expect(delivered.B).toHaveLength(1);
    expect(delivered.B[0]).toMatchObject({ from: 11, body: { k: 'call', t: 'invite', cid: 'c1abc', to: 22, n: 'Ali (my contact)' } });
    expect(B.owns('c1abc')).toBe(true);
    await B.send({ k: 'call', t: 'ring', cid: 'c1abc', to: 11, at: NOW }, B.binding('c1abc', 11)!);
    await B.send({ k: 'call', t: 'accept', cid: 'c1abc', to: 11, at: NOW }, B.binding('c1abc', 11)!);
    await B.send({ k: 'calla', cid: 'c1abc', to: 11, seq: 0, op: 'T3B1cw==', at: NOW }, B.binding('c1abc', 11)!);
    expect(delivered.A.map((d) => (d.body.k === 'call' ? d.body.t : 'audio'))).toEqual(['ring', 'accept', 'audio']);
    expect(delivered.A.every((d) => d.from === 22 && d.body.to === 11)).toBe(true);
    // Nothing identifying in clear on the live link: no user ids, no names, no plaintext audio.
    const air = JSON.stringify(wireLog);
    expect(air).not.toMatch(/HUR-|Ali|Sara|T3B1cw/);
  });
  it('replayed, tampered, reflected and unknown-call frames are dropped', async () => {
    const { A, B, delivered, wireLog } = pair();
    A.registerOutgoing('c2abc', 'HUR-BBBB', 22);
    await A.send({ k: 'call', t: 'invite', cid: 'c2abc', to: 22, at: NOW }, A.binding('c2abc', 22)!);
    await B.send({ k: 'call', t: 'accept', cid: 'c2abc', to: 11, at: NOW }, B.binding('c2abc', 11)!);
    const n = delivered.A.length;
    const last = wireLog[wireLog.length - 1]!;
    expect(A.onLive({ ...last })).toBe(true); // replay
    expect(A.onLive({ ...last, x: last.x.slice(0, -4) + 'AAAA' })).toBe(true); // tampered
    expect(B.onLive({ ...last })).toBe(true); // reflected to its own sender
    expect(A.onLive({ ...last, c: 'zzzz9' })).toBe(true); // unknown call
    expect(delivered.A.length).toBe(n);
    expect(delivered.B.length).toBe(1); // only the invite
  });
  it('keeps terminal signalling authenticated during the retry window, then releases the friend key', async () => {
    jest.useFakeTimers();
    try {
      const { A, B, delivered } = pair();
      expect(A.registerOutgoing('c2end', 'HUR-BBBB', 22)).toBe(true);
      await A.send({ k: 'call', t: 'invite', cid: 'c2end', to: 22, at: NOW }, A.binding('c2end', 22)!);
      A.finish('c2end');
      B.finish('c2end');
      jest.advanceTimersByTime(5000);
      expect(await A.send({ k: 'call', t: 'cancel', cid: 'c2end', to: 22, at: NOW }, A.binding('c2end', 22)!)).toBe(1);
      expect(await B.send({ k: 'call', t: 'terminal_ack', cid: 'c2end', to: 11, at: NOW }, B.binding('c2end', 11)!)).toBe(1);
      expect(delivered.A).toContainEqual({ from: 22, body: { k: 'call', t: 'terminal_ack', cid: 'c2end', to: 11, at: NOW } });
      jest.advanceTimersByTime(CALL_TERMINAL_WINDOW_MS - 5000);
      expect(A.owns('c2end')).toBe(false);
      expect(B.owns('c2end')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a stale invite (old re-send) does not ring; an invite never travels on the live link', async () => {
    const { A, B, delivered } = pair();
    A.registerOutgoing('c3abc', 'HUR-BBBB', 22);
    // An invite stamped a minute ago (e.g. a late re-send) must not ring.
    expect(B.onInvite('HUR-AAAA', 11, { k: 'call', cid: 'c3abc', key: Buffer.from(rnd(32)).toString('base64'), at: NOW - 60_000 }, 'Ali')).toBe(false);
    expect(delivered.B).toHaveLength(0);
    expect(A.onLive({ fc: 1, c: 'c3abc', s: 0, n: 'AAAA', x: 'AAAA' })).toBe(true);
  });
  it('the reducer: callee confirms with ring, caller then (and only then) shows Ringing', () => {
    const dial = callReducer(IDLE_CALL, { type: 'dial', cid: 'c4abc', peerId: 22, peerName: 'Sara', now: NOW });
    expect(dial.state.remoteRinging).toBeFalsy();
    const incoming = callReducer(IDLE_CALL, { type: 'signal', from: 11, selfId: 22, now: NOW, body: { k: 'call', t: 'invite', cid: 'c4abc', to: 22, n: 'Ali', at: NOW } });
    expect(incoming.effects).toContainEqual({ kind: 'send', t: 'ring', cid: 'c4abc', to: 11 });
    const rung = callReducer(dial.state, { type: 'signal', from: 22, selfId: 11, now: NOW + 300, body: { k: 'call', t: 'ring', cid: 'c4abc', to: 11, at: NOW } });
    expect(rung.state.remoteRinging).toBe(true);
    expect(rung.state.phase).toBe('calling');
  });
  it('dip tolerance: the call survives silence shorter than CALL_LINK_DROP_MS and drops after it', () => {
    let st = callReducer(IDLE_CALL, { type: 'dial', cid: 'c5abc', peerId: 22, peerName: 'Sara', now: NOW }).state;
    st = callReducer(st, { type: 'signal', from: 22, selfId: 11, now: NOW + 500, body: { k: 'call', t: 'accept', cid: 'c5abc', to: 11, at: NOW } }).state;
    for (const dip of [1_000, 3_000, 5_000, 8_900]) expect(callReducer(st, { type: 'tick', now: NOW + 500 + dip }).state.phase).toBe('active');
    expect(callReducer(st, { type: 'tick', now: NOW + 500 + 9_000 }).state.endReason).toBe('link_lost');
  });
});

describe('ONE evaluator: header, button, People row and dial agree (01B §4.2)', () => {
  const base = { now: NOW, fastTransports: FAST, nativeAvailable: true, groupPeer: undefined };
  it('live friend, call-capable, heard directly on a fast link → rings on the friend channel (no group)', () => {
    expect(friendCallPlan({ ...base, link: 'live', friendCallCapable: true, friendTransport: 'nearby', friendDirect: true })).toEqual({ decision: 'ok', route: 'friend' });
    expect(friendCallPlan({ ...base, link: 'live', friendCallCapable: true, friendTransport: 'lan_udp', friendDirect: true })).toEqual({ decision: 'ok', route: 'friend' });
  });
  it('live but Bluetooth only, or only via a relay hop → ble_only, shown before the tap', () => {
    expect(friendCallPlan({ ...base, link: 'live', friendCallCapable: true, friendTransport: 'ble', friendDirect: true }).decision).toBe('ble_only');
    expect(friendCallPlan({ ...base, link: 'live', friendCallCapable: true, friendTransport: 'nearby', friendDirect: false }).decision).toBe('ble_only');
  });
  it('their app cannot take friend calls and no shared group → no_shared_group (says so in the header)', () => {
    expect(friendCallPlan({ ...base, link: 'live', friendCallCapable: false, friendTransport: 'nearby', friendDirect: true }).decision).toBe('no_shared_group');
  });
  it('older group channel still works when the friend is a fresh group member on a fast link', () => {
    expect(friendCallPlan({ ...base, link: 'live', groupPeer: { transport: 'nearby', lastHeardMs: NOW - 2_000 } })).toEqual({ decision: 'ok', route: 'group' });
  });
  it('recent / offline never ring (no fake ringing — 01A rule kept)', () => {
    for (const link of ['recent', 'offline'] as const) expect(friendCallPlan({ ...base, link, friendCallCapable: true, friendTransport: 'nearby', friendDirect: true }).decision).toBe('not_live');
  });
});
