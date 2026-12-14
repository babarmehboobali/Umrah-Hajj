/**
 * B3.2: the volunteer ledger's metered/unmetered class comes from Android. The existing p2p bridge module reads
 * ConnectivityManager (active network NET_CAPABILITY_NOT_METERED, and isActiveNetworkMetered as fallback). It never
 * turns a radio on and needs only ACCESS_NETWORK_STATE, which the module already declares. Unknown counts as metered.
 */
import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const KT = 'modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt';

describe('native getNetworkMetered', () => {
  it('Kotlin reads NOT_METERED and isActiveNetworkMetered, read-only', () => {
    const kt = read(KT);
    const body = kt.slice(kt.indexOf('AsyncFunction("getNetworkMetered")'), kt.indexOf('AsyncFunction("getNetworkMetered")') + 1500);
    expect(body).toMatch(/ConnectivityManager/);
    expect(body).toMatch(/NET_CAPABILITY_NOT_METERED/);
    expect(body).toMatch(/isActiveNetworkMetered/);
    expect(body).not.toMatch(/setWifiEnabled|enable\(\)|ACTION_REQUEST_ENABLE/);
    expect(read('modules/umrah-p2p-bridge/android/src/main/AndroidManifest.xml')).toMatch(/ACCESS_NETWORK_STATE/);
  });

  it('JS wrapper returns null (unknown, metered) when the native function is missing or throws', async () => {
    jest.resetModules();
    jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null, EventEmitter: class {} }));
    const { UmrahP2PBridge } = require('../modules/umrah-p2p-bridge');
    expect(await UmrahP2PBridge.getNetworkMetered()).toBeNull();
    jest.resetModules();
    jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({ getNetworkMetered: async () => { throw new Error('x'); } }), EventEmitter: class {} }));
    expect(await require('../modules/umrah-p2p-bridge').UmrahP2PBridge.getNetworkMetered()).toBeNull();
    jest.resetModules();
    jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({ getNetworkMetered: async () => ({ known: true, metered: false, transport: 'wifi' }) }), EventEmitter: class {} }));
    expect(await require('../modules/umrah-p2p-bridge').UmrahP2PBridge.getNetworkMetered()).toEqual({ known: true, metered: false, transport: 'wifi' });
  });
});
