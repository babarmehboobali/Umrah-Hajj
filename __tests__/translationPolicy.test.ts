import { enableTranslation, translateIncoming, validPair } from '../src/features/nearby/translationPolicy';
const pair={from:'ur',to:'en'};
it('never installs a language pack just by opening a chat', async () => {
  const client=jest.fn().mockResolvedValue(false);
  expect(await enableTranslation(client,pair,false)).toBe('missing');
  expect(client.mock.calls).toEqual([['installed','ur','en','']]);
});
it('an explicit install carries language codes only and does not activate on failure',async()=>{
  const client=jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(false);
  expect(await enableTranslation(client,pair,true)).toBe('failed');
  expect(client.mock.calls).toEqual([['installed','ur','en',''],['download','ur','en','']]);
});
it('reuses installed packs and rejects unsupported or equal languages',async()=>{
  const client=jest.fn().mockResolvedValue(true);
  expect(await enableTranslation(client,pair,true)).toBe('ready');
  expect(client).toHaveBeenCalledTimes(1);
  expect(validPair({from:'xx',to:'ar'})).toBe(false);
  expect(validPair({from:'ar',to:'ar'})).toBe(false);
});
it('limits inline translations to visible incoming private text',()=>{
  const row={mine:false,text:'A new phrase'};
  expect(translateIncoming(row,true)).toBe(true);
  expect(translateIncoming(row,false)).toBe(false);
  for(const fields of [{mine:true},{sys:'notice'},{del:true},{text:''},{text:'x'.repeat(4097)}])
    expect(translateIncoming({...row,...fields},true)).toBe(false);
});

it('does not equate Nearby with Bluetooth or infer mobile data from Internet',()=>{
  const {lastHopName}=require('../src/features/nearby/receivedRoute');
  expect(['ble','nearby','lan_udp','internet',undefined,'unknown'].map(lastHopName))
    .toEqual(['Bluetooth LE','Nearby','LAN','Internet',undefined,undefined]);
});
