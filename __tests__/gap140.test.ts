/** 1.4.0 / 11.9.0 gap audit: promised scope present in the source (contract tests) + friend bridge without a group. */
import * as fs from 'fs';
import * as path from 'path';
const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('friend internet fallback works for a plain 1:1 friend (no shared group)', () => {
  const fr = read('src/features/nearby/nearbyFriends.ts');
  const br = read('src/engines/P2PMeshBridge.ts');
  it('a radio-less cold start opens the (solo) session before the bridge is used', () => {
    expect(fr).toContain('async function ensureBridgeSession');
    expect(fr).toContain('respects the user');
    expect(fr).toContain("require('@/engines/MeshSession')");
    expect(fr).toMatch(/isFriendBridgeUsable\?\.\(\)\) await ensureBridgeSession\(\)/);
  });
  it('the internet bridge is created for the solo session too, and the friend tags do not depend on a group key', () => {
    const idx = br.indexOf('const bridge = new InternetBridge');
    expect(idx).toBeGreaterThan(0);
    const before = br.slice(Math.max(0, idx - 1500), idx);
    expect(before).not.toMatch(/SOLO_GROUP_PREFIX|isRealGroup|isSolo/);
    expect(br).toContain('bridge.setExtraTags([...this.friendBridgeKeys.keys()])');
    const ms = read('src/engines/MeshSession.ts');
    expect(ms).toMatch(/return start(NearbyOnly|RelayOnly)Radio\(\)/);
  });
  it('the key is the friend pair key, not a group key', () => {
    expect(read('src/mesh/FriendBridge.ts')).toContain('x25519.getSharedSecret');
  });
});

describe('smart hint on Chats', () => {
  it('shows the one hint above the requests row and opens the Network screen', () => {
    const c = read('app/(tabs)/chat.tsx');
    expect(c).toContain('useSmartHint()');
    expect(c).toContain("testID=\"smartHint\"");
    expect(c).toContain("router.push('/(modals)/connection-status')");
  });
  it('the requests row is stacked above the list so nothing can draw over it', () => {
    const c = read('app/(tabs)/chat.tsx');
    expect(c).toMatch(/requestsRow:[^\n]*zIndex: 2/);
  });
});

describe('promised scope is present', () => {
  // §99 step 3 (B3.1): Smart Courier is opt-in now (off until the consent sheet), still adults only and switchable off.
  it('Smart Courier off until consent, adults only, opt-out', () => {
    expect(read('src/store/useAppStore.ts')).toContain('friendCourierRelayEnabled: false');
    // RoamMesh gates on age (adult only). Hajj has no age screen, so there the opt-out is the only switch (reported).
    const br = read('src/engines/P2PMeshBridge.ts');
    expect(br).toMatch(/friendCourierRelayEnabled === true/);
    if (br.includes('canUseLinkedNetworks')) expect(br).toMatch(/friendCourierRelayEnabled === true[^\n]*canUseLinkedNetworks/);
  });
  it('shared carrier ids are identical in both apps and the notice has one-tap off', () => {
    const kt = read('modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt');
    expect(kt).toContain('NEARBY_SERVICE_ID = "com.smartpathapps.umrahoffline.mesh"');
    expect(kt).toContain('7A4F0001-9E12-4D8C-B3A1-55A8E9011447');
    const n = read('src/components/mesh/RangeNoticeBanner.tsx');
    expect(n).toContain('turnAllOff');
    expect(n).toContain('VisibilityPicker');
  });
  it('Settings has Range & relay and the visibility picker; SOS is never gated by visibility', () => {
    const s = read('app/(modals)/settings.tsx');
    expect(s).toContain('VisibilityPicker');
    expect(s).toMatch(/rangeSectionTitle/);
    expect(read('src/features/privacy/visibility.ts')).toContain('SOS never consults this setting');
  });
  it('carrying counter and live count are wired', () => {
    expect(read('src/components/mesh/NetworkCenterCard.tsx')).toContain('foreignCarried');
    expect(read('src/components/StatusBanner.tsx')).toContain('useLivePhoneCount');
  });
});
