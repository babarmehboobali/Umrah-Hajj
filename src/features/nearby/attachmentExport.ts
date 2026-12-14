import type {AttachmentView} from './directAttachments';

type FileRef = Pick<AttachmentView,'peer'|'scope'|'mine'|'id'|'hash'|'size'|'name'|'created'>;
type Saved = FileRef & Pick<AttachmentView,'complete'|'removed'|'media'>;
export function exportableFile(file:FileRef,rows:readonly Saved[]):boolean {
  return rows.some(r=>r.complete && !r.removed && !r.media && r.peer===file.peer &&
    r.scope===file.scope && r.id===file.id && r.mine===file.mine && r.hash===file.hash &&
    r.size===file.size && r.name===file.name && r.created===file.created);
}

// The picker may outlive the bubble. Never retain the bytes across the picker.
// read() reopens the private store and verifies all ranges and the full digest.
export async function exportVerifiedFile(file:FileRef,io:{
  current:()=>boolean;
  rows:()=>Promise<readonly Saved[]>;
  read:()=>Promise<{data:Uint8Array;name:string;media?:unknown}|null>;
  create:(name:string,bytes:Uint8Array)=>Promise<string>;
  write:(uri:string,bytes:Uint8Array)=>Promise<void>;
}):Promise<void> {
  const allowed=async()=>io.current() && exportableFile(file,await io.rows()) && io.current();
  if(!await allowed())throw Error('File unavailable');
  const fresh=await io.read();
  if(!fresh || fresh.media || fresh.name!==file.name || fresh.data.length!==file.size ||
    !await allowed())throw Error('File unavailable');
  const safe=fresh.name.replace(/[\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'_').replace(/^\.+/,'').trim()||'Attachment';
  const uri=await io.create(safe,fresh.data);
  if(!uri || !await allowed())throw Error('File unavailable');
  await io.write(uri,fresh.data);
}
