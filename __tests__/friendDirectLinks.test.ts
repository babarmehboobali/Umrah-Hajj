import { FriendDirectLinks } from '@/features/nearby/friendDirectLinks';
const nonce = () => '4ab81129-bbdf-453e-a8ab-ef61ab9d3434';
const a = {token:'A/1', binding:'b'.repeat(64)}, b = {...a, token:'B/1'};
test('authenticated exchange verifies the issuing peer only, with local connection rotation and key guards', () => {
  const alice = new FriendDirectLinks(), bob = new FriendDirectLinks();
  const probe = alice.begin('A','B','Bob-key',a,nonce,1000)!;
  expect(alice.verified('B','Bob-key',1000)).toBeNull();
  const reply = bob.receive('B','A','Alice-key',b,JSON.stringify(probe),1010)!;
  expect(reply.op).toBe('reply');
  expect(bob.receive('B','A','Alice-key',b,JSON.stringify(probe),1011)).toBeNull();
  for (const frame of [{...reply, from:'other'},{...reply,to:'other'},{...reply,ts:1001},{...reply,nonce:'bad'}]) {
    alice.receive('A','B','Bob-key',a,JSON.stringify(frame),1020);
    expect(alice.verified('B','Bob-key',1020)).toBeNull();
  }
  alice.receive('A','B','Bob-key',{...a,token:'A/2'},JSON.stringify(reply),1020);
  expect(alice.verified('B','Bob-key',1020)).toBeNull();
  alice.receive('A','B','Bob-key',a,JSON.stringify(reply),1020);
  expect(alice.verified('B','Bob-key',1020)).toEqual(a);
  expect(alice.verified('B','other-key',1020)).toBeNull();
  alice.receive('A','B','Bob-key',a,JSON.stringify(reply),1500);
  expect(alice.verified('B','Bob-key',121020)).toBeNull();
});

test('a forwarded probe over a different UKEY2 channel, stale frame, or forged binding cannot bind', () => {
  const alice = new FriendDirectLinks(), bob = new FriendDirectLinks();
  const probe = alice.begin('A','B','Bob-key',a,nonce,1000)!;
  expect(bob.receive('B','A','Alice-key',{...b,binding:'c'.repeat(64)}, JSON.stringify(probe),1000)).toBeNull();
  expect(bob.receive('B','A','Alice-key',b,JSON.stringify(probe),17000)).toBeNull();
  expect(alice.begin('A','B','Bob-key',{token:'A/2',binding:'1234'},nonce,1000)).toBeNull();
});

test('a candidate token cannot displace a verified route before a matching authenticated reply', () => {
  const alice = new FriendDirectLinks(), bob = new FriendDirectLinks();
  const probe = alice.begin('A','B','Bob-key',a,nonce,1000)!;
  const reply = bob.receive('B','A','Alice-key',b,JSON.stringify(probe),1020)!;
  alice.receive('A','B','Bob-key',a,JSON.stringify(reply),1030);
  const candidate = {token:'A/candidate',binding:'d'.repeat(64)};
  const remote = {token:'B/candidate',binding:candidate.binding};
  const refresh = alice.begin('A','B','Bob-key',candidate,nonce,1100,true)!;
  expect(alice.verified('B','Bob-key',1101)).toEqual(a);
  const proof = bob.receive('B','A','Alice-key',remote,JSON.stringify(refresh),1107)!;
  alice.receive('A','B','Bob-key',a,JSON.stringify(proof),1110);
  expect(alice.verified('B','Bob-key',1110)).toEqual(a);
  alice.receive('A','B','Bob-key',candidate,JSON.stringify({...proof,attachments:2}),1110);
  expect(alice.verified('B','Bob-key',1110)).toEqual({...candidate,attachments:2});
  expect(alice.begin('A','B','Bob-key',candidate,nonce,2000,true)).toBeNull();
  expect(alice.begin('A','B','Bob-key',candidate,nonce,35000,true)).not.toBeNull();
  expect(alice.verified('B','Bob-key',35001)).not.toBeNull();
  alice.invalidate(a.token);
  expect(alice.verified('B','Bob-key',35001)?.token).toBe(candidate.token);
  alice.invalidate(candidate.token);
  expect(alice.verified('B','Bob-key',35001)).toBeNull();
  expect(alice.begin('A','B','Bob-key',a,nonce,35002,true)).not.toBeNull();
});

