import { DirectAttachments, LAN_RANGE, DIRECT_ATTACHMENT_MAX, type Control, type Context, type TransferIo } from '../src/features/nearby/directAttachments';
import {RangeRoutes,packRange,unpackRange,type Carrier} from '../src/features/nearby/privateRange';
import {estimate,observeRate} from '../src/features/nearby/transferSpeed';
import {mediaStatus} from '../src/features/nearby/attachmentTimeline';
import {bytesToBase64} from '../src/engines/BeaconProtocol';
import {sha256} from '@noble/hashes/sha256';
const first='9eff3d36-4871-4e73-885f-3fdba3ef89d6';
const second='f7ad3c79-4021-4b30-b670-08bbd563f385';
const time=1700000000000;
it('binds independently to the challenged radio and address, backs off and expires',()=>{
 const routes=new RangeRoutes(()=>first);
 const proof={v:'local-media-1' as const,at:time,challenge:second,echo:first,from:'other',to:'me'};
 expect(routes.probe('scope',time,'lan_udp')).toEqual({challenge:first});
 expect(routes.open('scope','me','other',proof,time,'ble','a')).toBeUndefined();
 expect(routes.open('scope','me','other',proof,time,'lan_udp','a')?.verified).toBe(true);
 expect(routes.open('scope','me','other',proof,time,'lan_udp','b')).toBeUndefined();
 expect(routes.route('scope',time,'lan_udp')).toMatchObject({via:'lan_udp',address:'a',bulk:true});
 routes.failed('scope',time,'lan_udp');
 expect(routes.route('scope',time+10,'lan_udp')).toBeUndefined();
 expect(routes.route('scope',time+15001,'lan_udp')?.address).toBe('a');
 expect(routes.route('scope',time+120000,'lan_udp')).toBeUndefined();
});
it('estimates only after measured progress and discards stalls, clock errors and rewinds',()=>{
 const a=observeRate([],4000,time);
 expect(estimate(a,12000,time)).toContain('Measuring');
 const b=observeRate(observeRate(a,5000,time+1000),6000,time+2000);
 expect(estimate(b,12000,time+2000)).toBe('1000 B/s · About 6 s left');
 expect(estimate(b,12000,time+17000)).toContain('Waiting');
 expect(observeRate(b,5900,time+3000)).toHaveLength(1);
 expect(observeRate(b,7000,time)).toHaveLength(1);
 expect(estimate(b,6000,time+2000)).toBe('');
});
function pair(via:Carrier='lan_udp'){
 let now=time;
 const inbox:{to:number;packet:Control}[]=[];
 const store=[new Map<string,string>(),new Map<string,string>()];
 let packed=0;
 const sizes:number[]=[];
 const path=(i:number):Context=>({scope:'scope'+i,peer:'p'+(1-i),path:{token:'token'+i,binding:'binding'+i,local:true,bulk:true,via,address:'fixture',typedAttachments:1}});
 const make=(i:number)=>{
  const io:TransferIo={
   manualFiles:true,now:()=>now,allowed:()=>true,path:()=>path(i),
   get:async key=>store[i]!.get(key)??null,set:async(key,v)=>{store[i]!.set(key,v);},remove:async key=>{store[i]!.delete(key);},
   send:async(_,m)=>{
     const wire=packRange(m);
     if('codec'in wire)packed++;
     const packet=unpackRange(wire,via) as Control;
     if(packet.k==='data')sizes.push(packet.offset);
     inbox.push({to:1-i,packet});return true;
   },expect:async()=>false,stage:async()=>null,submit:async()=>false,cancel:async()=>{}
  };
  return new DirectAttachments(io);
 };
 const apps=[make(0),make(1)];
 const dispatch=async()=>{
  while(inbox.length){
   const {to,packet}=inbox.shift()!;
   await apps[to]!.receive(path(to),packet);
  }
 };
 const step=async()=>{now+=100;await apps[0]!.tick();await dispatch();};
 const state=async(i:number)=>(await apps[i]!.list(path(i)))[0]!;
 const command=async(i:number,act:'download'|'pause'|'resume'|'cancel')=>{
   expect(await apps[i]!.control(path(i),await state(i),act,()=>true)).toBe(true);
   await dispatch();
 };
 return {apps,path,step,state,command,sizes,inbox,flush:dispatch,advance:(ms:number)=>{now+=ms;},packed:()=>packed,reset:(i:number)=>{apps[i]=make(i);},later:()=>{now+=60000;},route:(v:Carrier)=>{via=v;}};
}
it('requires download for a new file, handles simultaneous holds, resumes from durable progress on another radio',async()=>{
 const sim=pair(),bytes=new Uint8Array(117000).fill(53);
 await sim.apps[0]!.queue(sim.path(0),first,'sample.bin',bytes);
 await sim.step();
 expect(await sim.state(0)).toMatchObject({remote:'wait',offset:0});
 expect(await sim.state(1)).toMatchObject({hold:'wait',offset:0});
 expect(sim.sizes).toHaveLength(0);
 await sim.command(1,'download');await sim.step();await sim.step();
 expect((await sim.state(1)).offset).toBe(LAN_RANGE);
 await sim.command(1,'pause');await sim.command(0,'pause');
 sim.reset(0);sim.reset(1);sim.later();await sim.step();
 expect((await sim.state(1)).offset).toBe(LAN_RANGE);
 expect(mediaStatus(await sim.state(1),true).label).toBe('Paused');
 await sim.command(1,'resume');await sim.step();
 expect(sim.sizes).toHaveLength(1);
 sim.route('ble');await sim.command(0,'resume');
 for(let i=0;i<22;i++)await sim.step();
 expect(sim.sizes.slice(0,3)).toEqual([0,LAN_RANGE,LAN_RANGE+4096]);
 expect((await sim.state(0)).complete).toBe(true);
 expect(sim.packed()).toBeGreaterThan(2);
 expect((await sim.apps[1]!.completed(sim.path(1),first,false))!.data).toEqual(bytes);
});
it.each([0,1])('cancel is durable on side %i, does not delete the bubble or accept a delayed offer',async i=>{
 const sim=pair();
 const manifest=await sim.apps[0]!.queue(sim.path(0),first,'sample.bin',new Uint8Array(64000));
 await sim.step();await sim.command(i,'cancel');
 sim.reset(0);sim.reset(1);sim.later();await sim.step();
 await sim.apps[1]!.receive(sim.path(1),{k:'offer',...manifest});
 expect(sim.sizes).toHaveLength(0);
 expect(mediaStatus(await sim.state(0),true).label).toBe('Transfer cancelled');
 expect(mediaStatus(await sim.state(1),true).label).toBe('Transfer cancelled');
 expect(await sim.apps[1]!.completed(sim.path(1),first,false)).toBeNull();
});
it('round trips a 5 MiB file through compressed and raw ranges with no transport handoff counted as delivery',async()=>{
 const sim=pair(),data=new Uint8Array(DIRECT_ATTACHMENT_MAX);
 let x=12345;
 for(let i=0;i<data.length;i++){x^=x<<13;x^=x>>>17;x^=x<<5;if(i<data.length/2)data[i]=x&255;}
 await sim.apps[0]!.queue(sim.path(0),first,'large.bin',data);
 await sim.step();await sim.command(1,'download');await sim.step();
 for(let i=0;i<Math.ceil(data.length/LAN_RANGE);i++)await sim.step();
 expect(sim.sizes.length).toBe(107);
 expect(sim.packed()).toBeGreaterThan(40);expect(sim.packed()).toBeLessThan(60);
 expect((await sim.state(0)).complete).toBe(true);
 expect(sha256((await sim.apps[1]!.completed(sim.path(1),first,false))!.data)).toEqual(sha256(data));
},30000);
it('rejects oversized and unrecognized compression and ignores corrupted range packets',()=>{
 const data={k:'data' as const,bytes:bytesToBase64(new Uint8Array(4096)),id:first,hash:'1'.repeat(64),offset:0};
 const wire=packRange(data);
 expect(unpackRange({...wire,rawSize:4097},'ble')).toBeUndefined();
 expect(unpackRange({...wire,codec:'unknown'},'lan_udp')).toBeUndefined();
 expect(()=>unpackRange({...wire,bytes:'/w=='},'ble')).toThrow();
});


