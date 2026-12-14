import { accountKeyPattern, parseProfileSnapshot, type ProfileSnapshot } from './privateProfile';

export type PrivateProfilePacket =
  | {kind:'update'; snapshot:ProfileSnapshot}
  | {kind:'receipt'; version:number};

export function sealableProfileBody(fromKey:string,toKey:string,binding:string,packet:PrivateProfilePacket): string {
  return JSON.stringify({fromKey,toKey,binding,...packet});
}

export function openProfileBody(raw:string, fromKey:string,toKey:string,binding:string): PrivateProfilePacket | null {
  if (raw.length>1300 || !accountKeyPattern.test(fromKey) || !accountKeyPattern.test(toKey)) return null;
  try {
    const v=JSON.parse(raw);
    if (!v || v.fromKey!==fromKey || v.toKey!==toKey || v.binding!==binding) return null;
    if (v.kind==='update') {
      const snapshot=parseProfileSnapshot(v.snapshot);
      return snapshot ? {kind:'update',snapshot} : null;
    }
    if (v.kind==='receipt' && Number.isSafeInteger(v.version) && v.version>0) return {kind:'receipt',version:v.version};
  } catch { /* malformed authenticated body */ }
  return null;
}
