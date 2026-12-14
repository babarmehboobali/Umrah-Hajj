import { recheckDenials } from '@/mesh/radioPermissions';
import { pickHint } from '@/mesh/smartHints';
/**
 * UI_FEATURE_REGISTER item 5 (Hajj): Communication Advisor ported from RoamMesh 5.1 (commEngine / commContext /
 * advisorStrings / AdvisorCard), mapped to Hajj routes and styling, shown on the Network screen and in the Chats pill.
 */
const mockPush = jest.fn();
const mockOpenSettings = jest.fn(async () => undefined);
const mockBridge = {
  isAvailable: () => true,
  getRadioState: jest.fn(async () => ({ bluetoothOn: false, bluetoothPresent: true, locationOn: true, wifiOn: true, sdkInt: 34, manufacturer: 'x' })),
  openBluetoothSettings: jest.fn(async () => true),
  openLocationSettings: jest.fn(async () => false),
};
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: mockBridge }), { virtual: true });
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn() } }), { virtual: true });
jest.mock('@/components/ui/Icon', () => ({ Ionicons: () => null }));
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { lastDeniedPermissions: [] } }));
jest.mock('expo-battery', () => ({
  getBatteryLevelAsync: jest.fn(async () => 0.1),
  getBatteryStateAsync: jest.fn(async () => 1),
  isLowPowerModeEnabledAsync: jest.fn(async () => false),
  BatteryState: { UNKNOWN: 0, UNPLUGGED: 1, CHARGING: 2, FULL: 3 },
}), { virtual: true });
jest.mock('react-native', () => ({
  Platform: { OS: 'android', select: (o: any) => o?.android ?? o?.default },
  StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 },
  Linking: { openSettings: () => mockOpenSettings() },
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
  I18nManager: { isRTL: false },
  PixelRatio: { getFontScale: () => 1 },
  Dimensions: { get: () => ({ width: 360, height: 800 }) },
}));

import * as fs from 'fs';
import * as path from 'path';
import { advise, adviceTarget, groupReach, pillAdvice, reachFromLive, routeFor, survivalMode, type AdviceAction, type AdviceId, type AdvisorInput } from '@/features/comms/commEngine';
import { advisorStrings } from '@/features/comms/advisorStrings';
import { buildAdvisorInput, queuedCount, readDeviceAdvisorState, safe } from '@/features/comms/commContext';
import { SETTINGS_SECTION_IDS } from '@/settings/settingsTree';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const base: AdvisorInput = { bluetoothOn: true, bluetoothPresent: true, locationOn: true, deniedPermissions: [], livePhones: 2, relayEnabled: true, queued: 0, survival: false, batterySaver: true, bridgeEnabled: false, bridgeOnline: false };
const ALL_IDS: AdviceId[] = ['permissions', 'bluetooth_off', 'location_off', 'survival', 'nobody_in_range_queued', 'nobody_in_range', 'bridge_unavailable', 'relay_off', 'all_good'];
const ALL_ACTIONS: Exclude<AdviceAction, 'none'>[] = ['app_settings', 'bluetooth_settings', 'location_settings', 'battery_settings', 'relay_settings', 'bridge_settings'];

