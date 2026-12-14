import { x25519 } from '@noble/curves/ed25519';
jest.mock('expo-crypto',()=>({getRandomBytes:(n:number)=>new Uint8Array(require('crypto').randomBytes(n))}));
jest.mock('expo-secure-store',()=>({}));
function loadMedia(enabled:boolean) {
  const previous=process.env;
  try {
    process.env={...previous,EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS:'0',EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS:'0',
      EXPO_PUBLIC_SMARTPATH_ROUTE_QA:enabled?'1':'0',EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS:'1'};
    let result:typeof import('../src/features/nearby/friendRendezvous')|undefined;
    jest.isolateModules(()=>{result=require('../src/features/nearby/friendRendezvous');});
    return result!;
  } finally {process.env=previous;}
}
const secret=new Uint8Array(32).fill(9);
const pub=Buffer.from(x25519.getPublicKey(secret)).toString('base64');
it('the QA media envelope round-trips a full sealed 4 KiB range with private requests still disabled',()=>{
  const m=loadMedia(true);
  expect(m.enabled).toBe(false);
  expect(m.forReply({test:1},pub)).toBeNull();
  const data={from:'friend',s:{v:2,c:'A'.repeat(8200),n:'A'.repeat(16),m:'B'.repeat(24)}};
  const box=m.forMedia(data,pub)!;
  expect(m.isMediaBox(box)).toBe(true);
  expect(m.isBox(box)).toBe(false);
  expect(m.openMedia(box,secret)).toEqual(data);
  expect(m.openMedia(box,new Uint8Array(32).fill(7))).toBeNull();
  expect(m.openMedia({...box,frBox:'reply'},secret)).toBeNull();
  expect(m.forMedia({x:'x'.repeat(13000)},pub)).toBeNull();
  expect(loadMedia(false).forMedia(data,pub)).toBeNull();
});

it('keeps the large range envelope separate and within the native Wi-Fi budget',()=>{
  const m=loadMedia(true);
  const secret=new Uint8Array(32).fill(21);
  const pub=Buffer.from(x25519.getPublicKey(secret)).toString('base64');
  const fixture={from:'a'.repeat(64),s:{v:2,n:'1'.repeat(16),m:'2'.repeat(24),c:'3'.repeat(89000)}};
  const box=m.forRange(fixture,pub)!;
  expect(m.isRangeBox(box)).toBe(true);
  expect(Buffer.from(JSON.stringify(box)).toString('base64').length).toBeLessThanOrEqual(162000);
  expect(m.openRange(box,secret)).toEqual(fixture);
  expect(m.isMediaBox(box)).toBe(false);
  expect(m.isBox(box)).toBe(false);
  expect(m.openRange({...box,frBox:'reply'},secret)).toBeNull();
  expect(m.openRange(box,new Uint8Array(32).fill(7))).toBeNull();
  expect(m.forRange({b:'x'.repeat(92000)},pub)).toBeNull();
  expect(loadMedia(false).forRange(fixture,pub)).toBeNull();
});
