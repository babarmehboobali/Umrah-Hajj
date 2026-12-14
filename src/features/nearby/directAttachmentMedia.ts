/** Metadata for sound and image previews. Unmarked attachments remain ordinary files. */
export type DirectMedia = {kind:'image'} | {kind:'voice'; durationMs:number};
export const DIRECT_PREVIEW_MAX = 256 * 1024;

export function validDirectMedia(value: unknown, size: number): value is DirectMedia {
  if (!value || typeof value !== 'object' || size <= 0 || size > DIRECT_PREVIEW_MAX) return false;
  const v = value as Partial<DirectMedia> & {durationMs?:unknown};
  if (v.kind === 'image') return v.durationMs === undefined;
  return v.kind === 'voice' && typeof v.durationMs === 'number' &&
    Number.isInteger(v.durationMs) && v.durationMs > 0 && v.durationMs <= 120_000;
}

export function validDirectMediaBytes(media: DirectMedia, data: Uint8Array): boolean {
  return validDirectMedia(media,data.length) && (media.kind !== 'image' || validMeshJpeg(data));
}

/** Bounds decoded pixel memory before handing remote JPEG bytes to the image decoder. */
export function validMeshJpeg(b:Uint8Array):boolean {
  return boundedJpeg(b,1024,1024*1024);
}

// An ordinary, explicitly downloaded JPEG file is not a typed auto-download.
// Keep the small automatic photo policy separate and bound the decoder working set.
export function validFileJpeg(b:Uint8Array):boolean {
  return b.length<=5*1024*1024 && boundedJpeg(b,8192,16*1024*1024);
}
export function jpegFileName(name:string):boolean {
  return /\.(?:jpe?g|jfif)$/i.test(name);
}
export function validThumb(t:unknown):t is string {
  return typeof t==='string' && t.length===384 && /^[A-Za-z0-9+/]+$/.test(t);
}

function boundedJpeg(b:Uint8Array,edge:number,pixels:number):boolean {
  if(b.length<12||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)return false;
  let i=2,found=false;
  while(i+4<=b.length){
    if(b[i++]!==255)return false;while(b[i]===255)i++;
    const marker=b[i++]!;if(marker===218)return found;if(marker===217||i+2>b.length)return false;
    const len=(b[i]!<<8)|b[i+1]!;if(len<2||i+len>b.length)return false;
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){
      if(len<8||found)return false;const h=(b[i+3]!<<8)|b[i+4]!,w=(b[i+5]!<<8)|b[i+6]!;
      if(h<1||w<1||h>edge||w>edge||w*h>pixels)return false;found=true;
    }i+=len;
  }return false;
}