describe('commEngine (port) — advisor order and Hajj battery rule', () => {
  it('orders blockers first and says all good only when nothing is wrong', () => {
    expect(advise(base)).toEqual([{ id: 'all_good', severity: 'ok', action: 'none' }]);
    const all = advise({ ...base, deniedPermissions: ['BLUETOOTH_SCAN', 'NEARBY_WIFI_DEVICES'], bluetoothOn: false, locationOn: false, survival: true, batterySaver: false, livePhones: 0, queued: 3, relayEnabled: false });
    expect(all.map((a) => a.id)).toEqual(['permissions', 'bluetooth_off', 'location_off', 'survival', 'nobody_in_range_queued', 'relay_off']);
    expect(all[0]!.count).toBe(2);
    expect(all[4]!.count).toBe(3);
    expect(advise({ ...base, livePhones: 0 }).map((a) => a.id)).toEqual(['nobody_in_range']);
    // No Bluetooth hardware: never nag about turning it on.
    expect(advise({ ...base, bluetoothOn: false, bluetoothPresent: false }).map((a) => a.id)).toEqual(['all_good']);
    // Unknown radio state (null) raises nothing.
    expect(advise({ ...base, bluetoothOn: null, locationOn: null }).map((a) => a.id)).toEqual(['all_good']);
  });

  it('counts only radio denials while preserving optional permissions for Settings recovery', async () => {
    const denied = ['RECORD_AUDIO', 'POST_NOTIFICATIONS', 'CAMERA'];
    expect(advise({ ...base, deniedPermissions: denied }).some(a => a.id === 'permissions')).toBe(false);
    expect(pickHint({ deniedPermissions: denied })).toBeNull();
    const mixed = [...denied, 'android.permission.BLUETOOTH_SCAN'];
    expect(advise({ ...base, deniedPermissions: mixed })[0]).toMatchObject({ id: 'permissions', count: 1 });
    expect(await recheckDenials(mixed, async name => {
      if (name === 'CAMERA') throw Error('unavailable');
      return name === 'RECORD_AUDIO';
    })).toEqual(['POST_NOTIFICATIONS', 'CAMERA', 'android.permission.BLUETOOTH_SCAN']);
  });

  it('critical battery points to the mesh battery saver, and stays quiet when that saver is already on', () => {
    expect(advise({ ...base, survival: true, batterySaver: false })[0]).toEqual({ id: 'survival', severity: 'warning', action: 'battery_settings' });
    expect(advise({ ...base, survival: true, batterySaver: true }).map((a) => a.id)).toEqual(['all_good']);
  });

  it('survival / reach / route helpers behave like RoamMesh', () => {
    expect(survivalMode({ batteryPct: 14, powerSaver: false, charging: false })).toBe(true);
    expect(survivalMode({ batteryPct: 16, powerSaver: false, charging: false })).toBe(false);
    expect(survivalMode({ batteryPct: 18, powerSaver: true, charging: false })).toBe(true);
    expect(survivalMode({ batteryPct: 5, powerSaver: false, charging: true })).toBe(false);
    expect(survivalMode({ batteryPct: null, powerSaver: true, charging: false })).toBe(false);
    expect(reachFromLive({ online: true, reach: 'relay', transport: 'internet' })).toBe('internet');
    expect(reachFromLive({ online: false, reach: 'direct' })).toBe('offline');
    expect(routeFor({ reach: 'relay', bridgeUsable: true })).toBe('mesh');
    expect(routeFor({ reach: 'offline', bridgeUsable: false })).toBe('queue');
    const now = 1_000_000;
    expect(groupReach([{ memberId: 2, lastHeardMs: now - 1000, hops: 3 }, { memberId: 3, lastHeardMs: now - 500, hops: 1 }], 1, now)).toBe('direct');
    expect(groupReach([{ memberId: 2, lastHeardMs: now - 60_000, hops: 1 }], 1, now)).toBe('offline');
  });

  it('the pill shows only the first blocker or warning', () => {
    expect(pillAdvice(advise(base))).toBeNull();
    expect(pillAdvice(advise({ ...base, livePhones: 0 }))).toBeNull(); // info only: the pill already says nobody is in range
    expect(pillAdvice(advise({ ...base, bluetoothOn: false }))?.id).toBe('bluetooth_off');
  });
});

