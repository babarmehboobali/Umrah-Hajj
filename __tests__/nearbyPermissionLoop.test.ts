/**
 * Stage 1 (same as RoamMesh D4): with the Nearby permissions denied, the radio watchdog called startNearby() every
 * 45 s for as long as the radio ran (about 800 MISSING_PERMISSION_NEARBY_WIFI_DEVICES / BLUETOOTH_ADVERTISE refusals per
 * phone in 3 h 20 min on the emulators), waking Play services each time. A missing permission is not transient: the
 * watchdog now restarts Nearby only while its permissions are granted (it re-checks each pass, so granting them later
 * in Settings still brings Nearby back without a restart). The first start still runs once and reports the refusal.
 */
import * as fs from 'fs';
import * as path from 'path';

const kt = fs.readFileSync(path.join(__dirname, '../modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt'), 'utf8');

function body(fnHeader: string): string {
  const i = kt.indexOf(fnHeader);
  expect(i).toBeGreaterThan(-1);
  let depth = 0;
  for (let j = kt.indexOf('{', i); j < kt.length; j++) {
    if (kt[j] === '{') depth++;
    else if (kt[j] === '}' && --depth === 0) return kt.slice(i, j + 1);
  }
  return '';
}

describe('Stage 1: no Nearby restart loop while its permissions are denied', () => {
  it('the watchdog restarts Nearby only when the Nearby permissions are granted', () => {
    const watchdog = body('private val radioWatchdogRunnable = object : Runnable');
    const call = watchdog.split('\n').find((l) => l.includes('startNearby(c)'));
    expect(call).toBeTruthy();
    expect(call).toMatch(/canNearby\(\)/);
  });

  it('canNearby() covers every permission Nearby Connections refuses without', () => {
    const fn = body('private fun canNearby(): Boolean');
    expect(fn).toContain('Manifest.permission.NEARBY_WIFI_DEVICES'); // Android 13+
    expect(fn).toMatch(/SDK_INT >= 33/);
    expect(fn).toMatch(/canBleScan\(\) && canBleAdvertise\(\) && canBleConnect\(\)/); // Android 12+
    expect(fn).toContain('Manifest.permission.ACCESS_FINE_LOCATION'); // Android 11 and older
  });
});
