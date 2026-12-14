// QA18: actions shown inside the chat photo viewer. Every action is bound to one exact message (id, sender, media URI)
// and carries its own eligibility check. The viewer evaluates `allowed()` when it renders (hidden when false) and again
// at the moment the action is pressed (state can change while the viewer is open). Nothing here widens what the
// long-press menus already permit: the copy rules are the existing groupShareAllowed / ForwardPrivate rules plus
// extra refusals (blocked, untrusted, cancelled, removed, transmission blocked).
import {groupShareAllowed,localMedia} from './chatActions';

export type ViewerIcon='arrow-redo'|'trash-outline'|'trash-bin'|'download-outline'|'image-outline'|'share-social-outline'|'information-circle-outline';
export interface ViewerAction{key:string;label:string;icon:ViewerIcon;danger?:boolean;allowed:()=>boolean;run:()=>void}

/** Runs an action only if it is still allowed right now. Returns whether it ran. */
export function runViewerAction(action:ViewerAction,refused:()=>void){
  let ok=false;
  try{ok=action.allowed();}catch{ok=false;}
  if(!ok){refused();return false;}
  action.run();
  return true;
}

// ---- Private (friend) chat photos: native attachments -------------------------------------------------------------
export interface PrivatePhoto{id:string;hash:string;peer:string;mine:boolean;complete:boolean;removed?:true;hold?:string;remote?:string;offset:number;created:number;media?:{kind:string}}
export interface PrivateContext{peer:string;trusted:boolean;transmissionBlocked:boolean}

/** Save / Share / Forward: a completed, verified, unremoved, uncancelled file from a trusted, unblocked friend. */
export function privatePhotoCopyAllowed(item:PrivatePhoto|undefined,ctx:PrivateContext){
  return !!item&&item.peer===ctx.peer&&item.complete&&!item.removed&&item.hold!=='cancel'&&item.remote!=='cancel'&&
    ctx.trusted&&!ctx.transmissionBlocked;
}
/** Same rule the attachment "•••" menu uses for "Delete for everyone". */
export function privateRecallAllowed(item:Pick<PrivatePhoto,'mine'|'complete'|'offset'|'created'>,canRecall:boolean,now:number){
  return canRecall&&item.mine&&(item.complete||item.offset>0)&&now>=item.created&&now-item.created<86_400_000;
}

export function privatePhotoViewerActions<T extends PrivatePhoto>(o:{
  /** The live item, or undefined if the bubble no longer shows the same file (id, hash, sender, scope). */
  current:()=>T|undefined;
  copyAllowed:(item:T)=>boolean;
  recallAllowed:(item:T)=>boolean;
  labels:{forward:string;deleteMe:string;deleteAll:string};
  forward:(item:T)=>void;deleteForMe:(item:T)=>void;deleteForAll:(item:T)=>void;
}):ViewerAction[]{
  const live=(test:(i:T)=>boolean)=>()=>{const i=o.current();return !!i&&test(i);};
  const act=(fn:(i:T)=>void)=>()=>{const i=o.current();if(i)fn(i);};
  return [
    {key:'forward',label:o.labels.forward,icon:'arrow-redo',allowed:live(o.copyAllowed),run:act(i=>{if(o.copyAllowed(i))o.forward(i);})},
    {key:'deleteMe',label:o.labels.deleteMe,icon:'trash-outline',danger:true,allowed:live(i=>!i.removed),run:act(o.deleteForMe)},
    {key:'deleteAll',label:o.labels.deleteAll,icon:'trash-bin',danger:true,allowed:live(i=>!i.removed&&o.recallAllowed(i)),run:act(i=>{if(o.recallAllowed(i))o.deleteForAll(i);})},
  ];
}

// ---- Group chat photos: mesh messages ------------------------------------------------------------------------------
export interface GroupPhoto{id:string;senderId:number;type:string;imageUri?:string;verifiedSignature?:boolean;toId?:number;e2e?:boolean;viewOnce?:unknown;
  deletedForAll?:boolean;deletedAtMs?:number;expiresAtMs?:number;live?:unknown;bulk?:unknown;poll?:unknown;sticker?:string}
export interface GroupBinding{id:string;senderId:number;uri:string}
export interface GroupContext{documentDirectory:string|null;belongs:(m:GroupPhoto)=>boolean;blocked:(senderId:number)=>boolean}

/** The message is still exactly the one the viewer was opened for. */
export function boundGroupPhoto<T extends GroupPhoto>(m:T|undefined,bind:GroupBinding):T|undefined{
  return m&&m.id===bind.id&&m.senderId===bind.senderId&&m.type==='photo'&&m.imageUri===bind.uri&&!m.deletedForAll&&m.deletedAtMs===undefined?m:undefined;
}
/** Save / Forward: the existing groupShareAllowed rule, a local JPEG, verified, unblocked sender, still in this thread. */
export function groupPhotoCopyAllowed(m:GroupPhoto|undefined,ctx:GroupContext){
  return !!m&&m.type==='photo'&&!!m.imageUri&&groupShareAllowed(m)&&m.verifiedSignature===true&&!m.viewOnce&&
    localMedia(m.imageUri,ctx.documentDirectory,'jpg')&&!ctx.blocked(m.senderId)&&ctx.belongs(m);
}

export function groupPhotoViewerActions<T extends GroupPhoto>(o:{
  bind:GroupBinding;
  live:(id:string)=>T|undefined;
  copyAllowed:(m:T)=>boolean;
  deleteAllAllowed:(m:T)=>boolean;
  labels:{forward:string;deleteMe:string;deleteAll:string};
  forward:(id:string)=>void;deleteForMe:(m:T)=>void;deleteForAll:(m:T)=>void;
}):ViewerAction[]{
  const cur=()=>boundGroupPhoto(o.live(o.bind.id),o.bind);
  const live=(test:(m:T)=>boolean)=>()=>{const m=cur();return !!m&&test(m);};
  return [
    {key:'forward',label:o.labels.forward,icon:'arrow-redo',allowed:live(o.copyAllowed),run:()=>{const m=cur();if(m&&o.copyAllowed(m))o.forward(m.id);}},
    {key:'deleteMe',label:o.labels.deleteMe,icon:'trash-outline',danger:true,allowed:live(()=>true),run:()=>{const m=cur();if(m)o.deleteForMe(m);}},
    {key:'deleteAll',label:o.labels.deleteAll,icon:'trash-bin',danger:true,allowed:live(o.deleteAllAllowed),run:()=>{const m=cur();if(m&&o.deleteAllAllowed(m))o.deleteForAll(m);}},
  ];
}
