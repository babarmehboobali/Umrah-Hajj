/**
 * §99 step 3, B3.1 (U061 + U068, addendum §76 "Users must explicitly opt in before carrying third-party traffic") and
 * A14 (U062).
 * - A fresh install carries nothing for other people: community relay and Smart Courier are OFF in the store, in the
 *   mesh controller and in the InternetBridge settings, until the user agrees on the consent sheet.
 * - The store refuses to switch either on without that consent (every ON path goes through the sheet).
 * - Upgrade migration keeps explicit choices: a saved OFF stays OFF. A saved ON from an older version was the silent
 *   default, not consent, so it is switched off and parked for a one-time "keep helping?" question (RoamMesh
 *   InteropKeepPrompt pattern). A store written after this change keeps its values, fail-closed without consent.
 * - A14: switching community relay off drops every foreign (non-own) DTN frame at once and saves the cache, not only
 *   friend_carry, and a cache restored while relay is off keeps no foreign frame.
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
import { useAppStore } from '@/store/useAppStore';
import { InternetBridge, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { DtnRelayCache } from '@/mesh/DtnRelayCache';
import { makeFrame, type WireFrame } from '@/mesh/MeshProtocol';
import { step3Strings } from '@/i18n/step3Strings';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
type Persist = { merge: (p: unknown, c: unknown) => any; partialize: (s: any) => any };
const opts = (): Persist => (useAppStore as any).persist.getOptions();
const current = () => ({ ...useAppStore.getState() });
const initial = useAppStore.getState();

describe('B3.1: a fresh install relays nothing foreign until consent', () => {
  afterEach(() => useAppStore.setState(initial, true));

  it('community relay and Smart Courier are off; no consent yet; nothing parked', () => {
    const s = useAppStore.getState();
    expect(s.communityRelayEnabled).toBe(false);
    expect(s.friendCourierRelayEnabled).toBe(false);
    expect(s.relayConsentAt).toBeNull();
    expect(s.relayKeepPending).toBeNull();
    expect(opts().merge(undefined, current()).communityRelayEnabled).toBe(false);
  });

  it('own messaging is unaffected: the internet bridge for own groups stays on', () => {
    expect(useAppStore.getState().internetBridgeEnabled).toBe(true);
  });

  it('the store refuses to switch relay or courier on without consent', () => {
    useAppStore.getState().setCommunityRelayEnabled(true);
    useAppStore.getState().setFriendCourierRelayEnabled(true);
    expect(useAppStore.getState().communityRelayEnabled).toBe(false);
    expect(useAppStore.getState().friendCourierRelayEnabled).toBe(false);
  });

  it('agreeing on the sheet records consent and switches relay (and courier when asked) on; off stays possible', () => {
    useAppStore.getState().consentToRelay({ courier: true }, 1_800_000_000_000);
    let s = useAppStore.getState();
    expect(s.relayConsentAt).toBe(1_800_000_000_000);
    expect(s.communityRelayEnabled).toBe(true);
    expect(s.friendCourierRelayEnabled).toBe(true);
    s.setCommunityRelayEnabled(false);
    s.setFriendCourierRelayEnabled(false);
    s = useAppStore.getState();
    expect(s.communityRelayEnabled).toBe(false);
    s.setCommunityRelayEnabled(true); // consent given once: Settings can switch it back on
    expect(useAppStore.getState().communityRelayEnabled).toBe(true);
    const saved = opts().partialize(useAppStore.getState());
    expect(saved.relayConsentAt).toBe(1_800_000_000_000);
    expect(saved.communityRelayEnabled).toBe(true);
  });

  it('consent without courier leaves courier off', () => {
    useAppStore.getState().consentToRelay({ courier: false }, 5);
    expect(useAppStore.getState().communityRelayEnabled).toBe(true);
    expect(useAppStore.getState().friendCourierRelayEnabled).toBe(false);
  });
});

describe('B3.1: upgrade migration keeps explicit choices', () => {
  afterEach(() => useAppStore.setState(initial, true));

  it('an older blob with the silent default ON: switched off and parked for the one-time question', () => {
    const m = opts().merge({ communityRelayEnabled: true, friendCourierRelayEnabled: true, onboardingComplete: true }, current());
    expect(m.communityRelayEnabled).toBe(false);
    expect(m.friendCourierRelayEnabled).toBe(false);
    expect(m.relayConsentAt).toBeNull();
    expect(m.relayKeepPending).toEqual({ community: true, courier: true });
  });

  it('an older blob without the courier key (its default was ON) parks courier too', () => {
    const m = opts().merge({ communityRelayEnabled: true }, current());
    expect(m.relayKeepPending).toEqual({ community: true, courier: true });
  });

  it('an explicit OFF survives and asks nothing', () => {
    const m = opts().merge({ communityRelayEnabled: false, friendCourierRelayEnabled: false, rangeNoticeSeen: true }, current());
    expect(m.communityRelayEnabled).toBe(false);
    expect(m.friendCourierRelayEnabled).toBe(false);
    expect(m.relayKeepPending).toBeNull();
  });

  it('relay explicitly off, courier left on (it never ran without relay): nothing to keep', () => {
    const m = opts().merge({ communityRelayEnabled: false, friendCourierRelayEnabled: true }, current());
    expect(m.relayKeepPending).toBeNull();
    expect(m.friendCourierRelayEnabled).toBe(false);
  });

  it('relay on, courier explicitly off: only relay is parked; the courier OFF is kept', () => {
    const m = opts().merge({ communityRelayEnabled: true, friendCourierRelayEnabled: false }, current());
    expect(m.relayKeepPending).toEqual({ community: true, courier: false });
  });

  it('a store written after this change keeps its values; without consent it is fail-closed', () => {
    // B3.3: a step-3 agreement is asked again once (the B3.3 screen); its switches are kept as the user's choices and
    // run again after Agree. Until then nothing is carried (fail closed).
    const agreed = opts().merge({ communityRelayEnabled: true, friendCourierRelayEnabled: true, relayConsentAt: 7, relayKeepPending: null }, current());
    expect(agreed.connectivityPrompt).toBe('pending');
    expect(agreed.communityRelayEnabled).toBe(false);
    expect(agreed.connectivityExplicitOff).not.toContain('community');
    expect(agreed.connectivityExplicitOff).not.toContain('courier');
    const parked = opts().merge({ communityRelayEnabled: false, friendCourierRelayEnabled: false, relayConsentAt: null, relayKeepPending: { community: true, courier: false } }, current());
    expect(parked.relayKeepPending).toEqual({ community: true, courier: false });
    const forged = opts().merge({ communityRelayEnabled: true, friendCourierRelayEnabled: true, relayConsentAt: null }, current());
    expect(forged.communityRelayEnabled).toBe(false);
    expect(forged.friendCourierRelayEnabled).toBe(false);
  });

  it('"Keep helping" restores the parked values with consent; "Turn off" drops them', () => {
    useAppStore.setState({ relayKeepPending: { community: true, courier: true } });
    useAppStore.getState().resolveRelayKeep(true, 9);
    let s = useAppStore.getState();
    expect([s.communityRelayEnabled, s.friendCourierRelayEnabled, s.relayConsentAt, s.relayKeepPending]).toEqual([true, true, 9, null]);
    useAppStore.setState(initial, true);
    useAppStore.setState({ relayKeepPending: { community: true, courier: true } });
    useAppStore.getState().resolveRelayKeep(false, 9);
    s = useAppStore.getState();
    expect([s.communityRelayEnabled, s.friendCourierRelayEnabled, s.relayConsentAt, s.relayKeepPending]).toEqual([false, false, null, null]);
  });

  it('partialize saves the consent marker and the parked values', () => {
    const saved = opts().partialize({ ...current(), relayKeepPending: { community: true, courier: false } });
    expect(saved).toHaveProperty('relayConsentAt', null);
    expect(saved.relayKeepPending).toEqual({ community: true, courier: false });
  });
});

describe('B3.1: engine defaults', () => {
  it('a fresh InternetBridge never queues a foreign frame (communityRelayEnabled defaults false)', () => {
    const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    const now = 1_780_000_000_000;
    // B3.2: a consenting volunteer (the ledger gate allows); community relay still has to be switched on.
    const b = new InternetBridge({ baseUrl: 'http://10.0.2.2:8787', appKey: 'k', installId: '1'.repeat(32), fetchFn: (async () => ({ ok: true, status: 200, json: async () => ({}) })) as never, inject: () => {}, now: () => now, volunteer: { allow: () => true, record: () => undefined, relayDownlink: () => true } });
    b.setNetwork(true, 'wifi');
    b.setOwnGroup(KEY);
    const otherRt = routingTagFor('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=', utcDayIndex(now));
    const env = { nonceHex: '0123456789abcdef01234567', senderId: 9, timestampMs: now, payloadB64: 'A'.repeat(32), sigHex: 'deadbeef'.repeat(8) };
    const f: WireFrame = { ...makeFrame('frame_foreign01', 9, 'chat', env), rt: otherRt };
    expect(b.offer(f, 'foreign')).toBe(false);
    b.setSettings({ communityRelayEnabled: true });
    expect(b.offer(f, 'foreign')).toBe(true);
  });

  it('the mesh controller starts with relay off and the native default is off too', () => {
    expect(read('src/engines/P2PMeshBridge.ts')).toMatch(/private communityRelayEnabled = false;/);
    const kt = read('modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt');
    expect(kt).toMatch(/private var communityRelayEnabled = false/);
    expect(kt).toMatch(/communityRelayEnabled = \(config\["communityRelayEnabled"\] as\? Boolean\) \?: false/);
  });
});

describe('A14: switching community relay off drops every foreign frame', () => {
  const frame = (id: string, ch: WireFrame['ch'] = 'chat'): WireFrame =>
    ({ v: 2, id, o: 1, ttl: 4, ch, env: { ciphertextBase64: 'AAAA', signatureHex: 'aa', timestampMs: 1 } as never }) as unknown as WireFrame;

  it('DtnRelayCache.clearForeign keeps own frames and drops all foreign ones', () => {
    const c = new DtnRelayCache();
    const t0 = 1_000_000;
    c.add(frame('own1'), false, t0);
    c.add(frame('own2', 'sos'), false, t0);
    c.add(frame('for1'), true, t0);
    c.add(frame('for2', 'sos'), true, t0);
    expect(c.foreignSize).toBe(2);
    expect(c.clearForeign()).toBe(2);
    expect(c.foreignSize).toBe(0);
    expect(c.size).toBe(2);
  });

  it('setCommunityRelay(false) clears and saves all foreign DTN frames; a restore with relay off keeps none', () => {
    const src = read('src/engines/P2PMeshBridge.ts');
    const body = src.slice(src.indexOf('setCommunityRelay(enabled: boolean, keepHeld = false) {'), src.indexOf('UmrahP2PBridge.setCommunityRelayEnabled(this.foreignRadioWanted())', src.indexOf('setCommunityRelay(enabled: boolean, keepHeld = false) {')));
    // B3.4: the drop keeps only admitted foreign SOS under Emergency relay (the old slice end no longer existed, so
    // this used to match clearForeign further down the file).
    expect(body).toMatch(/this\.dtnCache\.dropWhere\(\(e\) => e\.isForeign && !\(keepSos/);
    expect(body).toMatch(/this\.dtnStore\.saveNow\(this\.dtnCache, this\.dtnScope\)/);
    // B3.4 DF-2: switch off or consent withdrawn drops (keepHeld false); Stop All with the switch on keeps them.
    expect(body).toMatch(/if \(!enabled && !keepHeld\) \{/);
    expect(src).toMatch(/await this\.dtnStore\.load\(this\.dtnCache, scope, Date\.now\(\), ownsStart\);\s*if \(!ownsStart\(\)\) return false;\s*this\.dtnScope = scope;[\s\S]{0,200}if \(!this\.communityRelayEnabled && !\(useAppStore\.getState\(\)\.communityRelayEnabled === true && volunteerConsentValid\(\)\)\) this\.dtnCache\.clearForeign\(\);/);
  });
});

describe('B3.1: consent UI', () => {
  it('every ON path goes through the consent sheet; the keep prompt is mounted once', () => {
    const settings = read('app/(modals)/settings.tsx');
    expect(settings).toMatch(/<RelayConsentSheet/);
    const banner = read('src/components/mesh/RangeNoticeBanner.tsx');
    expect(banner).toMatch(/<RelayConsentSheet/);
    expect(read('app/(tabs)/_layout.tsx')).toMatch(/<RelayKeepPrompt \/>/);
    // B3.2 evolved the sheet into the connectivity consent screen (agree / decline through the orchestrator).
    const sheet = read('src/components/mesh/RelayConsentSheet.tsx');
    expect(sheet).toMatch(/agreeConnectivityConsent\(/);
    expect(sheet).toMatch(/declineConnectivityConsent\(\)/);
    expect(sheet).toMatch(/connectivityPrompt === 'pending'/);
    expect(sheet).toMatch(/PlatinumTheme/);
  });
  it('consent text exists in en, ar and ur and says what is carried, that it cannot be read, and how to stop', () => {
    const en = step3Strings('en');
    expect(en.relayConsentBody).toMatch(/encrypted/);
    expect(en.relayConsentPoints.join(' ')).toMatch(/cannot read/);
    expect(en.relayConsentPoints.join(' ')).toMatch(/Settings/);
    for (const l of ['ar', 'ur']) {
      const s = step3Strings(l);
      for (const k of ['relayConsentTitle', 'relayConsentBody', 'relayConsentAgree', 'relayConsentNotNow', 'relayKeepTitle', 'relayKeepBody', 'relayKeepYes', 'relayKeepNo', 'rangeNoticeTitle', 'rangeNoticeIntro'] as const) {
        expect([l, k, s[k] !== en[k] && s[k].length > 0]).toEqual([l, k, true]);
      }
      expect(s.relayConsentPoints).toHaveLength(en.relayConsentPoints.length);
    }
  });
});
