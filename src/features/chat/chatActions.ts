// Version 3 peers still accept 1,000 UTF-16 units per encrypted message.
// The part labels count against the wire limit, never against the draft.
export function splitDraft(text:string, limit:number, reply=false) {
  if (limit<96) throw Error('Message limit');
  const budget=limit-(reply?70:0);
  if(text.length<=budget) return [{body:text,original:text}];
  const parts:string[]=[];
  let offset=0;
  while(offset<text.length){
    const room=(offset===0?budget:limit)-16;
    let end=Math.min(offset+room,text.length);
    if(end<text.length){
      const line=Math.max(text.lastIndexOf('\n',end-1),text.lastIndexOf(' ',end-1));
      if(line>=offset+room*.72) end=line+1;
      if(/[\uD800-\uDBFF]/.test(text.charAt(end-1))) end--;
      if(text[end-1]==='\r'&&text[end]==='\n') end--;
    }
    parts.push(text.slice(offset,end));offset=end;
  }
  return parts.map((original,i)=>({body:'['+(i+1)+'/'+parts.length+'] '+original,original}));
}

export async function queueParts(parts:ReturnType<typeof splitDraft>, enqueue:(body:string,i:number)=>Promise<boolean>){
  let sent=0;
  for(const {body} of parts){
    try{if(!await enqueue(body,sent)) break;}catch{break;}
    sent++;
  }
  return {sent,rest:parts.slice(sent).map(p=>p.original).join('')};
}
export function privateTextAllowed(m:{del?:unknown;deletedHere?:unknown;sys?:unknown;location?:unknown;att?:unknown;text:string;legacyOrigin?:unknown;legacyMedia?:unknown}){
  return !m.del&&!m.deletedHere&&!m.sys&&!m.location&&!m.att&&!m.legacyOrigin&&!m.legacyMedia&&!!m.text.trim();
}
export function groupShareAllowed(m:{toId?:number;e2e?:boolean;viewOnce?:unknown;deletedForAll?:boolean;deletedAtMs?:number;expiresAtMs?:number;live?:unknown;bulk?:unknown;poll?:unknown;sticker?:string;type:string}){
  return m.toId===undefined&&!m.e2e&&!m.viewOnce&&!m.deletedForAll&&m.deletedAtMs===undefined&&m.expiresAtMs===undefined
    &&!m.live&&!m.bulk&&!m.poll&&!m.sticker&&['text','photo','voice'].includes(m.type);
}
export const JPEG_PREFIX='data:image/jpeg;base64,';
export function localMedia(uri:string,base:string|null,ext:'jpg'|'opus64'){
  if(!base||!uri.startsWith(base+'mesh-media/'))return false;
  const file=uri.slice((base+'mesh-media/').length);
  return /^[a-zA-Z0-9_-]{1,80}\.(jpg|opus64)$/.test(file)&&file.endsWith('.'+ext)&&!file.endsWith('-vo.jpg');
}
export function boundZoom(w:number,h:number,scale:number,x:number,y:number){
  if(![w,h,scale,x,y].every(Number.isFinite))return {scale:1,x:0,y:0};
  const z=Math.max(1,Math.min(6,scale));
  if(z===1)return {scale:1,x:0,y:0};
  const clamp=(v:number,n:number)=>Math.min(n*(z-1)/2,Math.max(-n*(z-1)/2,v));
  return {scale:z,x:clamp(x,w),y:clamp(y,h)};
}