test('a new connection can prove while an old candidate is pending, and stale replies cannot replace it', () => {
  const alice = new FriendDirectLinks(), bob = new FriendDirectLinks();
  const first = alice.begin('A','B','Bob-key',a,nonce,1000)!;
  const next = {token:'A/reconnect',binding:'c'.repeat(64)};
  const remote = {...next,token:'B/reconnect'};
  const pending = alice.begin('A','B','Bob-key',next,nonce,1001,'reconnect')!;
  expect(pending).not.toBeNull();
  const stale = bob.receive('B','A','Alice-key',b,JSON.stringify(first),1010)!;
  const good = bob.receive('B','A','Alice-key',remote,JSON.stringify(pending),1011)!;
  alice.receive('A','B','Bob-key',a,JSON.stringify(good),1012);
  expect(alice.verified('B','Bob-key',1012)).toBeNull();
  alice.receive('A','B','Bob-key',next,JSON.stringify(good),1013);
  alice.receive('A','B','Bob-key',a,JSON.stringify(stale),1014);
  expect(alice.verified('B','Bob-key',1014)).toEqual(next);
  alice.invalidate(a.token);
  expect(alice.verified('B','Bob-key',1015)).toEqual(next);
  expect(alice.begin('A','B','Bob-key',next,nonce,1015,true)).toBeNull();
  const reprobe = alice.begin('A','B','Bob-key',next,nonce,1015,'reconnect')!;
  expect(reprobe).not.toBeNull();
  alice.discard('B',next,reprobe.nonce);
  expect(alice.begin('A','B','Bob-key',next,nonce,1016,'reconnect')).not.toBeNull();
});

test('a racing offer waits for the matching local proof and is taken once', () => {
  const alice = new FriendDirectLinks(), bob = new FriendDirectLinks();
  const offer = { id:'first-offer' };
  expect(alice.deferOffer('B','Bob-key',a,offer,1000)).toBe('unavailable');
  const probe = alice.begin('A','B','Bob-key',a,nonce,1000)!;
  const reply = bob.receive('B','A','Alice-key',b,JSON.stringify(probe),1030)!;
  expect(alice.deferOffer('B','wrong-key',a,offer,1031)).toBe('unavailable');
  expect(alice.deferOffer('B','Bob-key',{...a,binding:'a'.repeat(64)},offer,1031)).toBe('unavailable');
  expect(alice.deferOffer('B','Bob-key',a,offer,1031)).toBe('stored');
  expect(alice.deferOffer('B','Bob-key',a,{id:'duplicate'},1032)).toBe('occupied');
  expect(alice.takeDeferredOffer('B','Bob-key',a,1033)).toBeUndefined();
  alice.receive('A','B','Bob-key',a,JSON.stringify({...reply,attachments:2}),1040);
  expect(alice.takeDeferredOffer('B','wrong-key',a,1041)).toBeUndefined();
  expect(alice.takeDeferredOffer('B','Bob-key',{...a, token:'other'},1041)).toBeUndefined();
  expect(alice.takeDeferredOffer('B','Bob-key',a,1041)).toBe(offer);
  expect(alice.takeDeferredOffer('B','Bob-key',a,1041)).toBeUndefined();
});

