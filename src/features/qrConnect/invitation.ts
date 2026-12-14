import { ed25519 } from '@noble/curves/ed25519';
import { bytesToUtf8, fromBase64, hexToBytes, toBase64, utf8ToBytes } from '@/crypto/bytes';
import { verifyProfileQr, type ProfileQrClaims } from '@/engines/ProfileIdentity';

export const GROUP_PREFIX = 'smartpath-invite://group/';
const PERSONAL = 'umrah://u/';
const GROUP_LIFETIME = 15 * 60_000;
const MAX_TEXT = 8192;
type Group = { id: string; name: string; expires: number };
export type Invitation = { raw: string; contact: string; claims: ProfileQrClaims; group?: Group };
export type Inspection = { kind: 'valid'; value: Invitation } | { kind: 'invalid' | 'expired' | 'legacy' };
function signedFields(groupId:string, name:string, issued:number, expires:number, contact:string) {
  return JSON.stringify(['smartpath/group-request/1',groupId,name,issued,expires,contact]);
}
function safeLabel(s:unknown, max:number): s is string {
  return typeof s==='string' && s.length>0 && s.length<=max && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);
}
function encode(text:string) {return toBase64(utf8ToBytes(text)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function decode(s:string) {if(!/^[A-Za-z0-9_-]+$/.test(s)) throw Error('format');return bytesToUtf8(fromBase64(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')));}
export function buildGroupRequest(groupId:string,name:string,contact:string,sign:(s:string)=>string|null,now=Date.now()):string|null {
  if (!safeLabel(groupId,80)||!safeLabel(name,80)||!contact.startsWith(PERSONAL)||contact.length>2500) return null;
  const expires=now+GROUP_LIFETIME, statement=signedFields(groupId,name,now,expires,contact);
  const signature=sign(statement);
  return signature ? GROUP_PREFIX+encode(JSON.stringify([1,groupId,name,now,expires,contact,signature])) : null;
}
export function inspectInvitation(input:unknown,now=Date.now()):Inspection {
  if(typeof input!=='string'||input.length>MAX_TEXT)return {kind:'invalid'};
  const raw=input.trim();
  if (/^(?:UMRAH1:|(?:roammesh|umrahoffline)(?:-qa)?:\/\/join[?])/i.test(raw))return {kind:'legacy'};
  // Support a signed link on its own line in the existing share text. Never resolve URLs.
  const candidates=raw.split(/\s+/u).filter(t=>t.startsWith(PERSONAL)||t.startsWith(GROUP_PREFIX));
  if(candidates.length!==1)return {kind:'invalid'};
  const token=candidates[0]!;
  try {
    if(token.startsWith(PERSONAL)){
      const parsed=verifyProfileQr(token);
      if(!parsed.valid||!parsed.claims||!safeLabel(parsed.claims.name,120))return {kind:'invalid'};
      return {kind:'valid',value:{raw:token,contact:token,claims:parsed.claims}};
    }
    const fields:unknown=JSON.parse(decode(token.slice(GROUP_PREFIX.length)));
    if(!Array.isArray(fields)||fields.length!==7)return {kind:'invalid'};
    const [v,id,name,issued,expires,contact,sig]=fields;
    if(v!==1||!safeLabel(id,80)||!safeLabel(name,80)||!Number.isSafeInteger(issued)||!Number.isSafeInteger(expires)||
       expires<=issued||expires-issued>GROUP_LIFETIME||issued>now+60000||
       typeof contact!=='string'||!contact.startsWith(PERSONAL)||contact.length>2500||typeof sig!=='string'||!/^[0-9a-f]{128}$/.test(sig))return {kind:'invalid'};
    const parsed=verifyProfileQr(contact);
    if(!parsed.valid||!parsed.claims||!safeLabel(parsed.claims.name,120)||
       !ed25519.verify(hexToBytes(sig),utf8ToBytes(signedFields(id,name,issued,expires,contact)),hexToBytes(parsed.claims.ed25519Pk)))return {kind:'invalid'};
    if(now>=expires)return {kind:'expired'};
    return {kind:'valid',value:{raw:token,contact,claims:parsed.claims,group:{id,name,expires}}};
  }catch{return {kind:'invalid'};}
}