describe('Hajj routes for each action (no RoamMesh screens)', () => {
  it('maps to Hajj Settings sections that exist and hold the right control', () => {
    expect(adviceTarget('battery_settings')).toEqual({ kind: 'route', pathname: '/(modals)/settings', params: { section: 'battery' } });
    expect(adviceTarget('relay_settings')).toEqual({ kind: 'route', pathname: '/(modals)/settings', params: { section: 'connections' } });
    expect(adviceTarget('app_settings')).toEqual({ kind: 'system', screen: 'app' });
    expect(adviceTarget('none')).toEqual({ kind: 'none' });
    expect(SETTINGS_SECTION_IDS).toEqual(expect.arrayContaining(['battery', 'connections']));
    const settings = read('app/(modals)/settings.tsx');
    const block = (from: string, to: string) => settings.slice(settings.indexOf(`sec === '${from}'`), settings.indexOf(`sec === '${to}'`));
    // B3.4 RC: the community relay control is in the one relay section at the top of Connections & mesh.
    expect(block('connections', 'notifications')).toContain('<RelayControlsSection');
    expect(block('battery', 'storage')).toContain('batterySaverLabel');
    const code = read('src/components/mesh/AdvisorCard.tsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/hypermesh|RoamMesh|MeshDrop|MeshGuardian/); // provenance comments aside, no RoamMesh screen or brand
  });

  it('runAdviceAction opens Hajj Settings sections or the system screens (falling back to app settings)', async () => {
    const { runAdviceAction } = require('@/components/mesh/AdvisorCard') as typeof import('@/components/mesh/AdvisorCard');
    runAdviceAction('battery_settings');
    runAdviceAction('relay_settings');
    expect(mockPush.mock.calls).toEqual([
      [{ pathname: '/(modals)/settings', params: { section: 'battery' } }],
      [{ pathname: '/(modals)/settings', params: { section: 'connections' } }],
    ]);
    runAdviceAction('bluetooth_settings');
    runAdviceAction('location_settings'); // native returns false -> app settings
    runAdviceAction('none');
    await new Promise((r) => setImmediate(r));
    expect(mockBridge.openBluetoothSettings).toHaveBeenCalledTimes(1);
    expect(mockBridge.openLocationSettings).toHaveBeenCalledTimes(1);
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
    runAdviceAction('app_settings');
    expect(mockOpenSettings).toHaveBeenCalledTimes(2);
  });
});

describe('advisor strings en/ar/ur', () => {
  it('every advice and action has a title, body and label in en, ar and ur; other languages fall back to English', () => {
    for (const lang of ['en', 'ar', 'ur']) {
      const s = advisorStrings(lang);
      expect(s.title.length).toBeGreaterThan(3);
      for (const id of ALL_IDS) {
        expect(s.items[id].title.length).toBeGreaterThan(3);
        expect(s.items[id].body(2).length).toBeGreaterThan(10);
      }
      for (const a of ALL_ACTIONS) expect(s.actions[a].length).toBeGreaterThan(3);
      const all = JSON.stringify(s) + ALL_IDS.map((id) => s.items[id].body(1)).join(' ');
      expect(all).not.toMatch(/RoamMesh|MeshDrop|bulk media/i);
    }
    expect(advisorStrings('ar').items.bluetooth_off.title).toMatch(/[؀-ۿ]/);
    expect(advisorStrings('ur').actions.battery_settings).toMatch(/[؀-ۿ]/);
    expect(advisorStrings('fr')).toBe(advisorStrings('en'));
    expect(advisorStrings('en').items.nobody_in_range_queued.body(1)).toContain('1 message is');
    expect(advisorStrings('en').items.permissions.body(3)).toContain('3 permissions are');
  });
});

describe('commContext (port): neutral fallbacks', () => {
  it('safe() never throws and times out to the fallback', async () => {
    expect(await safe(() => { throw new Error('x'); }, 7)).toBe(7);
    expect(await safe(() => Promise.reject(new Error('x')), 8)).toBe(8);
    expect(await safe(() => new Promise<number>(() => undefined), 9, 20)).toBe(9);
    expect(await safe(async () => 1, 0)).toBe(1);
  });

  it('reads radio and battery into an advisor input', async () => {
    const dev = await readDeviceAdvisorState();
    expect(dev).toMatchObject({ batteryPct: 10, powerSaver: false, charging: false });
    const input = buildAdvisorInput(dev, { deniedPermissions: [], livePhones: 0, relayEnabled: true, batterySaver: false, queued: queuedCount([{ ch: 'chat' }, { ch: 'ping' }], { a: 1 }) });
    expect(input.queued).toBe(2);
    expect(advise(input).map((a) => a.id)).toEqual(['bluetooth_off', 'survival', 'nobody_in_range_queued']);
    expect(buildAdvisorInput({ radio: null, batteryPct: null, powerSaver: false, charging: false }, { deniedPermissions: [], livePhones: 1, relayEnabled: true, batterySaver: true, queued: 0 })).toMatchObject({ bluetoothOn: null, locationOn: null, survival: false });
  });
});

describe('wiring and styling', () => {
  it('the Network screen shows the advisor card from live state', () => {
    const scr = read('app/(modals)/connection-status.tsx');
    expect(scr).toContain('const advice = useCommAdvice();');
    expect(scr).toContain('<AdvisorCard advice={advice} language={language} onDismiss='); // round 2: relay tip can be closed
  });

  it('the Chats mesh pill surfaces the top blocker/warning, mirrors for RTL and keeps its route', () => {
    const chat = read('app/(tabs)/chat.tsx');
    expect(chat).toContain('pillAdvice(useCommAdvice())');
    expect(chat).toContain('testID="meshPillAdvice"');
    // QA 2026-12-01: the pill may also switch to its stacked (large font) shape.
    expect(chat).toContain('style={[styles.meshPill, rowDir, rtl && styles.meshPillRtl');
    expect(chat).toMatch(/testID="meshPill"[\s\S]{0,200}router\.push\('\/\(modals\)\/connection-status'\)/);
  });

  it('the card uses Hajj palette tokens only, RTL direction, a11y and testIDs', () => {
    const card = read('src/components/mesh/AdvisorCard.tsx');
    expect(card).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba\(/);
    expect(card).toContain('usePlatinum()');
    expect(card).toContain('flexDirection: row');
    expect(card).toContain('textAlign: align');
    expect(card).toContain('testID="comm-advisor"');
    expect(card).toContain('testID={`advice-action-${a.id}`}');
    expect(card).toContain('accessibilityLabel={s.actions[a.action]}');
    expect((card.match(/allowFontScaling/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
});
