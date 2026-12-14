import {createStore} from 'zustand/vanilla';
import {persist, createJSONStorage} from 'zustand/middleware';
import {checkSecureBoot} from '@/features/secureBoot/secureBoot';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const root=join(__dirname,'..');
const bridge='modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt';
const read=(file:string)=>readFileSync(join(root,file),'utf8');

test('simultaneous activity and headless checks never supersede a real Zustand hydration',async()=>{
  let reads=0;
  const store=createStore(persist(()=>({id:'initial'}),{
    name:'synthetic',skipHydration:true,
    storage:createJSONStorage(()=>({
      getItem:async()=>{reads++; await new Promise(r=>setTimeout(r,4));return JSON.stringify({state:{id:'existing'},version:0});},
      setItem:()=>{throw Error('unexpected write');},removeItem:()=>{throw Error('unexpected delete');},
    })),
  }));
  const probe=jest.fn(async()=>null);
  const outcomes=await Promise.all([checkSecureBoot([store],probe),checkSecureBoot([store],probe)]);
  expect(outcomes).toEqual(['safe','safe']);
  expect(probe).toHaveBeenCalledTimes(2);
  expect(reads).toBe(2);
  expect(store.getState().id).toBe('existing');
});

test('failed and timed out checks cannot authorize a concurrent or later caller',async()=>{
  const good={persist:{rehydrate:jest.fn(async()=>{}),hasHydrated:()=>true}};
  const locked=async()=>{throw Error('locked');};
  const never={persist:{rehydrate:()=>new Promise<void>(()=>{}),hasHydrated:()=>false}};
  const ok=async()=>null;
  expect(await Promise.all([checkSecureBoot([never],ok,35),checkSecureBoot([good],locked,100)])).toEqual(['blocked','blocked']);
  expect(good.persist.rehydrate).not.toHaveBeenCalled();
  expect(await checkSecureBoot([good],ok,200)).toBe('safe');
});

test('radio state can read Android Bluetooth before mesh start populates the cache',()=>{
  const body=read(bridge).split('private fun bluetoothOn(): Boolean')[1]!.split('private fun locationOn')[0]!;
  expect(body).toContain('getSystemService(Context.BLUETOOTH_SERVICE)');
  expect(body).toContain('adapter?.isEnabled');
});

test('linked network counters are radio links in every locale and never imply distinct phones',()=>{
  const app=read('app/(modals)/linked-networks.tsx');
  expect(app).toContain('radioLinkLabel(language,');
  expect(app).not.toContain(".replace('{n}', String((bc.status?.subscribers");
  const { APP_LANGUAGE_IDS }=require('@/i18n/resolveLanguage');
  for (const language of APP_LANGUAGE_IDS) {
    const status=read('src/i18n/locales/'+language+'.ts').split('"linkedNetBitchatStatus": "')[1]!.split('"')[0]!;
    expect(status).toMatch(/^.+\{n\} · .+\{rx\} · .+\{tx\}$/);
  }
});
