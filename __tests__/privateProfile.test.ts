import {
  applyProfileReceipt, emptyPrivateProfile, emptyProfileFields, parseProfileSnapshot,
  pendingProfileSnapshot, receiveProfileSnapshot, updatePrivateProfile, validProfileField,
} from '@/features/profile/privateProfile';
import { openProfileBody, sealableProfileBody } from '@/features/profile/privateProfileWire';
import { cachedPrivateProfile, privateProfileWritePending, transactPrivateProfile } from '@/features/profile/privateProfileStore';

jest.mock('@/store/secureKv', () => {
  const storage=new Map<string,string>();
  return {
    secureGetEncryptedItem:jest.fn(async (key:string)=>storage.get(key) ?? null),
    secureSetEncryptedItem:jest.fn(async (key:string,value:string)=>{ storage.set(key,value); }),
  };
});
import { secureSetEncryptedItem } from '@/store/secureKv';

const owner='1'.repeat(64),a='a'.repeat(64),b='b'.repeat(64),stranger='c'.repeat(64),binding='d'.repeat(64);
const eligible=new Set([a,b]);

it('defaults to private and creates distinct audience projections for each field', () => {
  const start=emptyPrivateProfile();
  const d=emptyProfileFields();
  d.email={value:'Faith+Family@Example.test',audience:[a]};
  d.city={value:'لاہور',audience:[b]};
  d.country={value:'Pakistan',audience:[]};
  const updated=updatePrivateProfile(start,d,eligible);
  expect(pendingProfileSnapshot(updated,a)?.fields).toEqual({email:'Faith+Family@Example.test'});
  expect(pendingProfileSnapshot(updated,b)?.fields).toEqual({city:'لاہور'});
  expect(pendingProfileSnapshot(updated,stranger)).toBeNull();
  expect(updated.fields.country.value).toBe('Pakistan');
  d.mobile={value:'+923001234567',audience:[stranger]};
  expect(()=>updatePrivateProfile(updated,d,eligible)).toThrow('audience');
});

it('rebuilds a pending snapshot on hide or clear and never applies a superseded update or receipt', () => {
  const d=emptyProfileFields();
  d.mobile={value:'+923001234567',audience:[a,b]};
  const state=updatePrivateProfile(emptyPrivateProfile(),d,eligible);
  const old=pendingProfileSnapshot(state,b)!;
  d.mobile={value:'+923009876543',audience:[a]};
  const narrowed=updatePrivateProfile(state,d,eligible);
  const clear=pendingProfileSnapshot(narrowed,b)!;
  expect(clear).toEqual({version:2,fields:{}});
  expect(pendingProfileSnapshot(narrowed,a)).toEqual({version:2,fields:{mobile:'+923009876543'}});
  expect(applyProfileReceipt(narrowed,b,1)).toBe(narrowed);
  const fresh=receiveProfileSnapshot(emptyPrivateProfile(),owner,clear);
  expect(receiveProfileSnapshot(fresh,owner,old)).toBe(fresh);
  expect(fresh.received[owner]?.fields).toEqual({});
  expect(applyProfileReceipt(narrowed,b,2).delivery[b]).toBeUndefined();
  expect(parseProfileSnapshot({version:3,fields:{nickname:'must stay local'}})).toBeNull();
  expect(validProfileField('mobile','03001234567')).toBe(false);
});

it('binds the full sender, recipient and native session before accepting a projected snapshot or ACK', () => {
  const packet={kind:'update',snapshot:{version:3,fields:{city:'لاہور'}}} as const;
  const sealedBody=sealableProfileBody(owner,a,binding,packet);
  expect(openProfileBody(sealedBody,owner,a,binding)).toEqual(packet);
  expect(openProfileBody(sealedBody,owner,b,binding)).toBeNull();
  expect(openProfileBody(sealedBody,stranger,a,binding)).toBeNull();
  expect(openProfileBody(sealedBody,owner,a,'e'.repeat(64))).toBeNull();
  const receipt=sealableProfileBody(a,owner,binding,{kind:'receipt',version:3});
  expect(openProfileBody(receipt,a,owner,binding)).toEqual({kind:'receipt',version:3});
  expect(openProfileBody(receipt,b,owner,binding)).toBeNull();
});

it('publishes no new revision after an interrupted encrypted write and isolates offline details by identity', async () => {
  const d=emptyProfileFields();
  d.country={value:'Saudi Arabia',audience:[a]};
  const initial=await transactPrivateProfile(owner,state=>updatePrivateProfile(state,d,eligible));
  expect(initial.revision).toBe(1);
  const newDraft=emptyProfileFields();
  newDraft.country={value:'Saudi Arabia',audience:[]};
  jest.mocked(secureSetEncryptedItem).mockRejectedValueOnce(new Error('Storage unavailable'));
  const pending=transactPrivateProfile(owner,state=>updatePrivateProfile(state,newDraft,eligible));
  expect(privateProfileWritePending(owner)).toBe(true);
  await expect(pending).rejects.toThrow();
  expect(privateProfileWritePending(owner)).toBe(false);
  expect(cachedPrivateProfile(owner)).toBe(initial);
  expect((await transactPrivateProfile(stranger)).fields.country.value).toBe('');
  const saved=await transactPrivateProfile(owner,state=>updatePrivateProfile(state,newDraft,eligible));
  expect(pendingProfileSnapshot(saved,a)).toEqual({version:2,fields:{}});
});
