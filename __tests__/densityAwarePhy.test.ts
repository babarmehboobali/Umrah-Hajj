import * as fs from 'fs';
import * as path from 'path';

// t411u: Coded PHY S=8 only when sparse; 1M when dense; only on phones reporting Coded support, max_range only.
const dir = path.join(__dirname, '../modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p');
const helper = fs.readFileSync(path.join(dir, 'BleLongRangeHelper.kt'), 'utf8');
const mod = fs.readFileSync(path.join(dir, 'UmrahP2PBridgeModule.kt'), 'utf8');

test('density threshold is 8 live neighbours', () => {
  expect(helper).toMatch(/internal const val DENSE_NEIGHBOURS = 8/);
  expect(helper).toMatch(/fun isDense\(neighbourCount: Int\): Boolean = neighbourCount >= DENSE_NEIGHBOURS/);
});

test('GATT PHY preference: 1M when dense, Coded S=8 when sparse, gated on support + max_range', () => {
  const fn = helper.slice(helper.indexOf('fun requestPreferredCodedPhy'), helper.indexOf('fun isDense'));
  expect(fn).toMatch(/dutyCycleMode != "max_range" \|\| !isCodedPhySupported\(adapter\)\) return/);
  expect(fn.indexOf('PHY_LE_1M_MASK')).toBeLessThan(fn.indexOf('PHY_OPTION_S8'));
  expect(fn).toMatch(/if \(isDense\(neighbourCount\)\)/);
});

test('module passes the live neighbour count and skips Coded connect when dense', () => {
  expect(mod).toMatch(/private fun liveNeighbourCount\(\): Int = clientLinks\.size \+ serverSubscribers\.size \+ connectedEndpoints\.size/);
  expect(mod).toMatch(/isLeCodedPhySupported == true &&\s*!longRange\.isDense\(liveNeighbourCount\(\)\)/);
  expect(mod).toMatch(/requestPreferredCodedPhy\(gatt, btManager\?\.adapter, dutyCycleMode, liveNeighbourCount\(\)\)/);
});
