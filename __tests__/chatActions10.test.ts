import {boundZoom,localMedia,privateTextAllowed,groupShareAllowed,queueParts,splitDraft} from '../src/features/chat/chatActions';
import {installPacks,type Translator} from '../src/features/nearby/translationPolicy';
import {FRIEND_DM_MAX_TEXT as cap} from '../src/features/nearby/nearbyFriendsPolicy';
import {readFileSync} from 'fs';
import {join} from 'path';
const read=(p:string)=>readFileSync(join(__dirname,'..',p),'utf8');
test('small drafts stay unchanged, long pastes and replies preserve whole unicode characters and line breaks',()=>{
  expect(splitDraft('a'.repeat(cap),cap)).toEqual([{body:'a'.repeat(cap),original:'a'.repeat(cap)}]);
  const text='x'.repeat(cap-17)+'🕋'+'زیارت\n'.repeat(900)+'🙂'.repeat(700);
  for(const reply of [true,false]){
    const parts=splitDraft(text,cap,reply);
    expect(parts.map(p=>p.original).join('')).toBe(text);
    parts.forEach(({body},i)=>{expect(body.length).toBeLessThanOrEqual(cap-(i===0&&reply?70:0));expect(body.endsWith('\ud83d')).toBe(false);expect(body.startsWith('['+(i+1)+'/'+parts.length+'] ')).toBe(true);});
  }
});
test('a partial outbox leaves exactly the unsent text in the composer',async()=>{
  const parts=splitDraft('x'.repeat(5220),cap);
  const q=await queueParts(parts,async(_,i)=>i<2);
  expect(q.sent).toBe(2);expect(q.rest).toBe(parts.slice(2).map(p=>p.original).join(''));
  expect((await queueParts(parts,async()=>{throw Error()})).sent).toBe(0);
});
test('bound image scale and pan, restoring fit resets offsets',()=>{
  expect(boundZoom(300,400,10,900,1200)).toEqual({scale:6,x:750,y:1000});
  expect(boundZoom(300,400,1,10,-20)).toMatchObject({x:0,y:0});
});
test('local reader will not export other files or view-once media',()=>{
  const root='file:///sample/';
  expect(localMedia(root+'mesh-media/ok-x.jpg',root,'jpg')).toBe(true);
  for(const x of ['../x.jpg','x-vo.jpg','x.jpg?x','%2e%2e/x.jpg','x.txt','x.opus64','x.jpg/../ok.jpg'])
    expect(localMedia(root+'mesh-media/'+x,root,'jpg')).toBe(false);
  expect(localMedia('https://sample/mesh-media/x.jpg',root,'jpg')).toBe(false);
});
test('protected, revoked and temporary messages are not forwardable',()=>{
  for(const m of [{toId:0},{e2e:true},{viewOnce:{}},{expiresAtMs:1},{deletedForAll:true},{live:{}},{bulk:{}},{poll:{}}])
    expect(groupShareAllowed({...m,type:'photo'})).toBe(false);
  for(const m of [{sys:'added'},{del:true},{deletedHere:true},{legacyOrigin:{}},{att:{}},{location:{}}])
    expect(privateTextAllowed({...m,text:'x'})).toBe(false);
  expect(privateTextAllowed({text:'x'})).toBe(true);
});
test('forwarding uses completed bytes, recipient checks and typed sending, never a caption substitute',()=>{
  const dm=read('src/components/chat/ForwardPrivate.tsx'),g=read('app/(modals)/thread.tsx');
  for(const t of ['readNativeAttachment(peer','current()','stage(data.name,data.data,data.media)','operationOriginCurrent','isBlocked','isSessionBlocked','ed25519PublicKeyHex'])expect(dm).toContain(t);
  for(const t of ['groupShareAllowed','canSendConfidential','stillCurrent()','sendPhoto(b64,w,h','sendOpusVoiceNote(src.voiceDurationSec','sendFileShare(src.file','target.id==='])expect(g).toContain(t);
});
test('both photo destinations require an explicit action and a successful publish',()=>{
  const ui=read('src/components/chat/ChatPhotoViewer.tsx');
  expect(ui).toContain('onPress:()=>void copy(gallery)');expect(ui).toContain('Save to gallery');expect(ui).toContain('Download');
  const kt=read('modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt');
  expect(kt).toContain('resolver.update(uri, values, null, null) != 1');expect(kt).toContain('bounds.outMimeType != "image/jpeg"');
});
test('model pause stops the next pack and resume skips completed packs, no translation text sent',async()=>{
  const installed=new Set(['en']);const calls:string[]=[],pct:number[]=[];let running=true;
  const call:Translator=async(op,a,b,msg)=>{
    expect(msg).toBe('');
    if(op==='download'){calls.push(b);installed.add(b);running=false;return true;}
    return installed.has(a)&&installed.has(b);
  };
  const p={from:'ar',to:'ur'};
  const run=()=>installPacks(call,p,()=>running,(done,n)=>pct.push(100*done/n));
  expect(await run()).toBe('stopped');expect(calls).toEqual(['ar']);
  running=true;expect(await run()).toBe('stopped');running=true;expect(await run()).toBe('ready');
  expect(calls).toEqual(['ar','ur']);expect(pct).toEqual([0,50,100]);
});
test('failed installation or cancellation never signals completion',async()=>{
  const pair={from:'en',to:'ur'};
  expect(await installPacks(async op=>op==='download',pair,()=>true,()=>{})).toBe('failed');
  const probe=jest.fn();expect(await installPacks(probe,pair,()=>false,()=>{})).toBe('stopped');expect(probe).not.toHaveBeenCalled();
});
