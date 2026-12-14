export type TranslationPair = { from: string; to: string };
export const chatLanguages = [
  ['en','English'],['ur','اردو'],['ar','العربية'],['hi','हिन्दी'],['bn','বাংলা'],['id','Indonesia'],
  ['ms','Melayu'],['sw','Kiswahili'],['fr','Français'],['tr','Türkçe'],['fa','فارسی'],['es','Español'],
  ['de','Deutsch'],['pt','Português'],['zh','中文'],['ru','Русский'],['ta','தமிழ்'],['te','తెలుగు'],
  ['th','ไทย'],['vi','Tiếng Việt'],['it','Italiano'],['af','Afrikaans'],['tl','Filipino'],
] as const;
export function validPair(p: TranslationPair): boolean {
  return p.from !== p.to && [p.from, p.to].every(code => chatLanguages.some(([k]) => code === k));
}
export function translateIncoming(row: { mine: boolean; sys?: unknown; del?: boolean; text: string }, active: boolean) {
  return active && !row.mine && !row.sys && !row.del && !!row.text.trim() && row.text.length <= 4096;
}
export type Translator = (op: 'installed'|'download'|'translate', from: string, to: string, text: string) => Promise<unknown>;
export async function enableTranslation(call: Translator,p: TranslationPair,allowDownload: boolean) {
  if (!validPair(p)) return 'invalid';
  const installed = await call('installed',p.from,p.to,'');
  if (installed === true) return 'ready';
  if (installed !== false) return 'failed';
  if (!allowDownload) return 'missing';
  return await call('download',p.from,p.to,'') === true ? 'ready' : 'failed';
}

// Real, verified model counts. ML Kit owns the current download.
export async function installPacks(call:Translator,p:TranslationPair,active:()=>boolean,
  progress:(done:number,total:number,code:string)=>void) {
  if (!validPair(p))return 'failed';
  const packs=[p.from,p.to].filter(k=>k!=='en');
  let done=0;
  const missing:string[]=[];
  for(const code of packs){
    if(!active())return 'stopped';
    const ready=await call('installed','en',code,'');
    if(ready===true)done++;else if(ready===false)missing.push(code);else return 'failed';
  }
  for(const code of missing){
    if(!active())return 'stopped';
    progress(done,packs.length,code);
    if(await call('download','en',code,'')!==true)return 'failed';
    if(!active())return 'stopped';
    if(await call('installed','en',code,'')!==true)return 'failed';
    done++;
  }
  if(!active())return 'stopped';
  const verified=await call('installed',p.from,p.to,'');
  if(!active())return 'stopped';
  if(verified!==true)return 'failed';
  progress(done,packs.length,'');
  return 'ready';
}
