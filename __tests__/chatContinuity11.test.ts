import {DirectAttachments,type Context,type TransferIo,type Control} from '../src/features/nearby/directAttachments';
import {readFileSync} from 'fs';
import {join} from 'path';
const read=(p:string)=>readFileSync(join(__dirname,'..',p),'utf8');

test('group toolbar keeps both the identity and actions horizontal with the keyboard visible',()=>{
 const screen=read('app/(modals)/thread.tsx');
 expect(screen).toContain("headerIdentity: { flexDirection: 'row'");
 expect(screen).toContain("headerActions: { flexDirection: 'row'");
 expect(screen).toContain('styles.headerIdentity, rowDirStyle');
 expect(screen).toContain('styles.headerActions, rowDirStyle');
 expect(screen).toContain('width < 340');
});

test('a sender can use a verified alternate radio when the receiver prefers another route',async()=>{
 const alt:Context={scope:'s',peer:'p',path:{local:true,token:'a',binding:'ba',bulk:true,address:'radio',via:'ble',typedAttachments:1}};
 const best:Context={scope:'s',peer:'p',path:{local:true,token:'b',binding:'bb',bulk:true,address:'lan',via:'lan_udp',typedAttachments:1}};
 const replies:Context[]=[];
 const storage=new Map<string,string>();
 const io:TransferIo={now:()=>1700000000000,get:async k=>storage.get(k)??null,set:async(k,v)=>{storage.set(k,v);},remove:async k=>{storage.delete(k);},
   allowed:()=>true,path:(_peer:string,requested?:Context)=>requested?.path.token==='a'?alt:best,
   send:async ctx=>{replies.push(ctx);return true;},submit:async()=>false,stage:async()=>null,expect:async()=>false,cancel:async()=>{}};
 const receiver=new DirectAttachments(io);
 const offer:Control={k:'offer',id:'9eff3d36-4871-4e73-885f-3fdba3ef89d6',hash:'1'.repeat(64),size:350,name:'sample.bin',created:1700000000000};
 for(const altered of [{binding:'expired'},{address:'other'},{via:'lan_udp'},{token:'revoked'}]){
   await receiver.receive({...alt,path:{...alt.path,...altered}},offer);
   expect(replies).toHaveLength(0);
 }
 await receiver.receive(alt,offer);
 expect(replies).toEqual([alt]);
 expect((await receiver.list(alt))).toHaveLength(1);
});

import {discardVoice} from '../src/components/chat/voiceMovement';
test('the group and private microphones use the same mirrored 90 point slide to discard',()=>{
 expect(discardVoice(false,-91)).toBe(true);
 expect(discardVoice(true,91)).toBe(true);
 expect(discardVoice(false,-90)).toBe(false);
 expect(discardVoice(true,-91)).toBe(false);
 const hook=read('src/components/chat/usePrivateVoice.ts');
 expect(hook).toContain('onPanResponderTerminate:()=>actions.current.finish(true)');
 expect(hook).toContain('clearInterval(timer)');
});
test('replies must match the fresh carrier and app scope even if a better route appeared',()=>{
 const src=read('src/features/nearby/nearbyFriends.ts');
 expect(src).toContain('liveLocalRoute(owner,via)');
 expect(src).toContain('if(!localAllowed(owner))return null;');
 expect(src).toContain('ctx.path.address!==address');
 expect(src).toContain('if(nearby?.path.files)return nearby;');
});
