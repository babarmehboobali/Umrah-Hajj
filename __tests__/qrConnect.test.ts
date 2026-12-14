import { ed25519 } from '@noble/curves/ed25519';
import { buildSignedProfileQr } from '@/engines/ProfileIdentity';
import { bytesToHex, utf8ToBytes, fromBase64, toBase64, bytesToUtf8 } from '@/crypto/bytes';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { buildGroupRequest, inspectInvitation, GROUP_PREFIX } from '@/features/qrConnect/invitation';
const seed=new Uint8Array(32).fill(123),now=1_800_000_000_000;
const contact=buildSignedProfileQr({...useAppStore.getState().profile,displayName:'ASTRA QR fixture',memberId:92813,place:undefined},seed,{nowMs:now});
const sign=(s:string)=>bytesToHex(ed25519.sign(utf8ToBytes(s),seed));
const group=buildGroupRequest('room-qa','Pilgrims',contact,sign,now)!;
function openFields(value:string):unknown[]{const s=value.slice(GROUP_PREFIX.length).replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(bytesToUtf8(fromBase64(s.padEnd(Math.ceil(s.length/4)*4,'='))));}
function encodeFields(fields:unknown[]){return GROUP_PREFIX+toBase64(utf8ToBytes(JSON.stringify(fields))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
test('both input forms use the existing signed contact and contain only the public group request fields',()=>{
 expect(inspectInvitation('ASTRA QR fixture\n'+contact,now).kind).toBe('valid');
 expect(inspectInvitation(group,now)).toMatchObject({kind:'valid',value:{contact,group:{id:'room-qa',name:'Pilgrims',expires:now+900000}}});
 expect(openFields(group)).toEqual([1,'room-qa','Pilgrims',now,now+900000,contact,expect.stringMatching(/^[0-9a-f]{128}$/)]);
});
test.each([0,1,2,3,4,5,6])('changing signed group field %s invalidates its request',index=>{
 const fields=openFields(group);fields[index]=typeof fields[index]==='string'?String(fields[index])+'X':Number(fields[index])+1;
 expect(inspectInvitation(encodeFields(fields),now).kind).toBe('invalid');
});
test('expired and unsupported inputs cannot initiate any invitation action',()=>{
 expect(inspectInvitation(group,now+900000).kind).toBe('expired');
 for(const s of ['https://example.invalid','content://example.invalid/image','invalid','x'.repeat(8193),contact+' '+contact])expect(inspectInvitation(s,now).kind).toBe('invalid');
 expect(inspectInvitation('UMRAH1:example',now).kind).toBe('legacy');
});
test('a remote contact import never stamps a live hearing or duplicates a stored contact',()=>{
 const st=useFriendsStore.getState();const res=st.addFriendFromQr(contact,'other',now);
 expect(res.ok).toBe(true);if(!res.ok)throw Error('expected synthetic friend');
 const uid=res.friend!.userId;
 expect(useFriendsStore.getState().friends.find(f=>f.userId===uid)?.lastSeenMs).toBeUndefined();
 useFriendsStore.getState().updateFriendLastSeen(uid,now+10);
 expect(useFriendsStore.getState().addFriendFromQr(contact,'other',now+100).ok).toBe(true);
 expect(useFriendsStore.getState().friends.filter(f=>f.userId===uid)).toHaveLength(1);
 expect(useFriendsStore.getState().friends.find(f=>f.userId===uid)?.lastSeenMs).toBe(now+10);
});

test('a repeated share of the same image keeps the newer Android or iOS grant until it is consumed',()=>{
 const {wakeQr,qrRevision,mayClearShare}=require('@/features/qrConnect/inbox');
 const image='content://media/external/images/media/13';
 wakeQr(null);
 const first=qrRevision();
 expect(mayClearShare(first,image,[image])).toBe(true);
 wakeQr(null);
 expect(mayClearShare(first,image,[image])).toBe(false);
 expect(mayClearShare(qrRevision(),image,['content://media/external/images/media/14'])).toBe(false);
 expect(mayClearShare(qrRevision(),image,[image])).toBe(true);
});

test('every supported language has complete QR controls and localized confirmation requirements',()=>{
 const {qrWords}=require('@/features/qrConnect/strings');
 const {ALL_SUPPORTED_LANGUAGES}=require('@/i18n/translations');
 const english=qrWords('en');
 for(const code of ALL_SUPPORTED_LANGUAGES){
   const words=qrWords(code);
   for(const key of Object.keys(english))expect(typeof words[key]==='string' && words[key].trim().length>0).toBe(true);
   if(code!=='en')expect(words.approval).not.toBe(english.approval);
 }
});
