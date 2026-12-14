/**
 * Stage 1 round 2 (device): the chats mesh pill (and the People tab line) still read "Messages send when a phone is
 * nearby" while the internet bridge was delivering the messages with no phone in range. When the bridge is online
 * (a working WebSocket or a recent success, see bridgeStatusFreshness.test.ts) the line now says so; otherwise the old
 * text stays (it is true without the bridge, and release builds hold the bridge).
 */
import * as fs from 'fs';
import * as path from 'path';
import { noPhonesNearbyLine } from '@/features/status/bridgeChipStatus';

const OLD = 'Messages send when a phone is nearby';

describe('mesh pill: honest when the internet bridge delivers', () => {
  it('bridge online: names the bridge (en/ar/ur written out, others English)', () => {
    expect(noPhonesNearbyLine(OLD, 'online', 'en')).toBe('No phones nearby · Messages go over the internet bridge');
    expect(noPhonesNearbyLine(OLD, 'online', 'ar')).toBe('لا توجد هواتف قريبة · تُرسل الرسائل عبر جسر الإنترنت');
    expect(noPhonesNearbyLine(OLD, 'online', 'ur')).toBe('قریب کوئی فون نہیں · پیغامات انٹرنیٹ برج سے جا رہے ہیں');
    for (const l of ['ar', 'ur']) expect(noPhonesNearbyLine(OLD, 'online', l)).not.toMatch(/[A-Za-z]/);
    expect(noPhonesNearbyLine(OLD, 'online', 'fr')).toBe(noPhonesNearbyLine(OLD, 'online', 'en'));
  });

  it('any other bridge state keeps the existing line', () => {
    for (const st of ['connecting', 'no_internet', 'off', 'not_configured', 'paused_battery', 'paused_data', 'needs_upgrade', null, undefined] as const) {
      expect(noPhonesNearbyLine(OLD, st, 'en')).toBe(OLD);
    }
  });

  it('the chats pill and the People tab use it with the live bridge status', () => {
    for (const f of ['app/(tabs)/chat.tsx', 'app/(tabs)/people.tsx']) {
      const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      expect(src).toMatch(/noPhonesNearbyLine\(strings\.chatsNoPhonesInRange, bridgeStatus, language\)/);
      expect(src).toMatch(/useMeshLinkStore\(\(s\) => s\.bridgeStats\?\.status/);
    }
  });
});
