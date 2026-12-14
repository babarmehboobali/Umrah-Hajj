import {validThumb} from './directAttachmentMedia';
import {compressLz,decompressLz} from '@/features/hypermesh/lz';
import {base64ToBytes,bytesToBase64} from '@/engines/BeaconProtocol';
import {LAN_RANGE,type Control} from './directAttachments';
import {LocalMediaSessions,type LocalPacket} from './localMediaSessions';

export type Carrier='lan_udp'|'ble';
export function packRange(m:Control) {
  if(m.k!=='data')return m;
  const raw=base64ToBytes(m.bytes);
  if(raw.length<128||raw.length>LAN_RANGE)return m;
  const packed=compressLz(raw);
  if(packed.length+64>=raw.length)return m;
  return {...m,codec:'rm-lz1',rawSize:raw.length,bytes:bytesToBase64(packed)};
}
export function unpackRange(input:unknown,via:Carrier):unknown {
  const m=input as Record<string,unknown>|null;
  if(!m || !['offer','progress','flow','data'].includes(String(m.k)))return;
  if(m.codec===undefined)return m;
  const n=m.rawSize;
  if(m.k!=='data'||m.codec!=='rm-lz1'||typeof n!=='number'||!Number.isSafeInteger(n)||n<128||
    n>(via==='lan_udp'?LAN_RANGE:4096)||typeof m.bytes!=='string'||m.bytes.length>4*Math.ceil(n/3))return;
  const compressed=base64ToBytes(m.bytes);
  if(compressed.length+64>=n || bytesToBase64(compressed)!==m.bytes)return;
  const bytes=decompressLz(compressed,n,n);
  return {k:m.k,id:m.id,hash:m.hash,offset:m.offset,bytes:bytesToBase64(bytes),...(m.offset===0 && validThumb(m.thumb)?{thumb:m.thumb}:{})};
}

// Each radio needs its own challenge. Never promote a Bluetooth proof into a LAN destination.
export class RangeRoutes {
  private readonly keys=new Map<string,{address:string;token:string;until:number;cool:number}>();
  private readonly sessions:LocalMediaSessions;
  constructor(random:()=>string){this.sessions=new LocalMediaSessions(random);}
  private key(scope:string,via:Carrier){return via+'|'+scope;}
  probe(scope:string,now:number,via:Carrier) {return this.sessions.probe(this.key(scope,via),now);}
  open(scope:string,me:string,other:string,p:LocalPacket,now:number,via:Carrier,address:string){
    if(!address || address.length>64)return;
    const id=this.key(scope,via),previous=this.keys.get(id);
    if(previous && previous.until>now && previous.address!==address && this.sessions.route(id,now))return;
    const result=this.sessions.open(id,me,other,p,now,via);
    if(!result?.verified)return result;
    const current=this.sessions.route(id,now);
    if(!current)return;
    if(!this.keys.has(id) && this.keys.size>=16)this.keys.delete(this.keys.keys().next().value!);
    this.keys.set(id,{address,token:current.token,until:now+120000,cool:previous?.token===current.token?previous.cool:0});
    return result;
  }
  route(scope:string,now:number,via:Carrier){
    const id=this.key(scope,via),endpoint=this.keys.get(id),s=this.sessions.route(id,now);
    if(!endpoint || !s || endpoint.token!==s.token || endpoint.cool>now || now>=endpoint.until)return;
    return {...s,via,bulk:true as const,address:endpoint.address};
  }
  failed(scope:string,now:number,via:Carrier){
    const item=this.keys.get(this.key(scope,via));
    if(item)item.cool=now+15000;
  }
}
