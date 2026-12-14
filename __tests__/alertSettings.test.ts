/**
 * v11.5.0 Settings → Alerts: Vibration / Sound / Nearby-person alerts / Message notifications / Quiet hours.
 * SOS is never switchable: it vibrates even with Vibration off and during quiet hours (owner's rule t351u).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as ExpoHaptics from 'expo-haptics';
import { Vibration as RNVibration } from 'react-native';
import { ALERT_DEFAULTS, alertPolicy, channelFor, formatMinuteOfDay, inQuietHours, SOS_POLICY } from '../src/settings/alertPrefs';
import * as Haptics from '../src/utils/haptics';
import { useAppStore } from '../src/store/useAppStore';

const rnVib = RNVibration as unknown as { vibrate: jest.Mock; cancel?: jest.Mock };
const at = (h: number, m = 0) => new Date(2026, 10, 25, h, m);

beforeEach(() => {
  jest.clearAllMocks();
  rnVib.cancel = jest.fn();
  Haptics.__resetHapticsForTests();
  useAppStore.setState({ ...ALERT_DEFAULTS });
});

describe('alertPolicy (pure)', () => {
  it('defaults: everything on, quiet hours off', () => {
    expect(alertPolicy({})).toEqual({ vibrate: true, sound: true, presence: true, messages: true, inQuietHours: false });
    expect(alertPolicy(ALERT_DEFAULTS, at(23))).toEqual({ vibrate: true, sound: true, presence: true, messages: true, inQuietHours: false });
  });
  it('each switch turns only its own thing off', () => {
    expect(alertPolicy({ vibrationEnabled: false }).vibrate).toBe(false);
    expect(alertPolicy({ vibrationEnabled: false }).sound).toBe(true);
    expect(alertPolicy({ soundEnabled: false }).sound).toBe(false);
    expect(alertPolicy({ presenceAlertsEnabled: false }).presence).toBe(false);
    expect(alertPolicy({ messageNotificationsEnabled: false }).messages).toBe(false);
  });
  it('quiet hours cross midnight (22:00 → 06:00) and silence vibration, sound and presence, not message delivery', () => {
    const p = { ...ALERT_DEFAULTS, quietHoursEnabled: true };
    expect(inQuietHours(p, at(21, 59))).toBe(false);
    expect(inQuietHours(p, at(22, 0))).toBe(true);
    expect(inQuietHours(p, at(3))).toBe(true);
    expect(inQuietHours(p, at(6, 0))).toBe(false);
    expect(alertPolicy(p, at(23))).toEqual({ vibrate: false, sound: false, presence: false, messages: true, inQuietHours: true });
    expect(inQuietHours({ quietHoursEnabled: true, quietHoursStartMin: 13 * 60, quietHoursEndMin: 14 * 60 }, at(13, 30))).toBe(true);
    expect(inQuietHours({ quietHoursEnabled: true, quietHoursStartMin: 600, quietHoursEndMin: 600 }, at(10))).toBe(false);
  });
  it('SOS policy is constant and its channel is always the full SOS channel', () => {
    expect(SOS_POLICY).toEqual({ vibrate: true, sound: true });
    expect(channelFor('sos', { vibrate: false, sound: false })).toBe('sos');
    expect(channelFor('messages', { vibrate: true, sound: true })).toBe('messages');
    expect(channelFor('messages', { vibrate: false, sound: true })).toBe('messages_novib');
    expect(channelFor('voice', { vibrate: true, sound: false })).toBe('voice_nosound');
    expect(channelFor('voice', { vibrate: false, sound: false })).toBe('voice_silent');
  });
  it('formats times', () => {
    expect(formatMinuteOfDay(22 * 60)).toBe('22:00');
    expect(formatMinuteOfDay(-30)).toBe('23:30');
  });
});

describe('store: alert settings are persisted', () => {
  it('partialize keeps every alert key; setAlertPrefs clamps times', () => {
    useAppStore.getState().setAlertPrefs({ vibrationEnabled: false, quietHoursEnabled: true, quietHoursStartMin: 1440 + 30 });
    const s = useAppStore.getState();
    expect(s.vibrationEnabled).toBe(false);
    expect(s.quietHoursStartMin).toBe(30);
    const persisted = (useAppStore as unknown as { persist: { getOptions: () => { partialize: (x: unknown) => Record<string, unknown> } } })
      .persist.getOptions().partialize(s);
    for (const k of Object.keys(ALERT_DEFAULTS)) expect(persisted).toHaveProperty(k);
    expect(persisted).not.toHaveProperty('sosVibrationEnabled');
  });
});

describe('haptics wrapper respects Vibration; SOS always vibrates', () => {
  it('Vibration ON: taps buzz', async () => {
    await Haptics.selectionAsync();
    Haptics.Vibration.vibrate(45);
    expect(ExpoHaptics.selectionAsync).toHaveBeenCalledTimes(1);
    expect(rnVib.vibrate).toHaveBeenCalledTimes(1);
  });
  it('Vibration OFF: no tap, no alert buzz, no ring vibration', async () => {
    useAppStore.getState().setAlertPrefs({ vibrationEnabled: false });
    await Haptics.selectionAsync();
    await Haptics.impactAsync();
    await Haptics.notificationAsync();
    Haptics.Vibration.vibrate([0, 700, 900], true);
    expect(ExpoHaptics.selectionAsync).not.toHaveBeenCalled();
    expect(ExpoHaptics.impactAsync).not.toHaveBeenCalled();
    expect(ExpoHaptics.notificationAsync).not.toHaveBeenCalled();
    expect(rnVib.vibrate).not.toHaveBeenCalled();
  });
  it('SOS still vibrates when Vibration is OFF', async () => {
    useAppStore.getState().setAlertPrefs({ vibrationEnabled: false, soundEnabled: false });
    await Haptics.sosAlertAsync();
    Haptics.Vibration.vibrateSos([0, 700, 300, 700], true);
    expect(ExpoHaptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(rnVib.vibrate).toHaveBeenCalledWith([0, 700, 300, 700], true);
  });
  it('SOS still vibrates during quiet hours (non-SOS does not)', async () => {
    const now = new Date();
    const m = now.getHours() * 60 + now.getMinutes();
    useAppStore.getState().setAlertPrefs({ quietHoursEnabled: true, quietHoursStartMin: m - 60, quietHoursEndMin: m + 60 });
    expect(Haptics.vibrationAllowed()).toBe(false);
    Haptics.Vibration.vibrate(45);
    expect(rnVib.vibrate).not.toHaveBeenCalled();
    Haptics.Vibration.vibrateSos([0, 600], true);
    await Haptics.sosAlertAsync();
    expect(rnVib.vibrate).toHaveBeenCalledTimes(1);
    expect(ExpoHaptics.notificationAsync).toHaveBeenCalledTimes(1);
  });
  it('a repeating SOS pattern stops by itself (never endless)', () => {
    jest.useFakeTimers();
    Haptics.Vibration.vibrateSos([0, 600], true);
    jest.advanceTimersByTime(Haptics.SOS_VIBRATION_MAX_MS + 1);
    expect(rnVib.cancel).toHaveBeenCalled();
    jest.useRealTimers();
  });
  it('radio-driven alerts are rate-limited: a burst gives ONE buzz', async () => {
    for (let i = 0; i < 20; i++) await Haptics.notificationAsync();
    expect(ExpoHaptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.takeAlertSlot(Date.now() + Haptics.ALERT_GAP_MS + 1)).toBe(true);
  });
});

describe('source guards: every vibration goes through the wrapper; no per-beacon buzz', () => {
  const root = path.join(__dirname, '..');
  const walk = (d: string): string[] =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = [...walk(path.join(root, 'src')), ...walk(path.join(root, 'app'))].filter((f) => /\.tsx?$/.test(f) && !f.endsWith(path.join('utils', 'haptics.ts')));
  it('nothing imports expo-haptics or react-native Vibration directly', () => {
    const bad = files.filter((f) => {
      const s = fs.readFileSync(f, 'utf8');
      return /from 'expo-haptics'/.test(s) || /import \{[^}]*\bVibration\b[^}]*\} from 'react-native'/.test(s);
    });
    expect(bad.map((f) => path.relative(root, f))).toEqual([]);
  });
  it('beacon handlers buzz only on the transition into SOS / separated', () => {
    const s = fs.readFileSync(path.join(root, 'src/engines/P2PMeshBridge.ts'), 'utf8');
    expect(s).not.toMatch(/if \(updated\.isSos \|\| updated\.isStillnessAlert\) void Haptics/);
    expect(s).toMatch(/&& !wasAlarm\) void Haptics\.sosAlertAsync\(\)/);
    expect(s).toMatch(/existing\?\.alarmState !== 'separated'/);
  });
  it('Settings has the Alerts section and no SOS off switch', () => {
    const s = fs.readFileSync(path.join(root, 'src/settings/AlertsSettings.tsx'), 'utf8');
    for (const k of ['vibrationEnabled', 'soundEnabled', 'presenceAlertsEnabled', 'messageNotificationsEnabled', 'quietHoursEnabled']) expect(s).toContain(`'${k}'`);
    expect(s).not.toMatch(/sos\w*Enabled/i);
    expect(fs.readFileSync(path.join(root, 'app/(modals)/settings.tsx'), 'utf8')).toContain('<AlertsSettings />');
  });
});
