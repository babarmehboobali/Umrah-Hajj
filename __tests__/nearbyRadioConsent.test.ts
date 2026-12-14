/**
 * §99 step 3 round 2, P0 consent (device run, RoamMesh; Hajj shares the Nearby module lineage): every Nearby
 * startAdvertising / startDiscovery made Google Play services switch Bluetooth AND Wi-Fi ON silently, ignoring the
 * user's choice ('[BLUETOOTH_RADIO] Change Bluetooth State to enable', then Wi-Fi), after `install -r` through the boot
 * receiver and on a group switch. Hajj called startNearby() unconditionally from startMesh (which the boot / update
 * resume reaches through the headless task), the radio watchdog, the busy-retry and the foreground hook.
 *
 * play-services-nearby 19.x (read from the Gradle cache) has no medium restriction: AdvertisingOptions.Builder offers
 * only setStrategy / setLowPower / setConnectionType / setDisruptiveUpgrade, DiscoveryOptions.Builder only setStrategy /
 * setLowPower. So Nearby now runs ONLY while Bluetooth and Wi-Fi are already on, pauses when either goes off, and
 * resumes when the user turns both back on. The only path that turns a radio on is the user's tap on the system prompt.
 *
 * No JVM test harness exists for the module, so the native part is checked on the Kotlin source (same style as the
 * Stage 1 nearbyPermissionLoop test); the JS part (no prompt while headless, prompt only on a tap) runs for real.
 */
jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto');
  return {
    getRandomBytes: jest.fn((n: number) => new Uint8Array(nodeCrypto.randomBytes(n))),
    getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(nodeCrypto.randomBytes(n))),
    digestStringAsync: jest.fn(async (_alg: string, s: string) => nodeCrypto.createHash('sha256').update(s).digest('hex')),
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  };
});
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import * as fs from 'fs';
import * as path from 'path';
import { Alert } from 'react-native';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { promptForRadios } from '@/engines/MeshSession';
import { setMeshHeadless } from '@/engines/P2PMeshBridge';
import { step3Strings } from '@/i18n/step3Strings';

const DIR = path.join(__dirname, '../modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p');
const kt = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');
const mod = kt('UmrahP2PBridgeModule.kt');

function body(src: string, header: string): string {
  const i = src.indexOf(header);
  expect(i).toBeGreaterThan(-1);
  let depth = 0;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  return '';
}

