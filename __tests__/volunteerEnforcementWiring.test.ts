/**
 * B3.2 wiring in the live mesh engine (source checks; the gates themselves are unit-tested in volunteerLedger.test.ts
 * and internetBridgeVolunteer.test.ts):
 * - the bridge gets the ledger gate; relayed own-group uploads are marked relayed and need 'help my groups';
 * - the phone advertises itself as a gateway only when it would really upload for others;
 * - network class (native metered read) and battery feed the ledger;
 * - radio-only carriage of other people's frames (community relay admission, public nearby relay, DTN flush of
 *   foreign frames, Smart Courier, group mailbox) needs the radio gate;
 * - the BitChat tunnel runs only with the radio gate.
 * B3.4 (owner decision 2026-12-03): every radio path that passes on someone else's frame asks its relay control
 * (relayControls: Offline group relay, Offline community relay, Internet gateway, Emergency relay) and the ledger gate;
 * the behaviour is tested through the real engine in relayConsentEngineB34.test.ts.
 */
import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const src = read('src/engines/P2PMeshBridge.ts');
const between = (a: string, len = 3000) => src.slice(src.indexOf(a), src.indexOf(a) + len);

describe('B3.2 engine wiring', () => {
  it('the internet bridge is built with the ledger gate', () => {
    // B3.4: relayBridgeGate = the ledger gate (bridgeVolunteerGate) plus the relay controls.
    expect(src).toMatch(/volunteer: relayBridgeGate\(\)/);
    expect(read('src/mesh/relayControls.ts')).toMatch(/const g = bridgeVolunteerGate\(\(\) => relayControlAllowed\('internetGateway'\)\);/);
  });

  it('relayed own-group frames are offered as relayed, only with help my groups (B3.4: Internet gateway / Emergency relay)', () => {
    const body = between('private offerRelayedToInternet(', 1800);
    // B3.4 review: a member's emergency beacon also needs Emergency relay.
    expect(body).toMatch(/const allowed = \(\) => carryAllowed\(\{ source, ch: frame\.ch, sosAdmitted: isSos, path: 'internet' \}\) && \(!emergency \|\| relayControlAllowed\('emergencyRelay'\)\);\s*if \(!allowed\(\)\) return;/);
    expect(between('private helpMyGroupsActive(', 300)).toMatch(/return relayControlAllowed\('internetGateway'\);/);
    expect(body).toMatch(/relayed: source === 'own'/);
    expect(body).not.toMatch(/bridge\.offer\(frame, source, \{ neighbourId: peerId \}\)/);
  });

  it('gw=1 only when this phone would upload for others', () => {
    expect(src).toMatch(/gw: this\.gatewayCapable\(\) \? 1 : 0/);
    const body = between('private gatewayCapable(', 600);
    expect(body).toMatch(/isUsable\(\)/);
    expect(body).toMatch(/helpMyGroupsActive\(\)/);
    expect(body).toMatch(/allowVolunteerData\(0, 'up', false\)\.allow/);
  });

  it('battery and the native metered class feed the ledger', () => {
    expect(src).toMatch(/setVolunteerEnvironment\(\{ batteryPct: this\.localBatteryPct, charging: this\.localCharging \}\)/);
    expect(src).toMatch(/UmrahP2PBridge\.getNetworkMetered\(\)/);
    // B3.3 item 10: classified by the MeteredNetworkTracker (generation check, conservative until the read returns).
    expect(src).toMatch(/new MeteredNetworkTracker\(/);
    expect(src).toMatch(/apply: \(netClass\) => setVolunteerEnvironment\(\{ netClass \}\)/);
  });

  it('radio carriage for others needs the radio gate (B3.4: and its relay control)', () => {
    expect(src).toMatch(/if \(couldCarry\(sosLabel\) && isValidForeignEnvelopeShape\(frame, now\)\)/);
    expect(src).toMatch(/const publicCarryAllowed = !consentMeshRelayEnabled \|\|\s*\(!!publicBody && publicBody\.fdm !== 1 && publicBody\.fdr !== 1\);/);
    expect(src).toMatch(/if \(relay && publicCarryAllowed && this\.communityRelayEnabled && volunteerRadioAllowed\(\)\)/);
    expect(between('private courierCanForward(', 400)).toMatch(/volunteerRadioAllowed\(\)/);
    const flush = between('private async flushDtnRelay(', 4500);
    // B3.4 review: a foreign SOS label counts as admitted only with the limiter's verdict stored on the DTN entry.
    expect(flush).toMatch(/if \(!this\.radioCarryAllowed\(item\.frame, item\.isForeign, \{ sosPriority: item\.sosAdmitted === true, emergency: item\.emergency \}\)\) continue;/);
    // B3.4 DF-2: mailbox custody follows the switch and consent (relayControlKept); forwarding asks radioCarryAllowed.
    expect(between('refreshMailboxMode(): void {', 300)).toMatch(/groupMailbox === true && relayControlKept\('groupRelay'\)/);
    expect(between('private scheduleRelay(', 900)).toMatch(/if \(!this\.radioCarryAllowed\(frame, isForeign, opts\)\) return;/);
    expect(between('private async relay(', 700)).toMatch(/if \(!this\.radioCarryAllowed\(frame, isForeign, opts\)\) return;/);
  });

  it('Stop All / consent changes re-apply the engine at once', () => {
    const ms = read('src/engines/MeshSession.ts');
    expect(ms).toMatch(/export function applyVolunteerSettingsToEngine\(/);
    expect(ms).toMatch(/volunteerConsentActive\(\)/);
    expect(ms).toMatch(/purgeVolunteerUploads\(\)/);
  });

  it('the BitChat tunnel is gated by the radio gate', () => {
    const svc = read('src/interop/bitchatService.ts');
    expect(svc).toMatch(/tunnel: f\.bitchat\.tunnel && tunnelAllowed\(\)/);
  });
});
