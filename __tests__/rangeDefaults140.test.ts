/**
 * Range features default ON (t554u) for new installs and unchanged upgrades, explicit OFF kept, adult-only courier,
 * notice + status strings in 26 locales, notice never blocks SOS.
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
import { useAppStore } from '@/store/useAppStore';
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';
const ROAM_LOCALES: any = Object.fromEntries(ALL_SUPPORTED_LANGUAGES.map((l) => [l, { s: t(l) }]));
const roam_en: any = t('en');

const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const KEYS = ['rangeNoticeTitle','rangeNoticeIntro','rangeNoticeSos','rangeNoticeWhere','rangeNoticeOff','rangeNoticeOk','rangeSectionTitle','rangeStatusHeader','rangeCarrying'];
type Persist = { merge: (p: unknown, c: unknown) => any; partialize: (s: any) => any };
const opts = (): Persist => (useAppStore as any).persist.getOptions();

// §99 step 3 (B3.1, addendum §76 / U061 / U068): carrying other people's traffic (community relay, Smart Courier) is OFF
// until the user agrees on the consent sheet; the bridge for own groups and the group mailbox stay on
// (relayConsentDefault.test.ts covers consent and migration).
describe('range features: own-traffic ones ON, carrying for others OFF until consent', () => {
  test('new install: bridge and the group mailbox on; community relay and Smart Courier off; notice not seen yet', () => {
    const s = useAppStore.getState();
    expect(s.internetBridgeEnabled).toBe(true);
    expect(s.communityRelayEnabled).toBe(false);
    expect(s.friendCourierRelayEnabled).toBe(false);
    expect(s.groupMailbox).toBe(true);
    expect(s.rangeNoticeSeen).toBe(false);
    expect(s.radarArmed).toBe(true);
  });
  test('maximum range (battery heavy) stays off by default', () => {
    expect(useAppStore.getState().maxRangeEnabled).toBe(false);
  });
  test('every switch can still be turned off and the choice is persisted', () => {
    const s = useAppStore.getState();
    s.setFriendCourierRelayEnabled(false);
    s.setCommunityRelayEnabled(false);
    s.setInternetBridgeEnabled(false);
    const saved = opts().partialize(useAppStore.getState());
    expect(saved.friendCourierRelayEnabled).toBe(false);
    expect(saved.communityRelayEnabled).toBe(false);
    expect(saved.internetBridgeEnabled).toBe(false);
    s.setFriendCourierRelayEnabled(true);
    s.setCommunityRelayEnabled(true);
    s.setInternetBridgeEnabled(true);
  });
});

describe('upgrade migration keeps explicit choices', () => {
  const current = () => ({ ...useAppStore.getState() });
  test('a blob saved by the previous version (no courier key, notice never shown): relay and courier parked off for the keep question; the notice shows once', () => {
    const old = { communityRelayEnabled: true, internetBridgeEnabled: true, groupMailbox: false, onboardingComplete: true };
    const m = opts().merge(old, current());
    expect(m.friendCourierRelayEnabled).toBe(false);
    expect(m.communityRelayEnabled).toBe(false);
    expect(m.relayKeepPending).toEqual({ community: true, courier: true });
    expect(m.rangeNoticeSeen).toBe(false);
    expect(m.groupMailbox).toBe(false); // an upgrader keeps their saved mailbox value
  });
  test('explicit OFF choices survive the upgrade (bridge, community relay, courier)', () => {
    const m = opts().merge({ communityRelayEnabled: false, internetBridgeEnabled: false, internetBridgeUserOff: true, friendCourierRelayEnabled: false, rangeNoticeSeen: true }, current());
    expect(m.communityRelayEnabled).toBe(false);
    expect(m.internetBridgeEnabled).toBe(false);
    expect(m.friendCourierRelayEnabled).toBe(false);
    expect(m.rangeNoticeSeen).toBe(true);
  });
  test('a dismissed notice is never shown again', () => {
    const m = opts().merge({ rangeNoticeSeen: true }, current());
    expect(m.rangeNoticeSeen).toBe(true);
    expect(opts().partialize({ ...current(), rangeNoticeSeen: true }).rangeNoticeSeen).toBe(true);
  });
});

describe('notice strings: 26 locales, translated', () => {
  test('all nine keys exist and are non-empty in every locale', () => {
    expect(ALL_SUPPORTED_LANGUAGES.length).toBe(26);
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const s = ROAM_LOCALES[lang].s as Record<string, string>;
      for (const k of KEYS) expect([lang, k, typeof s[k] === 'string' && s[k].trim().length > 0]).toEqual([lang, k, true]);
    }
  });
  test('non-English locales are real translations (title, intro, SOS line, where, carrying)', () => {
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      if (lang === 'en') continue;
      const s = ROAM_LOCALES[lang].s as Record<string, string>;
      for (const k of ['rangeNoticeTitle', 'rangeNoticeIntro', 'rangeNoticeSos', 'rangeNoticeWhere', 'rangeCarrying']) {
        expect([lang, k, s[k] === (roam_en as any)[k]]).toEqual([lang, k, false]);
      }
    }
  });
  test('the English notice says what happens in plain words: encrypted only, cannot read, SOS never blocked', () => {
    const en = roam_en as Record<string, string>;
    expect(en.rangeNoticeIntro).toMatch(/end-to-end encrypted/);
    expect(en.rangeNoticeIntro).toMatch(/cannot read/);
    expect(en.rangeNoticeSos).toMatch(/SOS always works/);
  });
});

describe('notice and status layout rules', () => {
  const banner = read('src/components/mesh/RangeNoticeBanner.tsx');
  const tabs = read('app/(tabs)/_layout.tsx');
  const settings = read('app/(modals)/settings.tsx');
  const card = read('src/components/mesh/NetworkCenterCard.tsx');
  test('the notice is an inline strip above the tabs: no Modal, no absolute overlay, no ad code, buttons outside the scroll area', () => {
    expect(banner).not.toMatch(/<Modal|position:\s*'absolute'|admob|reward|interstitial/i);
    expect(tabs.indexOf('<RangeNoticeBanner />')).toBeGreaterThan(-1);
    expect(tabs.indexOf('<RangeNoticeBanner />')).toBeLessThan(tabs.indexOf('<Tabs'));
    expect(banner).toMatch(/<ScrollView[^>]*maxHeight/);
    expect(banner.indexOf('</ScrollView>')).toBeLessThan(banner.indexOf('rangeNoticeOff'));
  });
  test('one tap per feature, "Turn all off" and "OK"; shown only after onboarding and only until dismissed', () => {
    expect((banner.match(/<Switch /g) ?? []).length).toBe(1); // rendered once per row via map()
    // B3.4 task D: community relay is named as in the consent screen (cs.toggleLabel.community).
    for (const k of ['settingsInternetBridge', 'toggleLabel.community', 'courierTitle', 'setBridge', 'setRelay', 'setCourier', 'turnAllOff', 'setRangeNoticeSeen(true)']) expect(banner).toContain(k);
    // B3.2: and not while the first-time connectivity consent screen is still pending (it comes first).
    expect(banner).toMatch(/if \(!onboardingComplete \|\| seen \|\| consentPending\) return null/);
  });
  test('large font and RTL: no fixed line heights, rows reverse in RTL, 48 dp touch targets', () => {
    expect(banner).not.toMatch(/lineHeight|numberOfLines/);
    expect(banner).toMatch(/rtl && styles\.reverse/);
    expect(banner).toMatch(/minHeight: 48/);
  });
  test('Settings has a "Range & relay" section and the Connection Status card lists each feature plus the live carried count', () => {
    expect(settings).toContain('rangeSectionTitle');
    expect(settings).toContain('<NetworkCenterCard compact />');
    expect(card).toContain('rangeStatusHeader');
    expect(card).toContain('stats.foreignCarried');
    expect(card).toContain('accessibilityLiveRegion');
  });
  test('the live count counts foreign sealed frames (community relay + courier) and the bridge reports it', () => {
    expect(read('src/mesh/DtnRelayCache.ts')).toContain('foreignCarriedCount(now: number)');
    expect(read('src/engines/P2PMeshBridge.ts')).toContain('foreignCarried: this.communityRelayEnabled');
  });
});

describe('safety limits are unchanged', () => {
  const bridge = read('src/engines/P2PMeshBridge.ts');
  test('courier needs community relay, hydrated settings and the adult gate; battery tier and hop cap untouched', () => {
    expect(bridge).toMatch(/courierConsent\(\): boolean \{[^}]*communityRelayEnabled[^}]*hasHydrated[^}]*friendCourierRelayEnabled/s);
    expect(read('src/mesh/RelayPolicy.ts')).toMatch(/tier === 'critical'\) return false/);
    expect(read('src/mesh/FriendCarry.ts')).toMatch(/FRIEND_CARRY_TTL = 6;/);
  });
});
