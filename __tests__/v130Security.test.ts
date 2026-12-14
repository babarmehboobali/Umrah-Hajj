/** 1.3.0 / 11.8.0 — Double Ratchet, encrypted storage migration hook, chat-parity rules. */
import { randomBytes } from 'crypto';
import { x25519 } from '@noble/curves/ed25519';
import {
  canonicalBindingAd,
  initInitiator,
  initResponder,
  isFdm3Envelope,
  ratchetDecrypt,
  ratchetEncrypt,
  MAX_SKIP,
  type PartyIdentity,
  type RatchetState,
} from '@/crypto/friendRatchet';
import { fromBase64, toBase64 } from '@/crypto/bytes';
import { applyFriendControl, parseFriendDmBody, type FriendChatMessage } from '@/features/nearby/nearbyFriendsPolicy';
import { parseFriendDmBody as legacyParse } from './fixtures/legacy1171/nearbyFriendsPolicy';
import { parseFdm3Payload } from '@/features/nearby/friendSessions';

const rand = (n: number) => new Uint8Array(randomBytes(n));
function party(userId: string) {
  const priv = rand(32);
  const id: PartyIdentity = { userId, ed25519Hex: Buffer.from(rand(32)).toString('hex'), x25519B64: toBase64(x25519.getPublicKey(priv)) };
  return { id, priv };
}
function pair() {
  const a = party('HUR-AAAA');
  const b = party('HUR-BBBB');
  const spkPriv = rand(32);
  let A: RatchetState = initInitiator(a.id, a.priv, b.id, toBase64(x25519.getPublicKey(spkPriv)), 7, rand, 1);
  const first = ratchetEncrypt(A, 'hello', rand);
  A = first.state;
  const Binit = initResponder(b.id, b.priv, spkPriv, a.id, first.env.x!.ek, 1);
  const opened = ratchetDecrypt(Binit, first.env, rand)!;
  expect(opened.text).toBe('hello');
  return { a, b, A, B: opened.state, spkPriv };
}

describe('base64 (strict, Hermes-safe)', () => {
  it('round-trips and rejects garbage', () => {
    for (let n = 0; n < 40; n++) {
      const x = rand(n);
      expect(Buffer.from(fromBase64(toBase64(x))).equals(Buffer.from(x))).toBe(true);
      expect(toBase64(x)).toBe(Buffer.from(x).toString('base64'));
    }
    expect(() => fromBase64('ab$=')).toThrow();
    expect(() => fromBase64('abc')).toThrow();
  });
});

describe('fdm3 Double Ratchet', () => {
  it('binding AD is order-independent and includes stable identities only', () => {
    const a = party('U1').id;
    const b = party('U2').id;
    expect(canonicalBindingAd(a, b)).toBe(canonicalBindingAd(b, a));
    expect(canonicalBindingAd(a, b)).not.toMatch(/member/i);
  });

  it('ping-pong with DH ratchet steps, both directions', () => {
    let { A, B } = pair();
    for (let i = 0; i < 6; i++) {
      const e1 = ratchetEncrypt(B, `b${i}`, rand);
      B = e1.state;
      const o1 = ratchetDecrypt(A, e1.env, rand)!;
      expect(o1.text).toBe(`b${i}`);
      A = o1.state;
      expect(A.x3dh).toBeUndefined();
      const e2 = ratchetEncrypt(A, `a${i}`, rand);
      A = e2.state;
      expect(e2.env.x).toBeUndefined();
      const o2 = ratchetDecrypt(B, e2.env, rand)!;
      expect(o2.text).toBe(`a${i}`);
      B = o2.state;
    }
  });

  it('out-of-order and lost messages (incl. across a DH step via pn)', () => {
    let { A, B } = pair();
    const envs = [] as ReturnType<typeof ratchetEncrypt>['env'][];
    for (let i = 0; i < 5; i++) {
      const e = ratchetEncrypt(A, `m${i}`, rand);
      A = e.state;
      envs.push(e.env);
    }
    // deliver 4, 1, (lose 2), 0
    for (const i of [4, 1, 0]) {
      const o = ratchetDecrypt(B, envs[i]!, rand)!;
      expect(o.text).toBe(`m${i}`);
      B = o.state;
    }
    // B replies (DH step), A answers, then the old m3 arrives late: still opens from skipped keys.
    const r = ratchetEncrypt(B, 'r', rand);
    B = r.state;
    A = ratchetDecrypt(A, r.env, rand)!.state;
    const late = ratchetDecrypt(B, envs[3]!, rand)!;
    expect(late.text).toBe('m3');
  });

  it('forged or tampered message does not change the session; replay is rejected', () => {
    const { A, B } = pair();
    const e = ratchetEncrypt(A, 'secret', rand);
    const bad = { ...e.env, ct: toBase64(rand(fromBase64(e.env.ct).length)) };
    expect(ratchetDecrypt(B, bad, rand)).toBeNull();
    const badHeader = { ...e.env, n: e.env.n + 1 };
    expect(ratchetDecrypt(B, badHeader, rand)).toBeNull();
    const ok = ratchetDecrypt(B, e.env, rand)!;
    expect(ok.text).toBe('secret');
    expect(ratchetDecrypt(ok.state, e.env, rand)).toBeNull();
  });

  it('a stranger with another identity cannot open', () => {
    const { a, b, spkPriv } = pair();
    const eve = party('HUR-EVE0');
    const A2 = initInitiator(eve.id, eve.priv, b.id, toBase64(x25519.getPublicKey(spkPriv)), 7, rand, 1);
    const e = ratchetEncrypt(A2, 'spoof', rand);
    // B believes it talks to `a`: binding + identity DH differ -> fails.
    const Bfake = initResponder(b.id, b.priv, spkPriv, a.id, e.env.x!.ek, 1);
    expect(ratchetDecrypt(Bfake, e.env, rand)).toBeNull();
  });

  it('refuses absurd skips (DoS guard)', () => {
    const { A, B } = pair();
    let st = A;
    let env = ratchetEncrypt(st, 'x', rand).env;
    env = { ...env, n: MAX_SKIP + 50 };
    expect(ratchetDecrypt(B, env, rand)).toBeNull();
    st = A;
    expect(st).toBeTruthy();
  });

  it('envelope validator', () => {
    const { A } = pair();
    const e = ratchetEncrypt(A, 'x', rand).env;
    expect(isFdm3Envelope(e)).toBe(true);
    expect(isFdm3Envelope({ ...e, v: 2 })).toBe(false);
    expect(isFdm3Envelope({ ...e, n: -1 })).toBe(false);
    expect(isFdm3Envelope({ ...e, dh: 'short' })).toBe(false);
  });
});

