/**
 * v11.4.2 (t296u/t297u): Hajj gets the same default choices as RoamMesh.
 * - linked networks ON by default (since 11.4.1, migrated once) and the user's OFF is kept;
 * - joining a group at onboarding is optional ("Skip for now", 26 locales);
 * - the radio runs after onboarding even with no group (relay-only) so the phone extends the mesh; community relay ON;
 * - upgrades keep the user's own choices (relayDefaults.migrateRadioDefault).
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
import { useMeshStore } from '@/store/useMeshStore';
import { useInteropStore } from '@/interop/useInteropStore';
import { usePeopleNearbyStore } from '@/features/nearby/usePeopleNearbyStore';
import { DEFAULT_INTEROP_FLAGS, bitchatActive } from '@/interop/flags';
import { isRelayOnlyGroupId, p2pMeshController, relayOnlyPeerName } from '@/engines/P2PMeshBridge';
import {
  applyRadioDefaultMigration,
  ensureMeshRadio,
  resumeMeshIfArmed,
  setCommunityRelayFromSettings,
  startRelayOnlyRadio,
  stopMeshSession,
  userStartRadio,
  userStopRadio,
} from '@/engines/MeshSession';
import { mergeRadioDefaults, migrateRadioDefault, RADIO_DEFAULT_VERSION, shouldRunRadio } from '@/engines/relayDefaults';
import { shouldRelayForeignChannel } from '@/mesh/RelayPolicy';
import { t } from '@/i18n/translations';
const SUPPORTED_LANGUAGES = ['ar','az','bn','bs','de','en','es','fa','fr','ha','hi','id','kk','ml','ms','ps','ru','sd','so','sq','sw','ta','tr','ur','uz','zh'] as const;

describe('11.4.2 shipped defaults', () => {
  // §99 step 3 (B3.1, addendum §76): community relay is OFF until the user agrees (relayConsentDefault.test.ts).
  test('community relay OFF until consent, radio armed, not user-stopped, marker current for new installs', () => {
    const s = useAppStore.getState();
    expect(s.communityRelayEnabled).toBe(false);
    expect(s.relayConsentAt).toBeNull();
    expect(s.radarArmed).toBe(true);
    expect(s.radioUserStopped).toBe(false);
    expect(s.radioDefaultVersion).toBe(RADIO_DEFAULT_VERSION);
  });

  test('linked networks (master + BitChat) ship OFF until consent (relay audit H2 replaces the v11.4.2 default ON)', () => {
    expect(DEFAULT_INTEROP_FLAGS.enabled).toBe(false);
    expect(bitchatActive(DEFAULT_INTEROP_FLAGS as never)).toBe(false);
    expect(bitchatActive(useInteropStore.getState().flags)).toBe(false);
  });

  test('linked networks: a migrated user who switched OFF stays OFF (merge keeps choice)', () => {
    const merge = (useInteropStore as unknown as { persist: { getOptions: () => { merge: (p: unknown, c: unknown) => { flags: { enabled: boolean } } } } }).persist.getOptions().merge;
    const off = { flags: { ...DEFAULT_INTEROP_FLAGS, enabled: false }, migratedOnByDefault: true };
    expect(merge(off, useInteropStore.getState()).flags.enabled).toBe(false);
  });

  test('relay budgets still apply (battery tiers, photos never hop, switch off = no relay)', () => {
    const on = { communityRelayEnabled: true };
    expect(shouldRelayForeignChannel('chat', { batteryPct: 80, ...on })).toBe(true);
    expect(shouldRelayForeignChannel('chat', { batteryPct: 20, ...on })).toBe(false);
    // B3.4 DF-6 (owner decision 1): 40 % is a hard floor for all relaying, SOS included (was: SOS relayed at 20 %).
    expect(shouldRelayForeignChannel('sos', { batteryPct: 20, ...on })).toBe(false);
    expect(shouldRelayForeignChannel('sos', { batteryPct: 40, ...on })).toBe(true);
    expect(shouldRelayForeignChannel('photo', { batteryPct: 90, ...on })).toBe(false);
    expect(shouldRelayForeignChannel('sos', { batteryPct: 90, communityRelayEnabled: false })).toBe(false);
  });
});

describe('upgrade path keeps the user\'s own choices', () => {
  const base = { radioUserStopped: false, radioDefaultVersion: 0 };
  test('radio was on → stays on', () => {
    expect(migrateRadioDefault({ ...base, radarArmed: true, hasRealGroup: true })).toEqual({ radarArmed: true, radioUserStopped: false, radioDefaultVersion: 1 });
  });
  test('radio off with a group (user pressed Stop in 11.4.1) → stays off and is remembered', () => {
    expect(migrateRadioDefault({ ...base, radarArmed: false, hasRealGroup: true })).toEqual({ radarArmed: false, radioUserStopped: true, radioDefaultVersion: 1 });
  });
  test('radio off and no group (never could choose) → new default ON', () => {
    expect(migrateRadioDefault({ ...base, radarArmed: false, hasRealGroup: false })).toEqual({ radarArmed: true, radioUserStopped: false, radioDefaultVersion: 1 });
  });
  test('already migrated → untouched (a later Stop is never overridden)', () => {
    const st = { radarArmed: false, radioUserStopped: true, radioDefaultVersion: 1 };
    expect(migrateRadioDefault({ ...st, hasRealGroup: false })).toEqual(st);
  });
  test('persist merge: an 11.4.1 store (no marker) keeps its values and is marked pending', () => {
    const cur = { radarArmed: true, radioUserStopped: false, radioDefaultVersion: 1 };
    expect(mergeRadioDefaults({ radarArmed: false }, cur)).toEqual({ radarArmed: false, radioUserStopped: false, radioDefaultVersion: 0 });
    expect(mergeRadioDefaults({ radarArmed: false, radioUserStopped: true, radioDefaultVersion: 1 }, cur)).toEqual({ radarArmed: false, radioUserStopped: true, radioDefaultVersion: 1 });
    expect(mergeRadioDefaults(undefined, cur)).toEqual(cur);
  });
  test('useAppStore merge keeps other settings (e.g. community relay OFF) from an old store', () => {
    const merge = (useAppStore as unknown as { persist: { getOptions: () => { merge: (p: unknown, c: unknown) => Record<string, unknown> } } }).persist.getOptions().merge;
    const out = merge({ communityRelayEnabled: false, radarArmed: false, language: 'ur' }, useAppStore.getState());
    expect(out.communityRelayEnabled).toBe(false);
    expect(out.radarArmed).toBe(false);
    expect(out.language).toBe('ur');
    expect(out.radioDefaultVersion).toBe(0);
  });
  test('shouldRunRadio needs onboarding, armed and no user Stop', () => {
    expect(shouldRunRadio({ onboardingComplete: true, radarArmed: true, radioUserStopped: false })).toBe(true);
    expect(shouldRunRadio({ onboardingComplete: false, radarArmed: true, radioUserStopped: false })).toBe(false);
    expect(shouldRunRadio({ onboardingComplete: true, radarArmed: true, radioUserStopped: true })).toBe(false);
  });
});

describe('relay-only radio (no group)', () => {
  const c = p2pMeshController as unknown as Record<string, any>;
  let startSpy: jest.SpyInstance;
  beforeEach(() => {
    startSpy = jest.spyOn(p2pMeshController, 'start').mockImplementation(async (g: { groupId: string }) => {
      c.group = g;
      c.running = true;
      return true;
    });
    c.running = false;
    c.lastStartIssue = null;
    c.group = null;
    useMeshStore.setState({ group: null, groups: [], activeGroupId: null, meshActive: false } as never);
    // B3.1: these relay-only radio tests run for a user who has agreed to carry (relayConsentAt set).
    useAppStore.setState({ onboardingComplete: true, radarArmed: true, radioUserStopped: false, radioDefaultVersion: 1, communityRelayEnabled: true, relayConsentAt: 1 });
  });
  afterEach(() => {
    startSpy.mockRestore();
    c.running = false;
    c.group = null;
    usePeopleNearbyStore.setState({ visible: true });
  });

  test('ensureMeshRadio starts a throwaway relay-only radio and does not store a group', async () => {
    expect(await ensureMeshRadio()).toBe(true);
    const g = startSpy.mock.calls[0]![0] as { groupId: string };
    expect(isRelayOnlyGroupId(g.groupId)).toBe(true);
    expect(useMeshStore.getState().group).toBeNull();
    expect(useMeshStore.getState().groups).toHaveLength(0);
    expect(p2pMeshController.isRelayOnly()).toBe(true);
  });

  test('cold start on an upgraded install with no group applies the default and starts relaying', async () => {
    useAppStore.setState({ radarArmed: false, radioDefaultVersion: 0 });
    await resumeMeshIfArmed();
    expect(useAppStore.getState().radarArmed).toBe(true);
    expect(useAppStore.getState().radioDefaultVersion).toBe(1);
    expect(startSpy).toHaveBeenCalled();
  });

  test('cold start on an upgraded install that had stopped its group radio stays off', async () => {
    const g = { groupId: 'g1', groupName: 'Fam', groupKeyBase64: 'AAAA' };
    useMeshStore.setState({ group: g, groups: [g] } as never);
    useAppStore.setState({ radarArmed: false, radioDefaultVersion: 0 });
    applyRadioDefaultMigration();
    expect(useAppStore.getState().radioUserStopped).toBe(true);
    await resumeMeshIfArmed();
    expect(startSpy).not.toHaveBeenCalled();
  });

  test('user Stop is remembered; user Start clears it', async () => {
    await ensureMeshRadio();
    userStopRadio();
    expect(useAppStore.getState().radioUserStopped).toBe(true);
    startSpy.mockClear();
    expect(await ensureMeshRadio()).toBe(false);
    expect(startSpy).not.toHaveBeenCalled();
    await userStartRadio();
    expect(useAppStore.getState().radioUserStopped).toBe(false);
    expect(startSpy).toHaveBeenCalled();
  });

  test('not before onboarding', async () => {
    useAppStore.setState({ onboardingComplete: false });
    expect(await ensureMeshRadio()).toBe(false);
    expect(startSpy).not.toHaveBeenCalled();
  });

  test('People nearby starts and keeps a standalone radio with volunteer forwarding off', async () => {
    useAppStore.setState({ communityRelayEnabled: false, relayConsentAt: null });
    usePeopleNearbyStore.setState({ visible: true });
    expect(await userStartRadio()).toBe(true);
    expect(startSpy).toHaveBeenCalledTimes(1);
    const relaySpy = jest.spyOn(p2pMeshController, 'setCommunityRelay').mockImplementation(() => {});
    try {
      await setCommunityRelayFromSettings(false);
      expect(relaySpy).toHaveBeenCalledWith(false, false);
      expect(p2pMeshController.isRunning()).toBe(true);
      expect(useAppStore.getState().communityRelayEnabled).toBe(false);
    } finally {
      relaySpy.mockRestore();
    }
  });

  test('disabling community relay stops the standalone radio when personal discovery is off and there are no friends', async () => {
    usePeopleNearbyStore.setState({ visible: false });
    useAppStore.setState({ communityRelayEnabled: false });
    expect(await ensureMeshRadio()).toBe(false);
    useAppStore.setState({ communityRelayEnabled: true });
    await startRelayOnlyRadio();
    const relaySpy = jest.spyOn(p2pMeshController, 'setCommunityRelay').mockImplementation(() => {});
    const stopSpy = jest.spyOn(p2pMeshController, 'stop').mockImplementation(() => { c.running = false; });
    await setCommunityRelayFromSettings(false);
    expect(stopSpy).toHaveBeenCalled();
    expect(useAppStore.getState().radarArmed).toBe(true); // not a radio Stop
    startSpy.mockClear();
    // B3.2: switching relay back on runs only with the volunteer consent recorded in the ledger.
    await setCommunityRelayFromSettings(true);
    expect(startSpy).not.toHaveBeenCalled();
    const { initVolunteerLedger, resetVolunteerLedgerForTests } = require('@/mesh/relayAccounting/volunteerLedger');
    resetVolunteerLedgerForTests();
    const mem = new Map<string, string>();
    (await initVolunteerLedger({ getItem: async (k: string) => mem.get(k) ?? null, setItem: async (k: string, v: string) => void mem.set(k, v) })).giveConsent();
    await setCommunityRelayFromSettings(true);
    expect(startSpy).toHaveBeenCalled();
    resetVolunteerLedgerForTests();
    stopSpy.mockRestore();
    relaySpy.mockRestore();
  });

  test('relay-only peer name never contains the display name', () => {
    const n = relayOnlyPeerName(4242, () => 0.5);
    expect(n).toMatch(/^r[0-9a-f]{8}#4242$/);
    expect(n).not.toContain(useAppStore.getState().profile.displayName || '@@none@@');
  });

  test('stopMeshSession({disarm:false}) keeps the radio armed', () => {
    stopMeshSession({ disarm: false });
    expect(useAppStore.getState().radarArmed).toBe(true);
  });
});

describe('onboarding "Skip for now" strings in all 26 locales', () => {
  test.each(SUPPORTED_LANGUAGES as readonly string[])('%s', (lang) => {
    const s = t(lang as never);
    expect(s.obSkipGroup.trim().length).toBeGreaterThan(0);
    expect(s.obSkipNote.trim().length).toBeGreaterThan(10);
    expect(s.linkedNetSubtitle).not.toMatch(/off until you turn it on/);
  });
});

describe('t301u: the rites tab covers Hajj and Umrah in all 26 locales', () => {
  const umrahOnly: Record<string, string> = { en: 'Umrah', ur: 'عمرہ', ar: 'المناسك', fr: 'Omra', tr: 'Umre', id: 'Umrah' };
  test.each(SUPPORTED_LANGUAGES as readonly string[])('%s', (lang) => {
    const label = t(lang as never).tabTawaf;
    expect(label.length).toBeGreaterThan(0);
    expect(label.length).toBeLessThanOrEqual(14); // fits the 5-tab bar (label also shrinks to fit)
    if (umrahOnly[lang]) expect(label).not.toBe(umrahOnly[lang]);
  });
  test('English reads "Hajj & Umrah"', () => {
    expect(t('en').tabTawaf).toBe('Hajj & Umrah');
  });
});
