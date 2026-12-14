import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { contactLabel, makeContactProof, matchedContact, verifyContactProof } from '@/features/profile/contactSelection';
import { confirmedContactKey, localNicknameKey, useContactPreferences } from '@/features/profile/contactPreferences';
import { useFriendsStore } from '@/store/useFriendsStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import type { ProfileQrClaims } from '@/engines/ProfileIdentity';

jest.mock('@/store/secureKv', () => {
  const values = new Map<string,string>();
  return {
    secureGetEncryptedItem:async (key: string) => values.get(key) ?? null,
    secureSetEncryptedItem:async (key: string, value: string) => { values.set(key,value); },
  };
});

const NOW = 1_800_000_000_000;
const VIEWER = 'a'.repeat(64);
const group = 'identical-names';
const rosterSeed = (member: number) => new Uint8Array(32).fill(member);
const accountSeed = (member: number) => new Uint8Array(32).fill(member + 100);
const pub = (seed: Uint8Array) => bytesToHex(ed25519.getPublicKey(seed));
const fixture = Array.from({length:100},(_,i) => {
  const member = i + 1;
  const row = {group, member, rosterKey:pub(rosterSeed(member))};
  const friend = {userId:'contact-' + member, displayName:'محمد', ed25519PublicKeyHex:pub(accountSeed(member))};
  return {row, friend};
});
const proofFor = ({row, friend}: typeof fixture[number]) => makeContactProof(row,friend.ed25519PublicKeyHex,NOW,
  data => bytesToHex(ed25519.sign(utf8ToBytes(data),accountSeed(row.member))),rosterSeed(row.member))!;

beforeEach(() => {
  useFriendsStore.setState({friends:[],requests:[],accountKeys:{},blocked:[]});
  useFriendChatStore.setState({chats:{},outbox:{}});
  useContactPreferences.setState({bindings:{},nicknames:{},loaded:true});
});

it('distinguishes 100 same-name roster members without photos and selects each exact saved private thread', () => {
  const friends = fixture.map(entry => entry.friend);
  expect(new Set(friends.map(f => f.displayName)).size).toBe(1);
  const labels = fixture.map(({row}) => contactLabel('#' + row.member,row.rosterKey));
  expect(new Set(labels).size).toBe(100);
  for (const entry of fixture) {
    const {row, friend} = entry;
    const proof = verifyContactProof(proofFor(entry),row,NOW);
    expect(proof).toEqual({...row,accountKey:friend.ed25519PublicKeyHex});
    expect(matchedContact(row,proof!,friends)).toEqual({friend,threadId:'f:' + friend.userId});
    expect(matchedContact(row,undefined,friends)).toBeNull();
  }
});

it('rejects a different roster row, group, expired proof, replaced key and an ambiguous short alias', () => {
  const original=fixture[29]!, stranger=fixture[30]!;
  const proof=proofFor(original);
  const approved=verifyContactProof(proof,original.row,NOW)!;
  expect(verifyContactProof(proof,stranger.row,NOW)).toBeNull();
  expect(verifyContactProof(proof,{...original.row,group:'other'},NOW)).toBeNull();
  expect(verifyContactProof(proof,original.row,NOW+31*60_000)).toBeNull();
  expect(verifyContactProof(proof.slice(0,-128)+'1'.repeat(128),original.row,NOW)).toBeNull();
  const colliding={...stranger.friend,userId:original.friend.userId};
  expect(matchedContact(original.row,approved,[colliding])).toBeNull();
  expect(matchedContact(original.row,approved,[original.friend,colliding])).toBeNull();
  expect(matchedContact({...original.row,rosterKey:stranger.row.rosterKey},approved,[original.friend])).toBeNull();
});

it('persists viewer-scoped nicknames and group consent without changing account names or safety state', async () => {
  const entry=fixture[39]!;
  const link=verifyContactProof(proofFor(entry),entry.row,NOW)!;
  const prefs=useContactPreferences.getState();
  expect(await prefs.confirm(VIEWER,link)).toBe(true);
  expect(await prefs.confirm(VIEWER,{...link,accountKey:fixture[40]!.friend.ed25519PublicKeyHex})).toBe(false);
  expect(await prefs.nickname(VIEWER,link.accountKey,'  محمد — المنظم  ')).toBe(true);
  const loaded = useContactPreferences.getState();
  expect(loaded.nicknames[localNicknameKey(VIEWER,link.accountKey)]).toBe('محمد — المنظم');
  expect(loaded.nicknames[localNicknameKey('b'.repeat(64),link.accountKey)]).toBeUndefined();
  expect(loaded.bindings[confirmedContactKey(VIEWER,entry.row)]).toEqual(link);
  expect(matchedContact(entry.row,loaded.bindings[confirmedContactKey(VIEWER,entry.row)],[entry.friend])?.friend.displayName).toBe('محمد');
  useContactPreferences.setState({bindings:{},nicknames:{},loaded:false});
  expect(await useContactPreferences.getState().load()).toBe(true);
  expect(useContactPreferences.getState().nicknames[localNicknameKey(VIEWER,link.accountKey)]).toBe('محمد — المنظم');
});

it('rejects a colliding request and preserves a known friend and history after removal and approved transport-key refresh', () => {
  const [first,second]=fixture;
  const claims={userId:'HUR-A123',name:'محمد',memberId:5,role:'pilgrim',ed25519Pk:first!.friend.ed25519PublicKeyHex} as ProfileQrClaims;
  const stranger={...claims,ed25519Pk:second!.friend.ed25519PublicKeyHex};
  const store=useFriendsStore.getState();
  expect(store.sendFriendRequest(claims,false,NOW).ok).toBe(true);
  expect(store.receiveIncomingRequest(stranger,NOW+1)).toBe(false);
  expect(useFriendsStore.getState().friends).toEqual([]);
  expect(store.receiveIncomingRequest(claims,NOW+2)).toBe(true);
  expect(store.markFriendVerified(claims.userId,claims.ed25519Pk,NOW+3)).toBe(true);
  expect(store.refreshFriendFromClaims({...claims,x25519Pk:'new-transport-key'}).changed).toBe(true);
  expect(useFriendsStore.getState().friends[0]?.verifiedEd25519Hex).toBe(claims.ed25519Pk);
  store.removeFriend(claims.userId);
  expect(store.sendFriendRequest(stranger,false,NOW+4).ok).toBe(false);
  expect(store.receiveIncomingRequest(stranger,NOW+4)).toBe(false);
  expect(store.receiveIncomingRequest(claims,NOW+4)).toBe(true);
  expect(store.acceptRequest(claims.userId,NOW+5)?.ed25519PublicKeyHex).toBe(claims.ed25519Pk);
});
