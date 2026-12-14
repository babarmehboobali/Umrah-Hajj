/**
 * B3.2 consent screen (evolved RelayConsentSheet / RelayKeepPrompt): all ten toggles, proposed ON, switchable before
 * 'Agree & Continue'; the first-time screen declines on 'Not now' or close; shown to new installs after onboarding and
 * once to existing installs that never chose; mounted once; no radio or permission calls.
 */
import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const sheet = read('src/components/mesh/RelayConsentSheet.tsx');

describe('B3.2 consent screen', () => {
  it('lists every connectivity and relay toggle', () => {
    for (const k of ['ownBridge', 'mobileData', 'helpGroups', 'community', 'courier', 'mailbox', 'station', 'bitchatTunnel', 'bitchat', 'nostr']) {
      expect(sheet).toContain(`'${k}'`);
    }
    expect(sheet).toMatch(/consentSheetSeed\(request\)/); // B3.3: seeded from the saved choices (currentConsentPreset)
    expect(sheet).toMatch(/onValueChange=\{\(v\) => set\(k, v\)\}/);
  });

  it('Agree & Continue applies the choices; the first-time Not now / close declines', () => {
    expect(sheet).toMatch(/agreeConnectivityConsent\(normalizeChoices\(choices\)\)/);
    expect(sheet).toMatch(/if \(mode === 'first'\) declineConnectivityConsent\(\);/);
    expect(sheet).toMatch(/onRequestClose=\{notNow\}/);
  });

  it('shown once to installs that never chose, after onboarding and hydration; mounted once above the tabs', () => {
    expect(sheet).toMatch(/visible=\{pending && onboarded && hydrated\} mode="first"/);
    expect(read('app/(tabs)/_layout.tsx').match(/<RelayKeepPrompt \/>/g)).toHaveLength(1);
  });

  it('never touches a radio or asks for a permission', () => {
    expect(sheet).not.toMatch(/UmrahP2PBridge|PermissionsAndroid|openBluetoothSettings|requestAndroidMeshPermissions/);
  });

  it('the tunnel follows BitChat (it carries nothing without it)', () => {
    const { normalizeChoices } = require('@/features/connectivity/consentChoices');
    const base = { ownBridge: true, mobileData: true, helpGroups: true, community: true, courier: true, mailbox: true, station: true, nostr: true };
    expect(normalizeChoices({ ...base, bitchat: false, bitchatTunnel: true }).bitchatTunnel).toBe(false);
    expect(normalizeChoices({ ...base, bitchat: true, bitchatTunnel: true }).bitchatTunnel).toBe(true);
  });

  it('the app starts the ledger before anything relays and gates the BitChat tunnel', () => {
    const layout = read('app/_layout.tsx');
    expect(layout.indexOf('startVolunteerLedger()')).toBeLessThan(layout.indexOf('startInteropServices('));
    expect(layout).toMatch(/startInteropServices\(p2pMeshController, \(\) => useAppStore\.getState\(\)\.profile\.memberId, bitchatRelayAllowed,/);
  });
});