it('keeps consent across reoffers, stale instructions and receiver restart',async()=>{
 const sim=pair(),a=sim.apps[0]!,b=sim.apps[1]!;
 const manifest=await a.queue(sim.path(0),first,'sample.bin',new Uint8Array(81000));
 await sim.step();sim.reset(1);
 await sim.apps[1]!.receive(sim.path(1),{...manifest,k:'offer',resumed:999});
 expect((await sim.state(1)).hold).toBe('wait');
 expect(await sim.apps[1]!.control(sim.path(1),await sim.state(1),'download',()=>false)).toBe(false);
 await sim.command(1,'download');await sim.step();await sim.step();
 await sim.command(1,'pause');
 await a.receive(sim.path(0),{k:'flow',sender:false,seq:1,state:'resume',id:first,hash:manifest.hash});
 expect((await sim.state(0)).remote).toBe('pause');
 await sim.command(1,'resume');await sim.command(0,'pause');
 expect(await a.control(sim.path(0),await sim.state(0),'resume',()=>true)).toBe(true);
 sim.inbox.splice(0); // drop the sender's sole resume notification
 await sim.step();await sim.step();
 expect((await sim.state(1)).complete).toBe(true);
});

it('repairs a lost Download on a new carrier before the 30 s sender re-offer, with the same sequence',async()=>{
 const sim=pair(),a=sim.apps[0]!,b=sim.apps[1]!;
 const raw=new Uint8Array(65536).fill(17);
 await a.queue(sim.path(0),first,'lost-accept.bin',raw);
 await sim.step();
 expect((await sim.state(0)).remote).toBe('wait');
 expect(await b.control(sim.path(1),await sim.state(1),'download',()=>true)).toBe(true);
 const dropped=sim.inbox.shift()!;
 expect(dropped.packet).toMatchObject({k:'flow',state:'resume',sender:false,seq:2});
 await b.tick();
 expect(sim.inbox).toHaveLength(0);
 sim.route('ble');sim.advance(1600);
 await b.tick();
 expect(sim.inbox).toEqual([dropped]);
 await sim.flush();
 expect((await sim.state(0)).remote).toBeUndefined();
 for(let i=0;i<20;i++)await sim.step();
 expect((await b.completed(sim.path(1),first,false))?.data).toEqual(raw);
 sim.advance(8000);await b.tick();
 expect(sim.inbox).toHaveLength(0);
});
it('stops retrying after a changed operation origin or a pause, without ever accepting a file implicitly',async()=>{
 for(const reason of ['paused','changed']) {
  const sim=pair(),b=sim.apps[1]!;
  await sim.apps[0]!.queue(sim.path(0),first,'privacy.bin',new Uint8Array(4096));
  await sim.step();sim.advance(2000);await b.tick();
  expect(sim.inbox).toHaveLength(0);
  let current=true;
  expect(await b.control(sim.path(1),await sim.state(1),'download',()=>current)).toBe(true);
  sim.inbox.shift();
  if(reason==='paused')await sim.command(1,'pause');else current=false;
  sim.advance(2400);await b.tick();
  expect(sim.inbox).toHaveLength(0);
  expect(sim.sizes).toHaveLength(0);
 }
});
it('limits consent retries even if all reciprocal messages are lost',async()=>{
 const sim=pair(),b=sim.apps[1]!;
 await sim.apps[0]!.queue(sim.path(0),first,'bounded.bin',new Uint8Array(6400));
 await sim.step();
 await b.control(sim.path(1),await sim.state(1),'download',()=>true);
 const firstSent=sim.inbox.shift()!;
 for(let i=0;i<12;i++){sim.advance(16000);await b.tick();}
 expect(sim.inbox).toEqual([firstSent,firstSent,firstSent,firstSent]);
 expect(sim.sizes).toHaveLength(0);
});

