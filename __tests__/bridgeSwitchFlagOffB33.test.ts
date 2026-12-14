/**
 * B3.3 item 15: in the flag-off (release) build the bridge cannot run, so the Settings internet-bridge switch shows
 * 'Not available in this build' (en/ar/ur), off and not switchable, instead of the stored preference. The stored
 * preference is kept unchanged for a build that may run the bridge.
 */
import * as fs from 'fs';
import * as path from 'path';
import { bridgeSwitchDisplay } from '@/features/connectivity/volunteerDisplay';
import { connectivityStrings } from '@/i18n/connectivityStrings';

describe('B3.3 item 15: internet-bridge switch in a build without the bridge', () => {
  it('not permitted: off, disabled, with the note, whatever was stored', () => {
    for (const lang of ['en', 'ar', 'ur']) {
      const s = connectivityStrings(lang);
      expect(bridgeSwitchDisplay(true, false, s)).toEqual({ value: false, disabled: true, note: s.bridgeNotInBuild });
      expect(bridgeSwitchDisplay(false, false, s)).toEqual({ value: false, disabled: true, note: s.bridgeNotInBuild });
    }
    // B3.4 UI3: the note now says why (the release security hold) in plain words, and that the choice is saved.
    expect(connectivityStrings('en').bridgeNotInBuild).toBe('Not running in this version: internet relaying is switched off until per-phone security keys are in service. Your choice is saved.');
    expect(connectivityStrings('ar').bridgeNotInBuild).not.toBe(connectivityStrings('en').bridgeNotInBuild);
    expect(connectivityStrings('ur').bridgeNotInBuild).not.toBe(connectivityStrings('en').bridgeNotInBuild);
  });

  it('permitted (QA bridge build): the stored preference, switchable', () => {
    const s = connectivityStrings('en');
    expect(bridgeSwitchDisplay(true, true, s)).toEqual({ value: true, disabled: false, note: null });
    expect(bridgeSwitchDisplay(false, true, s)).toEqual({ value: false, disabled: false, note: null });
  });

  it('B3.4 RC: the switch is in the relay section, saveable under the hold, with a Temporarily unavailable status and the plain reason', () => {
    // Owner defect report RELAY_CONTROLS_DEFECT_REPORT_2026-12-03: under the hold the control stays visible and its
    // preference can be saved, but it cannot operate (was: off and greyed with 'Not available in this build').
    const src = fs.readFileSync(path.join(__dirname, '../src/components/mesh/RelayControlsSection.tsx'), 'utf8');
    expect(src).toMatch(/const securityHold = !meshInternetBridgePermitted\(\);/);
    expect(src).toMatch(/personalInternetStatus\(\{ switchOn: personalOn, securityHold, online \}\)/);
    expect(src).toMatch(/testID="relay-switch-personalInternet"\s+value=\{personalOn\}/);
    expect(src).toMatch(/testID="relay-hold-personalInternet"/);
    expect(src).toMatch(/\{personalOn \? \(/);
    const settings = fs.readFileSync(path.join(__dirname, '../app/(modals)/settings.tsx'), 'utf8');
    expect(settings).not.toMatch(/testID="settings-bridge-not-in-build"/);
  });
});
