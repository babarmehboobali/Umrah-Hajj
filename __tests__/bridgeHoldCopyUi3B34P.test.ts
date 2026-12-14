/**
 * B3.4 part 2, UI3 (owner phone finding U2; RELAY_CONTROLS_DEFECT_REPORT; INTERNET_BRIDGE_ENABLEMENT): where the release
 * security hold (INTERNET_BRIDGE_SECURITY_HOLD, unchanged) blocks the internet bridge, the screens say why in plain words
 * instead of only 'Not available in this build' / 'not set up in this build', and the saved Internet gateway choice no
 * longer reads as running next to 'Internet bridge Off':
 * - Radio diagnostics: 'Internet bridge: switched off in this version until per-phone security keys are in service' (all
 *   26 locales);
 * - the 'Switched on: …' line marks the Internet gateway as saved but not running in this version;
 * - the switch note (bridgeNotInBuild) explains the hold and says the choice is saved.
 * Part 1 already gave the relay section and Range features their statuses (Temporarily unavailable + holdExplain).
 */
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
import * as fs from 'fs';
import * as path from 'path';
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';
import { connectivityStrings, controlsOnLine } from '@/i18n/connectivityStrings';
import { bridgeStatusLabel } from '@/features/connectivity/bridgeStatusLabel';
import { INTERNET_BRIDGE_SECURITY_HOLD, meshInternetBridgePermitted } from '@/config/bridge';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('UI3: radio diagnostics names the security hold in plain words', () => {
  it('the hold is still on and the release build may not run the bridge', () => {
    expect(INTERNET_BRIDGE_SECURITY_HOLD).toBe(true);
    expect(meshInternetBridgePermitted()).toBe(false);
  });

  it('under the hold every status reads as the plain explanation (never "not set up in this build")', () => {
    const s = t('en');
    for (const st of ['not_configured', 'off', 'no_internet', 'online', 'connecting', undefined] as const) {
      const label = bridgeStatusLabel(st ?? null, false, s);
      expect(label).toBe(s.bridgeStatusSecurityHold);
      expect(label).toContain('security keys');
      expect(label).not.toContain('not set up');
    }
  });

  it('without the hold (a QA build) the real bridge status is shown as before', () => {
    const s = t('en');
    expect(bridgeStatusLabel('not_configured', true, s)).toBe(s.bridgeStatusNotConfigured);
    expect(bridgeStatusLabel('online', true, s)).toBe(s.bridgeStatusOnline);
    expect(bridgeStatusLabel('paused_battery', true, s)).toBe(s.bridgeStatusPausedBattery);
    expect(bridgeStatusLabel(null, true, s)).toBe(s.bridgeStatusOff);
  });

  it('every locale has the explanation, translated (not an English copy)', () => {
    const en = t('en').bridgeStatusSecurityHold;
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const v = t(lang).bridgeStatusSecurityHold;
      expect([lang, typeof v === 'string' && v.trim().length > 10]).toEqual([lang, true]);
      if (lang !== 'en') expect([lang, v === en]).toEqual([lang, false]);
    }
  });

  it('the diagnostics screen uses the helper with the build permission', () => {
    const diag = read('app/(modals)/radio-diagnostics.tsx');
    expect(diag).toMatch(/bridgeStatusLabel\(bridgeStats\?\.status \?\? null, meshInternetBridgePermitted\(\), strings\)/);
  });
});

describe('UI3: the saved Internet gateway choice does not contradict "Internet bridge Off"', () => {
  for (const lang of ['en', 'ar', 'ur']) {
    it(`${lang}: 'Switched on' marks the gateway as saved but not running in this version under the hold`, () => {
      const s = connectivityStrings(lang);
      const on = { groupRelay: true, community: false, helpGroups: true, emergency: false };
      const held = controlsOnLine(s, on, { gatewayHeld: true });
      expect(held).toContain(`${s.toggleLabel.helpGroups}${s.volGatewayHeld}`);
      expect(held).toContain(s.toggleLabel.groupRelay);
      // Without the hold (or with the gateway off) the line is as before.
      expect(controlsOnLine(s, on, { gatewayHeld: false })).toBe(controlsOnLine(s, on));
      expect(controlsOnLine(s, { ...on, helpGroups: false }, { gatewayHeld: true })).not.toContain(s.volGatewayHeld);
    });

    it(`${lang}: the switch note explains the hold and that the choice is saved`, () => {
      const s = connectivityStrings(lang);
      expect(s.bridgeNotInBuild).not.toMatch(/^Not available in this build$|^غير متاح في هذا الإصدار$|^اس بلڈ میں دستیاب نہیں$/);
      expect(s.bridgeNotInBuild.length).toBeGreaterThan(40);
    });
  }

  it('the English texts say why in plain words', () => {
    const s = connectivityStrings('en');
    expect(s.bridgeNotInBuild).toContain('per-phone security keys');
    expect(s.volGatewayHeld).toContain('not running in this version');
  });

  it('the volunteer card passes the hold to the line', () => {
    const card = read('src/components/mesh/VolunteerRelayCard.tsx');
    expect(card).toMatch(/controlsOnLine\(s, \{ groupRelay, community, helpGroups, emergency \}, \{ gatewayHeld: !meshInternetBridgePermitted\(\) \}\)/);
  });
});