it('keeps the tiny preview out of the offer and transfers it only with confirmed first bytes',async()=>{
 const sim=pair(), data=new Uint8Array(105000).fill(97), thumb='A'.repeat(384);
 const {apps,path}=sim;
 await apps[0]!.queue(path(0),first,'photo.jpg',data,undefined,thumb);
 await apps[0]!.tick();
 expect(JSON.stringify(sim.inbox)).not.toContain(thumb);
 await sim.flush();
 expect((await sim.state(1)).thumb).toBeUndefined();
 await sim.command(1,'download');
  await sim.step();
  expect(sim.sizes).toHaveLength(0);
  expect((await sim.state(1)).thumb).toBeUndefined();
 await sim.step();
 expect(await sim.state(1)).toMatchObject({offset:LAN_RANGE,thumb,complete:false});
 expect(await apps[1]!.completed(path(1),first,false)).toBeNull();
 sim.reset(1);
 expect((await sim.state(1)).thumb).toBe(thumb);
 await sim.step();await sim.step();
 expect((await sim.state(1)).thumb).toBeUndefined();
 expect(bytesToBase64((await apps[1]!.completed(path(1),first,false))!.data)).toEqual(bytesToBase64(data));
});
it('does not persist oversized thumbnail metadata and clears preview when cancelled',async()=>{
 for (const via of ['ble','lan_udp'] as const) {
  const sim=pair(via), thumb='B'.repeat(384);
  await sim.apps[0]!.queue(sim.path(0),first,'picture.jpg',new Uint8Array(165000).fill(9),undefined,thumb);
  await sim.step();await sim.command(1,'download');
  await sim.step();
  expect(sim.sizes).toHaveLength(0);
  expect((await sim.state(1)).thumb).toBeUndefined();
  await sim.apps[0]!.tick();
  expect(sim.inbox[0]!.packet).toMatchObject({k:'data',thumb});
  if(via==='ble')Object.assign(sim.inbox[0]!.packet,{thumb:thumb+'more'});
  await sim.flush();
  expect((await sim.state(1)).thumb).toBe(via==='ble'?undefined:thumb);
  await sim.command(1,'cancel');
  expect((await sim.state(1)).thumb).toBeUndefined();
  expect((await sim.state(0)).thumb).toBeUndefined();
 }
});
it('handles complete file JPEGs separately from small automatic photos and rejects unsafe image bounds',()=>{
 const media=require('../src/features/nearby/directAttachmentMedia');
 const jpeg=Uint8Array.from([255,216,255,192,0,8,8,11,184,15,160,1,255,218,0,2,255,217]);
 expect(media.validMeshJpeg(jpeg)).toBe(false);
 expect(media.validFileJpeg(jpeg)).toBe(true);
 expect(media.validFileJpeg(jpeg.slice(0,-1))).toBe(false);
 jpeg[7]=35;
 expect(media.validFileJpeg(jpeg)).toBe(false);
 expect(media.validThumb('A'.repeat(384))).toBe(true);
 expect(media.validThumb('/'.repeat(383)+'!')).toBe(false);
 expect(media.validThumb({})).toBe(false);
});
it('matches the byte codec at radio, triple and native file boundaries',()=>{
 const {base64ToBytes}=require('../src/engines/BeaconProtocol');
 for(const n of [0,1,2,3,4,63,64,65,1024,4095,4096,4097,49151,49152,49153,131072,157020]){
  const bytes=Uint8Array.from({length:n},(_,i)=>(i*47+i%89)&255);
  const reference=Buffer.from(bytes).toString('base64');
  expect(bytesToBase64(bytes)).toBe(reference);
  expect(Buffer.from(base64ToBytes(reference)).equals(Buffer.from(bytes))).toBe(true);
 }
});