test.each(['disconnect','expiry'])('a deferred offer cannot survive %s and a fresh proof', (reason) => {
  const alice = new FriendDirectLinks(), bob = new FriendDirectLinks();
  const offer = { id:'old-offer' };
  alice.begin('A','B','Bob-key',a,nonce,1000);
  expect(alice.deferOffer('B','Bob-key',a,offer,1001)).toBe('stored');
  if (reason === 'disconnect') alice.invalidate(a.token);
  const freshTime = reason === 'disconnect' ? 2000 : 16001;
  const probe = alice.begin('A','B','Bob-key',a,nonce,freshTime)!;
  const reply = bob.receive('B','A','Alice-key',b,JSON.stringify(probe),freshTime+1)!;
  alice.receive('A','B','Bob-key',a,JSON.stringify({...reply,attachments:2}),freshTime+2);
  expect(alice.verified('B','Bob-key',freshTime+3)).toBeTruthy();
  expect(alice.takeDeferredOffer('B','Bob-key',a,freshTime+3)).toBeUndefined();
});


test.each(['original','repair'])('a deferred offer drains using the %s authenticated reply after one lost-reply repair', (response) => {
  const alice = new FriendDirectLinks(), bob = new FriendDirectLinks();
  const probe = alice.begin('A','B','Bob-key',a,nonce,1000)!;
  const initial = bob.receive('B','A','Alice-key',b,JSON.stringify(probe),1010)!;
  const repairNonce = () => '1ab81129-bbdf-453e-a8ab-ef61ab9d3434';
  const offer = { id:'interrupted-image' };
  expect(alice.deferOffer('B','Bob-key',a,offer,1030)).toBe('stored');
  expect(alice.retryPendingProof('A','B','wrong-key',a,repairNonce,2200)).toBeNull();
  expect(alice.retryPendingProof('A','B','Bob-key',{...a,binding:'0'.repeat(64)},repairNonce,2200)).toBeNull();
  const repair = alice.retryPendingProof('A','B','Bob-key',a,repairNonce,2200)!;
  expect(repair.nonce).toBe(repairNonce());
  expect(alice.retryPendingProof('A','B','Bob-key',a,nonce,2201)).toBeNull();
  const reply = bob.receive('B','A','Alice-key',b,JSON.stringify(repair),2210)!;
  expect(alice.takeDeferredOffer('B','Bob-key',a,2212)).toBeUndefined();
  alice.receive('A','B','Bob-key',a,JSON.stringify({...(response === 'original' ? initial : reply),attachments:2}),2220);
  expect(alice.takeDeferredOffer('B','Bob-key',a,2221)).toEqual(offer);
  expect(alice.takeDeferredOffer('B','Bob-key',a,2222)).toBeUndefined();
});

test('a repair cannot extend an expired deferred proof or migrate its offer to a new binding', () => {
  const links = new FriendDirectLinks();
  links.begin('A','B','Bob-key',a,nonce,1000);
  links.deferOffer('B','Bob-key',a,{id:'image'},1001);
  const freshNonce = () => '1ab81129-bbdf-453e-a8ab-ef61ab9d3434';
  expect(links.retryPendingProof('A','B','Bob-key',a,freshNonce,15990)).not.toBeNull();
  expect(links.pendingBinding('B','Bob-key',a.token,16000)).toBeUndefined();
  expect(links.retryPendingProof('A','B','Bob-key',a,freshNonce,16001)).toBeNull();
});


test('one bounded retry can complete a pending native proof before any offer arrives', () => {
  const alice = new FriendDirectLinks(), bob = new FriendDirectLinks();
  alice.begin('A','B','Bob-key',a,nonce,1000);
  const differentNonce = () => '1ab81129-bbdf-453e-a8ab-ef61ab9d3434';
  expect(alice.retryPendingProof('A','B','Bob-key',{...a,token:'new-session'},differentNonce,2200)).toBeNull();
  const retry = alice.retryPendingProof('A','B','Bob-key',a,differentNonce,2200)!;
  expect(alice.retryPendingProof('A','B','Bob-key',a,nonce,3400)).toBeNull();
  expect(alice.verified('B','Bob-key',3400)).toBeNull();
  const reply = bob.receive('B','A','Alice-key',b,JSON.stringify(retry),3401)!;
  alice.receive('A','B','Bob-key',a,JSON.stringify({...reply,attachments:2,typedAttachments:1}),3402);
  expect(alice.verified('B','Bob-key',3402)).toEqual({...a,attachments:2,typedAttachments:1});
});
