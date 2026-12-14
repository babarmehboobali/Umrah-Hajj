/**
 * B3.4 task D (device defect (d), Hajj emulator run 2026-12-03, steps.log 13:48-13:57): during Stop All the Advanced
 * Settings switch "Help others' messages travel (community relay)" read ON, was enabled and could be toggled, while
 * the four controls in the volunteer card read OFF and disabled. Nothing was forwarded (0 of 14, 0 of 15), so this was
 * a display defect, but the screen contradicted itself, and the switch's text said "Below 30% battery only SOS is
 * forwarded; below 15% it pauses unless charging", which contradicts the 40 % minimum for all volunteer relaying.
 *
 * Now the same switch in Advanced Settings, the range notice and the Settings status summary show Stop All the way
 * the volunteer card does (OFF, disabled, with the card's "Paused: You stopped all volunteer relaying" note), and their
 * text is the consent screen's truthful Offline community relay text (en, ar, ur). The stale text is shown nowhere.
 */
import * as fs from 'fs';
import * as path from 'path';
import { connectivityStrings } from '@/i18n/connectivityStrings';
import { helpGroupsDisplay } from '@/features/connectivity/volunteerDisplay';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const settings = read('app/(modals)/settings.tsx');
const banner = read('src/components/mesh/RangeNoticeBanner.tsx');
const center = read('src/components/mesh/NetworkCenterCard.tsx');
const hook = read('src/hooks/useVolunteerStopped.ts');

describe('the legacy community relay switch follows Stop All like the volunteer card', () => {
  it.each(['en', 'ar', 'ur'])('%s: under Stop All a saved ON reads OFF, disabled, with the paused note', (lang) => {
    const s = connectivityStrings(lang);
    expect(helpGroupsDisplay(true, true, s)).toEqual({ value: false, disabled: true, note: `${s.volPaused}: ${s.volReason.stopped_by_user}` });
    expect(helpGroupsDisplay(true, false, s)).toEqual({ value: true, disabled: false, note: null });
  });

  it('the Stop All state comes from the ledger and follows its changes', () => {
    expect(hook).toMatch(/volunteerState\(\)\?\.stopped === true/);
    expect(hook).toMatch(/subscribeVolunteer\(/);
  });

  it('B3.4 RC: no duplicate community switch in Advanced; the relay section shows the saved choice and the Stop All status', () => {
    // Owner defect report: preference separate from operational status (was: the Advanced switch read OFF and greyed
    // under Stop All). The station and mailbox sub-options in Advanced show their parent control's status.
    expect(settings).not.toMatch(/label=\{strings\.settingsCommunityRelay\}/);
    expect(settings).toMatch(/const volunteerStopped = useVolunteerStopped\(\);/);
    expect(settings).toMatch(/subOptionStatus\('communityRelay'\)/);
    const sec = fs.readFileSync(path.join(__dirname, '..', 'src/components/mesh/RelayControlsSection.tsx'), 'utf8');
    expect(sec).toMatch(/c === 'communityRelay' \? app\.communityRelayEnabled === true/);
    expect(sec).toMatch(/chip\(status, `relay-status-\$\{c\}`\)/);
  });

  it('the range notice: the four controls and Smart Courier follow Stop All; community relay uses the consent text', () => {
    expect(banner).toMatch(/const volunteerStopped = useVolunteerStopped\(\);/);
    expect(banner).toMatch(/key: 'relay', title: cs\.toggleLabel\.community, desc: cs\.toggleDesc\.community, value: shown\(communityOn\)\.value, disabled: shown\(communityOn\)\.disabled/);
    for (const [k, v] of [['groupRelay', 'groupRelayOn'], ['helpGroups', 'helpGroupsOn'], ['emergency', 'emergencyOn']]) {
      expect([k, banner.includes(`value: shown(${v}).value, disabled: shown(${v}).disabled`)]).toEqual([k, true]);
    }
    expect(banner).toMatch(/key: 'courier'[^\n]*disabled: volunteerStopped \|\| !communityOn/);
  });

  it('the Settings status summary does not call community relay or Smart Courier on during Stop All', () => {
    expect(center).toMatch(/const volunteerStopped = useVolunteerStopped\(\);/);
    expect(center).toMatch(/const communityLive = community && !volunteerStopped;/);
    expect(center).toMatch(/<Switch value=\{opted && communityLive && allowed\} disabled=\{!communityLive \|\| !allowed\}/);
  });

  it('the stale 30 % / 15 % community relay text is shown nowhere', () => {
    for (const [name, src] of [['settings', settings], ['banner', banner], ['center', center]] as const) {
      expect([name, /settingsCommunityRelayDesc/.test(src)]).toEqual([name, false]);
    }
    for (const lang of ['en', 'ar', 'ur']) expect(connectivityStrings(lang).toggleDesc.community).not.toMatch(/30|15|٣٠|۳۰/);
  });
});
