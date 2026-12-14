import { LocalMediaSessions, type LocalPacket } from '../src/features/nearby/localMediaSessions';
import { mergeTransfers,mediaStatus } from '../src/features/nearby/attachmentTimeline';
import { localRemoval } from '../src/features/nearby/nearbyFriendsPolicy';
import type { AttachmentView } from '../src/features/nearby/directAttachments';

const first='9eff3d36-4871-4e73-885f-3fdba3ef89d6';
const second='f7ad3c79-4021-4b30-b670-08bbd563f385';
const make=(from:string,to:string,part:object):LocalPacket=>({v:'local-media-1',at:200,from,to,challenge:first,...part});

it('a probe alone grants nothing and the responder needs its own fresh echo',()=>{
  const a=new LocalMediaSessions(()=>first),b=new LocalMediaSessions(()=>second);
  const request=a.probe('alice',200)!;
  const response=b.open('bob','B','A',make('A','B',request),201,'ble')!.reply!;
  expect(b.route('bob',201)).toBeUndefined();
  expect(a.open('alice','A','B',make('B','A',{...response,echo:second}),201,'ble')).toBeUndefined();
  expect(a.open('alice','A','B',make('B','A',response),202,'lan_udp')?.verified).toBe(true);
  const data=make('A','B',{challenge:first,echo:second,message:{k:'offer'}});
  expect(b.open('wrong','B','A',data,205,'ble')).toBeUndefined();
  expect(b.open('bob','B','A',data,205,'internet')).toBeUndefined();
  expect(b.open('bob','B','A',data,205,'wifi_direct')?.verified).toBe(true);
  expect(b.route('bob',205)).toMatchObject({via:'wifi_direct',local:true});
  expect(a.route('alice',205)?.via).toBe('lan_udp');
  expect(b.open('bob','B','A',data,31000,'ble')).toBeUndefined();
  expect(b.route('bob',120202)).toBeUndefined();
  expect(b.open('bob','B','A',{...data,at:120202},120202,'ble')).toBeUndefined();
});
it('rate limits discovery and refuses a different sender or a group-addressed reply',()=>{
  const a=new LocalMediaSessions(()=>first);
  a.probe('alice',200);
  expect(a.probe('alice',201)).toBeUndefined();
  const b=make('B','A',{challenge:second,echo:first});
  for(const fake of [{...b,from:'C'},{...b,to:'group'},{...b,challenge:first},{...b,echo:'wrong'}]) {
    expect(a.open('alice','A','B',fake,201,'ble')).toBeUndefined();
    expect(a.route('alice',201)).toBeUndefined();
  }
});
it('local deletion scrubs a single row and quotations, preserves other messages and ignores stale selections',()=>{
  const target={id:'one',mine:true,ts:40,text:'private'};
  const rows=[target,{id:'two',mine:false,ts:50,text:'reply',re:{id:'one',s:'private'}}];
  expect(localRemoval(rows,{...target,ts:41})).toBe(rows);
  const result=localRemoval(rows,target);
  expect(result.filter(m=>!m.deletedHere).map(m=>m.text)).toEqual(['reply']);
  expect(JSON.stringify(result)).not.toContain('private');
  expect(localRemoval(result,target)).toBe(result);
});
it('uses verified byte offsets, not local handoff, and only renders live rows in chronological order',()=>{
  const item={id:'id',mine:true,queuedAt:20,size:4096,offset:1024,complete:false} as AttachmentView;
  expect(mediaStatus(item,true).percent).toBe(25);
  expect(mediaStatus({...item,offset:4096},true).percent).toBe(99);
  expect(mediaStatus({...item,offset:0,handoff:'data'},true).percent).toBe(0);
  expect(mediaStatus({...item,complete:true},false).percent).toBe(100);
  const rows=mergeTransfers([{key:'hi',ts:30},{key:'lo',ts:10}],[item,{...item,removed:true}],x=>x.ts);
  expect(rows.map(r=>r.key)).toEqual(['hi','attachment:me:id','lo']);
});
