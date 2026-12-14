import { randomBytes } from 'crypto';
import { x25519 } from '@noble/curves/ed25519';
import { toBase64 } from '@/crypto/bytes';
import type { PartyIdentity } from '@/crypto/friendRatchet';
import {
  MAX_PENDING_RECEIVES, MAX_PENDING_RECEIVES_PER_PEER, readJournalText, reserveJournalText, type ReceiveJournal,
} from '@/features/nearby/friendReceiveJournal';

type Sessions = typeof import('@/features/nearby/friendSessions');
const rnd = (n: number) => new Uint8Array(randomBytes(n));

function party(userId: string) {
  let sessions!: Sessions;
  jest.isolateModules(() => { sessions = require('@/features/nearby/friendSessions'); });
  sessions.__resetFriendSessionsForTests(rnd);
  const priv = rnd(32);
  const identity: PartyIdentity = {userId,ed25519Hex:randomBytes(32).toString('hex'),x25519B64:toBase64(x25519.getPublicKey(priv))};
  return {sessions,priv,identity};
}

it('drains capacity without consuming a refused ratchet step, then recovers out-of-order ciphertext once', async () => {
  const a = party('HUR-JOURNAL-A');
  const b = party('HUR-JOURNAL-B');
  const now = Date.now();
  a.sessions.notePeerCap(b.identity.userId,b.sessions.myCapAdvert(now)!,now);
  const frames = Array.from({length:MAX_PENDING_RECEIVES_PER_PEER+1},(_,id) => {
    const ciphertext = a.sessions.sealV3(a.identity,a.priv,b.identity,`queued text ${id}`,now);
    expect(ciphertext).not.toBeNull();
    return {ciphertext:ciphertext!,context:{id:`frame-${id}`,sentAt:now,keep:() => true}};
  });
  const open = (id: number) => {
    const {ciphertext,context} = frames[id]!;
    return b.sessions.openV3(b.identity,b.priv,a.identity,ciphertext,now,context);
  };
  // Fill the per-peer queue with a leading higher sequence number, then the skipped keys in reverse.
  const retainedKeys: string[] = [];
  const durable: Promise<boolean>[] = [];
  for (let n=MAX_PENDING_RECEIVES_PER_PEER-1;n>=0;n--) {
    const res = open(n);
    if (!res.ok || !res.delivery) throw new Error('Journal did not accept eligible input');
    expect(res.text).toBe(`queued text ${n}`);
    retainedKeys.push(res.delivery.key);
    durable.push(res.delivery.durable);
  }
  expect(await Promise.all(durable)).toEqual(Array(MAX_PENDING_RECEIVES_PER_PEER).fill(true));
  const blockedState = b.sessions.__exportFriendSessions();
  expect(open(MAX_PENDING_RECEIVES_PER_PEER)).toMatchObject({ok:false,deferred:true});
  expect(b.sessions.__exportFriendSessions()).toEqual(blockedState);

  // Restore the ratchet plus pending records together, without rolling back receive counters.
  b.sessions.__importFriendSessions(blockedState);
  const recovery = open(0);
  expect(recovery).toMatchObject({ok:true,recovered:true,text:'queued text 0'});
  expect(b.sessions.__exportFriendSessions().sessions).toEqual(blockedState.sessions);
  for (const key of retainedKeys) b.sessions.finishFriendReceive(key);
  expect(open(0)).toMatchObject({ok:false,replay:true,receiptScope:expect.any(String)});
  const resumed = open(MAX_PENDING_RECEIVES_PER_PEER);
  expect(resumed).toMatchObject({ok:true,text:`queued text ${MAX_PENDING_RECEIVES_PER_PEER}`});
  if (!resumed.ok || !resumed.delivery) throw new Error('Missing journal checkpoint');
  await expect(resumed.delivery.durable).resolves.toBe(true);
});

it('keeps every pending entry at the global cap and rejects tampered journal metadata', () => {
  const journal: ReceiveJournal = {};
  const now = Date.now();
  const priv = rnd(32);
  for (let n=0;n<MAX_PENDING_RECEIVES;n++) {
    expect(reserveJournalText(journal,priv,`frame-${n}`,`peer-${n}`,`digest-${n}`,
      {id:`message-${n}`,sentAt:now,keep:() => true},'synthetic journal text',now,rnd)).toBe(true);
  }
  const saved = JSON.stringify(journal);
  expect(saved).not.toContain('synthetic journal text');
  expect(reserveJournalText(journal,priv,'extra','another peer','another digest',
    {id:'extra',sentAt:now,keep:() => true},'next',now,rnd)).toBe(false);
  expect(JSON.stringify(journal)).toBe(saved);
  expect(readJournalText(priv,'frame-0',journal['frame-0']!)).toBe('synthetic journal text');
  expect(readJournalText(priv,'frame-0',{...journal['frame-0']!,id:'substituted'})).toBeNull();
  expect(readJournalText(rnd(32),'frame-0',journal['frame-0']!)).toBeNull();
});
