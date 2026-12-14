import { LocalMediaSessions, type LocalPacket } from '../src/features/nearby/localMediaSessions';
// QA18: the two phones' 120 s session clocks start at different moments. When the receiver's session expired
// first, the sender kept a binding that could never verify again and every range was dropped ("session")
// for up to two minutes. A fresh authenticated probe with a new nonce now replaces the stale binding.
const N=['9eff3d36-4871-4e73-885f-3fdba3ef89d6','f7ad3c79-4021-4b30-b670-08bbd563f385','3c2b1a09-8f7e-4d6c-9b5a-4f3e2d1c0b9a',
  '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d','6f5e4d3c-2b1a-4098-a7b6-c5d4e3f2a1b0','b1c2d3e4-f5a6-4b7c-9d8e-0f1a2b3c4d5e'];
const seq=(xs:string[])=>{let i=0;return()=>xs[i++]!;};
const pkt=(from:string,to:string,at:number,part:object):LocalPacket=>({v:'local-media-1',at,from,to,challenge:'',...part} as LocalPacket);
function bind(){
  const a=new LocalMediaSessions(seq([N[0]!,N[2]!,N[4]!])),b=new LocalMediaSessions(seq([N[1]!,N[3]!,N[5]!]));
  b.probe('s',0);                                            // B's session starts first (its own unanswered probe)
  const req=a.probe('s',60_000)!;                            // A's starts a minute later
  const rep=b.open('s','B','A',pkt('A','B',60_000,req),60_000,'lan_udp')!.reply!;
  expect(a.open('s','A','B',pkt('B','A',60_001,rep),60_001,'lan_udp')?.verified).toBe(true);
  // B binds on A's first authenticated message.
  const first=pkt('A','B',60_002,{challenge:N[0],echo:N[1],message:{k:'offer'}});
  expect(b.open('s','B','A',first,60_002,'lan_udp')?.verified).toBe(true);
  return {a,b};
}
test('a new nonce from a peer that lost its session rebinds both sides at once',()=>{
  const {a,b}=bind();
  expect(a.route('s',100_000)?.binding).toBe(N[1]);
  // B's session expires first; A still holds its binding to B's old nonce.
  expect(b.route('s',121_500)).toBeUndefined();
  const stale=pkt('A','B',121_500,{challenge:N[0],echo:N[1],message:{k:'data'}});
  expect(b.open('s','B','A',stale,121_500,'lan_udp')).toBeUndefined();
  const probe=b.probe('s',121_500)!;
  expect(probe.challenge).toBe(N[3]);
  const answer=a.open('s','A','B',pkt('B','A',121_500,probe),121_500,'lan_udp')!;
  expect(answer.reset).toBe(true);
  expect(answer.reply).toEqual({challenge:N[2],echo:N[3]});
  expect(a.route('s',121_500)).toBeUndefined();              // the stale binding is gone, nothing is granted yet
  expect(b.open('s','B','A',pkt('A','B',121_501,answer.reply!),121_501,'lan_udp')?.verified).toBe(true);
  const again=a.probe('s',121_502)!;                         // A re-probes immediately
  const back=b.open('s','B','A',pkt('A','B',121_502,again),121_502,'lan_udp')!.reply!;
  expect(back).toEqual({challenge:N[3],echo:N[2]});
  expect(a.open('s','A','B',pkt('B','A',121_503,back),121_503,'lan_udp')?.verified).toBe(true);
  expect(a.route('s',121_503)?.binding).toBe(N[3]);
  const fresh=pkt('A','B',121_504,{challenge:N[2],echo:N[3],message:{k:'data'}});
  expect(b.open('s','B','A',fresh,121_504,'lan_udp')?.verified).toBe(true);
});
test('a crossed probe with the bound nonce keeps the session',()=>{
  const {a}=bind();
  const crossed=a.open('s','A','B',pkt('B','A',70_000,{challenge:N[1]}),70_000,'lan_udp')!;
  expect(crossed.reset).toBeUndefined();
  expect(a.route('s',70_000)?.binding).toBe(N[1]);
});
test('a probe from anyone else, a stale probe or an own nonce never resets the binding',()=>{
  const {a}=bind();
  expect(a.open('s','A','B',pkt('C','A',70_000,{challenge:N[3]}),70_000,'lan_udp')).toBeUndefined();
  expect(a.open('s','A','B',pkt('B','A',20_000,{challenge:N[3]}),70_000,'lan_udp')).toBeUndefined();
  expect(a.open('s','A','B',pkt('B','A',70_000,{challenge:N[0]}),70_000,'lan_udp')).toBeUndefined();
  expect(a.route('s',70_000)?.binding).toBe(N[1]);
});
