import { DirectAttachments, LAN_RANGE, type Control, type Context, type TransferIo } from '../src/features/nearby/directAttachments';
const id='9eff3d36-4871-4e73-885f-3fdba3ef89d6';
const owner={peer:'qa',scope:'session'};
const lan:Context={...owner,path:{bulk:true,local:true,via:'lan_udp',address:'test',token:'wifi',binding:'local'}};
const nearby:Context={...owner,path:{files:true,token:'nearby',binding:'native'}};
const ble:Context={...owner,path:{bulk:true,local:true,via:'ble',address:'test',token:'ble',binding:'slow'}};

async function setup(initial:Context,alternate?:Context) {
  let now=1730000000000, permitted=true, route=initial, liveLan=true;
  const storage=new Map<string,string>(),sent:{ctx:Context,m:Control}[]=[],failed:string[]=[];
  const io:TransferIo & {lanPath:(o:typeof owner)=>Context|null}={
    now:()=>now,allowed:()=>permitted,path:(_,c)=>c?.path.via==='ble'?ble:c?.path.via==='lan_udp'?liveLan?lan:null:route,
    lanPath:()=>alternate??null,
    set:async(k,v)=>{storage.set(k,v);}, get:async k=>storage.get(k)??null,remove:async k=>{storage.delete(k);},
    send:async(ctx,m)=>{sent.push({ctx,m});return true;},
    stage:async()=>null,expect:async()=>false,submit:async()=>false,cancel:async()=>{},
    failedPath:c=>{failed.push(c.path.binding);}
  };
  const app=new DirectAttachments(io);
  const manifest=await app.queue(owner,id,'qa.jpg',new Uint8Array(512*1024));
  const ack=async(ctx:Context,offset:number)=>app.receive(ctx,{k:'progress',offset,id,hash:manifest.hash,complete:false});
  const tick=async(ms=0)=>{now+=ms;await app.tick();};
  await tick();await ack(initial,0);
  return {tick,ack,sent,failed,app,revoke:()=>{permitted=false;},lose:()=>{liveLan=false;route=ble;},promote:()=>{route=nearby;}};
}

test('a refused native FILE uses a new Wi-Fi offer before issuing any data on the verified alternate',async()=>{
  const f=await setup(nearby,lan);
  await f.tick();await f.tick();
  expect(f.sent.at(-1)).toMatchObject({ctx:lan,m:{k:'offer'}});
  await f.ack(nearby,0);await f.tick();
  expect(f.sent.filter(x=>x.m.k==='data')).toHaveLength(0);
  await f.ack(lan,0);await f.tick();
  expect(f.sent.at(-1)).toMatchObject({ctx:lan,m:{k:'data',offset:0}});
});
test('after one lost native FILE, BYTES remains usable but does not suppress FILE for 30 seconds',async()=>{
  const f=await setup(nearby);
  await f.tick();await f.tick();
  expect(f.sent.at(-1)).toMatchObject({ctx:nearby,m:{k:'data',offset:0}});
  await f.ack(nearby,4096);const n=f.sent.length;
  await f.tick(4100);
  expect(f.sent).toHaveLength(n); // FILE tried again, declined by the mock stage function
});
test('offers on Wi-Fi recover one missing range receipt without a six-second stall',async()=>{
  const f=await setup(lan);
  await f.tick();await f.tick(1600);
  expect(f.sent.map(x=>x.m.k)).toEqual(['offer','data','data']);
  expect(f.sent[2]).toEqual(f.sent[1]);
  await f.ack(lan,LAN_RANGE);await f.tick();
  expect(f.sent.at(-1)?.m).toMatchObject({k:'data',offset:LAN_RANGE});
});
test('a retried Wi-Fi range still reaches the original deadline and does not loop',async()=>{
  const f=await setup(lan);
  await f.tick();await f.tick(1600);await f.tick(1600);await f.tick(2800);
  expect(f.sent.map(x=>x.m.k)).toEqual(['offer','data','data']);
  // QA18: one lost Wi-Fi datagram keeps the still-verified LAN route for one more try (no cooling yet).
  expect(f.failed).toEqual([]);
  // A second consecutive timeout on that LAN route still cools it exactly once, and still does not loop.
  const before=f.sent.length;
  await f.tick(600);await f.tick(1600);await f.tick(1600);await f.tick(2800);await f.tick(600);
  expect(f.sent.length-before).toBeGreaterThan(0);
  expect(f.sent.slice(before).every(x=>x.ctx===lan)).toBe(true);
  expect(f.failed).toEqual(['local']);
});
test('an acknowledgement clears the single tolerated Wi-Fi miss',async()=>{
  const f=await setup(lan);
  await f.tick();await f.tick(1600);await f.tick(1600);await f.tick(2800);
  expect(f.failed).toEqual([]);
  await f.tick(600);await f.ack(lan,0);
  await f.tick();await f.tick(1600);await f.tick(1600);await f.tick(2800);
  expect(f.failed).toEqual([]);
});
test.each(['revoked','lost'] as const)('no fast retry on %s Wi-Fi approval',async reason=>{
  const f=await setup(lan);await f.tick();
  if(reason==='lost')f.lose();else f.revoke();
  await f.tick(1600);
  expect(f.sent).toHaveLength(2);
});
test('a verified faster route preempts a stalled BLE handoff with a fresh offset negotiation',async()=>{
  const f=await setup(ble);await f.tick();f.promote();await f.tick(1100);
  expect(f.sent.at(-1)).toMatchObject({ctx:nearby,m:{k:'offer'}});
  await f.ack(ble,4096);await f.tick();
  expect(f.sent.at(-1)).toMatchObject({ctx:nearby,m:{k:'offer'}});
});
test('a stale or differently scoped LAN candidate can never carry bytes',async()=>{
  const f=await setup(nearby,{...lan,scope:'other'});await f.tick();await f.tick();
  expect(f.sent.every(x=>x.ctx===nearby)).toBe(true);
});
