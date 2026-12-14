/**
 * Relay audit (RELAY_TECHNOLOGY_STATUS_REPORT.md section 6):
 * - M1: community relay must fail closed. Only an explicit boolean `true` turns it on (RoamMesh uses `=== true`); any
 *   other value (undefined, a string, a number left by a corrupted blob) keeps it off in the engine, the relay-only
 *   radio decision and the advisor.
 * - M2: the iOS native module defaults community relay to off, like Android.
 */
import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('M1: community relay fails closed', () => {
  it('the mesh controller reads the stored value with === true', () => {
    const src = read('src/engines/P2PMeshBridge.ts');
    expect(src).not.toMatch(/communityRelayEnabled !== false/);
    expect(src).toMatch(/this\.communityRelayEnabled = useAppStore\.getState\(\)\.communityRelayEnabled === true && volunteerConsentActive\(\);/);
  });
  it('volunteer-only radio needs explicit true, and the advisor treats anything else as off', () => {
    expect(read('src/engines/MeshSession.ts')).not.toMatch(/communityRelayEnabled === false/);
    expect(read('src/engines/MeshSession.ts')).toMatch(/app\.communityRelayEnabled !== true && !hasPersonalNearbyUse\(\)/);
    expect(read('src/features/comms/commContext.ts')).toMatch(/relayEnabled: app\.communityRelayEnabled === true/);
  });
});

describe('M2: iOS native community relay default is off', () => {
  it('both the field and the startMesh fallback are false', () => {
    const swift = read('modules/umrah-p2p-bridge/ios/UmrahP2PBridgeModule.swift');
    expect(swift).toMatch(/private var communityRelayEnabled = false/);
    expect(swift).toMatch(/config\["communityRelayEnabled"\] as\? Bool \?\? false/);
    expect(swift).not.toMatch(/communityRelayEnabled = true/);
  });
});