describe('P0 consent: Nearby never makes Play services switch a radio on (native source)', () => {
  it('Nearby starts only while Bluetooth AND Wi-Fi are already on', () => {
    expect(body(mod, 'private fun nearbyRadiosReady(): Boolean')).toMatch(/bluetoothOn\(\) && wifiOn\(\)/);
    expect(body(mod, 'private fun wifiOn(): Boolean')).toMatch(/isWifiEnabled == true/);
    const start = body(mod, 'private fun startNearby(c: Context)');
    const gate = start.indexOf('if (!nearbyRadiosReady()) { pauseNearbyForRadios(); return }');
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(start.indexOf('startAdvertising('));
    expect(gate).toBeLessThan(start.indexOf('startDiscovery('));
  });

  it('every Nearby advertise / discover / connect call sits behind the radio gate', () => {
    const lines = mod.split('\n');
    const calls = lines
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => /client\.startAdvertising\(|client\.startDiscovery\(|\.requestConnection\(/.test(l));
    expect(calls.length).toBe(3);
    for (const { i } of calls) {
      // Walk back to the enclosing function and require the gate in it before the call.
      let k = i;
      while (k > 0 && !/^\s*private fun /.test(lines[k]!)) k--;
      const fnHead = lines.slice(k, i).join('\n');
      expect(fnHead).toMatch(/nearbyRadiosReady\(\)/);
    }
  });

  it('the watchdog, the foreground hook and the discovered-endpoint retries check the radios too', () => {
    const watchdog = body(mod, 'private val radioWatchdogRunnable = object : Runnable');
    const call = watchdog.split('\n').find((l) => l.includes('startNearby(c)'))!;
    expect(call).toMatch(/canNearby\(\) && nearbyRadiosReady\(\)/);
    expect(watchdog).toMatch(/discoveredEndpoints\.isNotEmpty\(\) && nearbyRadiosReady\(\)/);
    expect(body(mod, 'OnActivityEntersForeground')).toMatch(/nearbyRadiosReady\(\)/);
    const queued = body(mod, 'private fun requestNearby(endpointId: String)');
    const submit = body(mod, 'private fun drainNearbyRequests()');
    for (const path of [queued, submit]) expect(path).toMatch(/!nearbyWaitingForRadios && nearbyRadiosReady\(\) && canNearby\(\)/);
    expect(submit.indexOf('nearbyRadiosReady()')).toBeLessThan(submit.indexOf('client.requestConnection('));
  });

  it('turning Bluetooth or Wi-Fi off pauses Nearby; turning both on (by the user) resumes it', () => {
    const recv = body(mod, 'private fun registerBtReceiver(c: Context)');
    expect(recv).toMatch(/addAction\(WifiManager\.WIFI_STATE_CHANGED_ACTION\)/);
    expect(recv).toMatch(/WIFI_STATE_DISABLING \|\| ws == WifiManager\.WIFI_STATE_DISABLED\) \{ if \(running\) pauseNearbyForRadios\(\) \}/);
    expect(recv).toMatch(/WIFI_STATE_ENABLED\) resumeNearbyIfRadiosReady\(\)/);
    expect(recv).toMatch(/STATE_TURNING_OFF \|\| state == BluetoothAdapter\.STATE_OFF\) && running\) pauseNearbyForRadios\(\)/);
    expect(recv).toMatch(/startBle\(\); resumeNearbyIfRadiosReady\(\)/);
    const pause = body(mod, 'private fun pauseNearbyForRadios()');
    expect(pause).toMatch(/stopAdvertising\(\)/);
    expect(pause).toMatch(/stopDiscovery\(\)/);
    expect(pause).not.toMatch(/stopAllEndpoints/); // established links are left to end with the radio
    const resume = body(mod, 'private fun resumeNearbyIfRadiosReady()');
    expect(resume).toMatch(/!nearbyWaitingForRadios \|\| !nearbyRadiosReady\(\) \|\| !canNearby\(\)\) return/);
  });

  it('no Kotlin file switches a radio on by itself; the system enable prompt is opened only from openBluetoothSettings', () => {
    for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.kt'))) {
      const src = kt(f);
      expect(src).not.toMatch(/\.enable\(\)/); // BluetoothAdapter.enable()
      expect(src).not.toMatch(/setWifiEnabled\(/);
      expect(src).not.toMatch(/setDisruptiveUpgrade\(true\)/);
      const prompts = src.split('\n').filter((l) => l.includes('ACTION_REQUEST_ENABLE'));
      if (f !== 'UmrahP2PBridgeModule.kt') expect(prompts).toEqual([]);
    }
    expect(mod.split('\n').filter((l) => l.includes('ACTION_REQUEST_ENABLE')).length).toBe(1);
    expect(body(mod, 'AsyncFunction("openBluetoothSettings")')).toMatch(/ACTION_REQUEST_ENABLE/);
  });

  it('the boot / update resume reaches Nearby only through the gated startMesh -> startNearby', () => {
    const boot = kt('UmrahMeshBootReceiver.kt');
    const svc = kt('UmrahMeshForegroundService.kt');
    const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const src of [boot, svc]) {
      expect(code(src)).not.toMatch(/Nearby|ConnectionsClient|BluetoothAdapter|WifiManager|\.enable\(/);
    }
    const startMesh = body(mod, 'AsyncFunction("startMesh")');
    expect(startMesh).toMatch(/startNearby\(c\)/);
    expect(startMesh).not.toMatch(/startAdvertising|startDiscovery/);
    // The other radios startMesh touches on a resume only run when already on: BLE checks the adapter, Wi-Fi Aware
    // needs Wi-Fi on (isAvailable), the LAN listener only takes locks. The leader hotspot is user-initiated only.
    expect(body(mod, 'private fun startBle()')).toMatch(/if \(!bluetoothOn\(\)\) \{ reportError\("ble", "Bluetooth is off"\); return \}/);
    expect(body(kt('WifiRangeTransport.kt'), 'private fun restartAwareIfWanted()')).toMatch(/if \(!am\.isAvailable\) return/);
    expect(boot).toMatch(/never turns a radio on/);
  });

  it('diagnostics expose the held-back state', () => {
    const snapshot = mod.match(/private fun linksSnapshot\(\)[^\n]*\n([\s\S]*?)\n  \)/)?.[1];
    expect(snapshot).toMatch(/"nearbyWaitingForRadios" to nearbyWaitingForRadios/);
    expect(snapshot).toMatch(/"nearbyPayloads" to mapOf/);
  });
});