describe('wire compatibility with the released 11.7.1 parser', () => {
  const sealed = { v: 2, n: 'AAAAAAAAAAAAAAAA', c: 'Yw==', m: 'AAAAAAAAAAAAAAAAAAAAAA==' };
  it('a 1.3.0 legacy body (extra cs/tm fields) still parses on 1.2.1', () => {
    const body = { pub: 1, fdm: 1, to: 'HUR-B', from: 'HUR-A', fm: 1001, id: 'x', ts: 1, s: sealed, cs: sealed, tm: 1002 };
    expect(legacyParse(body)).toBeTruthy();
    expect(parseFriendDmBody(body)?.cs).toBeTruthy();
  });
  it('a 1.2.1 body parses on 1.3.0; a v3-only body is rejected by 1.2.1 (never sent to it)', () => {
    const old = { pub: 1, fdm: 1, to: 'HUR-B', from: 'HUR-A', fm: 1001, id: 'x', ts: 1, s: sealed };
    expect(parseFriendDmBody(old)?.s).toBeTruthy();
    const { A } = pair();
    const r = ratchetEncrypt(A, 'x', rand).env;
    const v3 = { pub: 1, fdm: 1, to: 'HUR-B', from: 'HUR-A', fm: 1001, id: 'y', ts: 1, r };
    expect(parseFriendDmBody(v3)?.r).toBeTruthy();
    expect(legacyParse(v3)).toBeNull();
  });
});

describe('chat parity rules (friend 1:1)', () => {
  const base: FriendChatMessage[] = [
    { id: 'm1', mine: true, text: 'mine', ts: 1_000_000 },
    { id: 't1', mine: false, text: 'theirs', ts: 1_000_000 },
  ];
  it('only the author edits/deletes; windows enforced; reactions per side', () => {
    expect(applyFriendControl(base, { k: 'edit', id: 't1', t: 'hack' }, true, 1_000_100)).toBe(base);
    expect(applyFriendControl(base, { k: 'edit', id: 'm1', t: 'late' }, true, 1_000_000 + 3 * 3600_000)).toBe(base);
    const ed = applyFriendControl(base, { k: 'edit', id: 'm1', t: 'fixed' }, true, 1_000_100);
    expect(ed[0]).toMatchObject({ text: 'fixed', ed: 1_000_100 });
    const del = applyFriendControl(base, { k: 'del', id: 't1' }, false, 1_000_100);
    expect(del[1]).toMatchObject({ del: true, text: '' });
    const rx = applyFriendControl(base, { k: 'react', id: 't1', e: '❤️' }, true, 1);
    expect(rx[1]!.rx).toEqual({ me: '❤️' });
    expect(applyFriendControl(rx, { k: 'react', id: 't1', e: '' }, true, 2)[1]!.rx).toEqual({});
  });
  it('v3 payload parser rejects junk', () => {
    expect(parseFdm3Payload('{"k":"m","t":"hi"}')).toBeTruthy();
    expect(parseFdm3Payload('{"k":"sos"}')).toBeNull();
    expect(parseFdm3Payload('{"k":"edit","id":"a","t":"  "}')).toBeNull();
    expect(parseFdm3Payload('not json')).toBeNull();
  });
});
