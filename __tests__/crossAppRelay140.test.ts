import * as fs from 'fs';
import * as path from 'path';
import {
  SMARTPATH_BLE_BEACON_COMPANY_ID,
  SMARTPATH_BLE_SERVICE_UUID,
  SMARTPATH_CARRIED_CHANNELS,
  SMARTPATH_RELAY_SERVICE_ID,
} from '@/mesh/smartpathRelay';
import { shouldRelayForeignChannel, isValidForeignEnvelopeShape } from '@/mesh/RelayPolicy';
import type { MeshChannel } from '@/mesh/MeshProtocol';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const kt = read('modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt');
const on = { communityRelayEnabled: true, batteryPct: 80, charging: false };

describe('cross-app carrier network (RoamMesh <-> Hajj & Umrah <-> future SmartPath apps)', () => {
  test('the radio identifiers are the shared SmartPath ones, byte for byte (so 1.3.0 / 11.8.0 and the other app still connect)', () => {
    expect(kt).toContain(`NEARBY_SERVICE_ID = "${SMARTPATH_RELAY_SERVICE_ID}"`);
    expect(kt.toLowerCase()).toContain(SMARTPATH_BLE_SERVICE_UUID.toLowerCase());
    expect(kt).toContain(`BEACON_MANUFACTURER_ID = 0x${SMARTPATH_BLE_BEACON_COMPANY_ID.toString(16).toUpperCase()}`);
  });
  test('foreign SOS, group and friend-carry frames are forwarded, whichever app they came from, when carrying is on', () => {
    for (const ch of SMARTPATH_CARRIED_CHANNELS) expect(shouldRelayForeignChannel(ch as MeshChannel, on)).toBe(true);
  });
  test('opt-out wins: with carrying switched off nothing foreign is forwarded, SOS included (own SOS is unaffected)', () => {
    for (const ch of SMARTPATH_CARRIED_CHANNELS) expect(shouldRelayForeignChannel(ch as MeshChannel, { ...on, communityRelayEnabled: false })).toBe(false);
  });
  test('B3.4 DF-6: below 40 % nothing is carried for others, SOS included, also while charging', () => {
    // Was: below 30 % only SOS, below 15 % nothing, charging restored everything (owner decision 1 replaces it).
    expect(shouldRelayForeignChannel('sos', { ...on, batteryPct: 39 })).toBe(false);
    expect(shouldRelayForeignChannel('chat', { ...on, batteryPct: 25 })).toBe(false);
    expect(shouldRelayForeignChannel('friend_carry', { ...on, batteryPct: 25 })).toBe(false);
    expect(shouldRelayForeignChannel('sos', { ...on, batteryPct: 10 })).toBe(false);
    expect(shouldRelayForeignChannel('chat', { ...on, batteryPct: 10, charging: true })).toBe(false);
    expect(shouldRelayForeignChannel('sos', { ...on, batteryPct: 40 })).toBe(true);
    expect(shouldRelayForeignChannel('chat', { ...on, batteryPct: 40, charging: true })).toBe(true);
  });
  test('large or private media and history are never carried for others', () => {
    for (const ch of ['media_hd', 'hist_sync', 'photo', 'roster'] as MeshChannel[]) expect(shouldRelayForeignChannel(ch, on)).toBe(false);
  });
  test('a carrier only ever handles sealed envelopes: a frame without ciphertext/signature is refused unread', () => {
    const now = Date.now();
    const good = { o: 7, ch: 'chat' as MeshChannel, env: { nonceHex: 'a'.repeat(24), senderId: 7, timestampMs: now, ciphertextBase64: 'QUJD', signatureHex: 'b'.repeat(64) } };
    expect(isValidForeignEnvelopeShape(good as never, now)).toBe(true);
    expect(isValidForeignEnvelopeShape({ ...good, env: { ...good.env, ciphertextBase64: '' } } as never, now)).toBe(false);
    expect(isValidForeignEnvelopeShape({ ...good, env: { ...good.env, signatureHex: '' } } as never, now)).toBe(false);
  });
  // §99 step 3 (B3.1, addendum §76): carrying defaults OFF until consent (relayConsentDefault.test.ts).
  test('carrying defaults OFF until consent, keeps the adult-only gate and the explicit opt-out in the courier consent', () => {
    const bridge = read('src/engines/P2PMeshBridge.ts');
    expect(bridge).toMatch(/friendCourierRelayEnabled === true/);
    // RoamMesh has an age/Kid-mode model: carrying stays adult-only there (Hajj has no age setting).
    if (fs.existsSync(path.join(root, 'src/features/family/familyPolicy.ts'))) {
      expect(bridge).toMatch(/friendCourierRelayEnabled === true && familyHydrated\(\) && canUseLinkedNetworks\(/);
    }
    const store = read('src/store/useAppStore.ts');
    expect(store).toMatch(/communityRelayEnabled: false,\s*friendCourierRelayEnabled: false,\s*relayConsentAt: null,/);
    expect(store).toMatch(/if \(communityRelayEnabled && get\(\)\.relayConsentAt === null\) return;/);
  });
});
