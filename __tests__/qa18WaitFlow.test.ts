import { DirectAttachments, type Control, type Context, type TransferIo } from '../src/features/nearby/directAttachments';
// QA18: a receiver that holds a file for its Download consent answers every offer with a 'wait' flow.
// The sender must end that offer flight at once: no six-second timeout, no failure count, no cooled path,
// and the remote wait state must survive (it was overwritten by a stale copy before the identity fix).
const id='5b1f0a8e-1c2d-4e3f-9a4b-6c7d8e9f0a1b';
const owner={peer:'qa',scope:'session'};
const lan:Context={...owner,path:{bulk:true,local:true,via:'lan_udp',address:'test',token:'wifi',binding:'local'}};

async function setup(){
  let now=1730000000000;
  const storage=new Map<string,string>(),sent:{ctx:Context,m:Control}[]=[],failed:string[]=[];
  const io:TransferIo={
    now:()=>now,allowed:()=>true,path:()=>lan,
    set:async(k,v)=>{storage.set(k,v);},get:async k=>storage.get(k)??null,remove:async k=>{storage.delete(k);},
    send:async(ctx,m)=>{sent.push({ctx,m});return true;},
    stage:async()=>null,expect:async()=>false,submit:async()=>false,cancel:async()=>{},
    failedPath:c=>{failed.push(c.path.binding);},
  };
  const app=new DirectAttachments(io);
  const manifest=await app.queue(owner,id,'qa.pdf',new Uint8Array(64*1024));
  const tick=async(ms=0)=>{now+=ms;await app.tick();};
  const wait=(seq:number)=>app.receive(lan,{k:'flow',sender:false,seq,state:'wait',id,hash:manifest.hash});
  const view=async()=>(await app.list(owner)).find(x=>x.id===id)!;
  return {tick,wait,view,sent,failed};
}

test('a wait flow ends the live offer flight without a failure or a cooled Wi-Fi route',async()=>{
  const f=await setup();
  await f.tick();
  expect(f.sent.at(-1)?.m.k).toBe('offer');
  await f.wait(1);
  const v=await f.view();
  expect(v.remote).toBe('wait');
  expect(v.failures).toBe(0);
  const n=f.sent.length;
  await f.tick(6500);                       // past the old flight timeout
  expect(f.sent.length).toBe(n);            // no re-offer before the 30 s recovery
  expect(f.failed).toEqual([]);
  expect((await f.view()).remote).toBe('wait');
});
test('the periodic re-offer answered by the same wait flow also ends cleanly',async()=>{
  const f=await setup();
  await f.tick();await f.wait(1);
  await f.tick(30_001);
  expect(f.sent.at(-1)?.m.k).toBe('offer');
  await f.wait(1);                          // receiver repeats its unchanged consent state
  await f.tick(6500);
  expect(f.failed).toEqual([]);
  const v=await f.view();
  expect(v.remote).toBe('wait');
  expect(v.failures).toBe(0);
});