describe('P0 consent: the JS side never turns a radio on without the user (runs for real)', () => {
  const bridge = UmrahP2PBridge as unknown as Record<string, unknown>;
  beforeEach(() => {
    (Alert.alert as jest.Mock).mockClear();
    bridge.getRadioState = jest.fn(async () => ({ bluetoothOn: false, bluetoothPresent: true, locationOn: true, wifiOn: false }));
    bridge.openBluetoothSettings = jest.fn(async () => true);
    bridge.openWifiSettings = jest.fn(async () => true);
  });
  afterEach(() => setMeshHeadless(false));

  it('boot / update / process-restart resume (headless): no prompt and no radio change at all', async () => {
    setMeshHeadless(true);
    await promptForRadios(true);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(bridge.openBluetoothSettings).not.toHaveBeenCalled();
    expect(bridge.openWifiSettings).not.toHaveBeenCalled();
  });

  it('in the app, Bluetooth off shows the honest prompt; the system dialog opens only on the user\'s tap', async () => {
    await promptForRadios(true);
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(bridge.openBluetoothSettings).not.toHaveBeenCalled();
    const buttons = (Alert.alert as jest.Mock).mock.calls[0]![2] as { text: string; onPress?: () => void }[];
    buttons.find((b) => b.text === 'Not now')?.onPress?.();
    expect(bridge.openBluetoothSettings).not.toHaveBeenCalled();
    buttons.find((b) => b.text === 'Turn on')!.onPress!();
    expect(bridge.openBluetoothSettings).toHaveBeenCalledTimes(1);
  });

  it('Connection status says honestly that Nearby waits for the radios (en / ar / ur)', () => {
    const screen = fs.readFileSync(path.join(__dirname, '../app/(modals)/connection-status.tsx'), 'utf8');
    expect(screen).toMatch(/links\?\.nearbyWaitingForRadios \? step3Strings\(language\)\.nearbyWaitingRadios : ''/);
    const en = step3Strings('en').nearbyWaitingRadios;
    expect(en).toMatch(/Bluetooth and Wi-Fi/);
    expect(step3Strings('ar').nearbyWaitingRadios).not.toBe(en);
    expect(step3Strings('ur').nearbyWaitingRadios).not.toBe(en);
  });
});

describe('round 2 review (RoamMesh medium, same code path here): a Nearby start still in flight when a radio goes off', () => {
  it('every start success listener re-checks the radios and parks Nearby again if one is off', () => {
    const start = body(mod, 'private fun startNearby(c: Context)');
    const checks = start.match(/if \(!nearbyRadiosReady\(\)\) \{ pauseNearbyForRadios\(\); return@addOnCompleteListener \}/g) ?? [];
    // Each component checks the radio gate for every SDK completion, including already-active results.
    expect(checks.length).toBe(2);
  });
});
