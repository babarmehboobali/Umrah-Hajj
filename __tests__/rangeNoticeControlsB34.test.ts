/**
 * B3.4 (owner decision 2026-12-03, relay consent policy CORRECTED): the one-time range notice shown after the consent
 * screen judged "carrying other people's messages" by the community relay switch alone. With the four independent
 * controls a user can agree to Offline group relay, Internet gateway or Emergency relay with community relay off; the
 * notice then said carrying was off (untrue), and its "Turn all off" left those three controls carrying.
 *
 * Now: the intro says carrying is on when ANY of the four controls is on; each control has its own switch in the
 * notice (so "you can turn it off below" is true); "Turn all off" switches off all four (and applies it to the engine).
 */
import * as fs from 'fs';
import * as path from 'path';
import { anyRelayControlOn, connectivityStrings, rangeNoticeIntroFor } from '@/i18n/connectivityStrings';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const OFF = { groupRelay: false, community: false, helpGroups: false, emergency: false };

describe('range notice: carrying is judged by all four relay controls', () => {
  it('anyRelayControlOn is true when any one of the four controls is on', () => {
    expect(anyRelayControlOn(OFF)).toBe(false);
    for (const k of ['groupRelay', 'community', 'helpGroups', 'emergency'] as const) {
      expect([k, anyRelayControlOn({ ...OFF, [k]: true })]).toEqual([k, true]);
    }
  });

  it.each(['en', 'ar', 'ur'])('%s: Offline group relay alone on: the intro says the user agreed to carry, not that carrying is off', (lang) => {
    const cs = connectivityStrings(lang);
    const intro = rangeNoticeIntroFor(cs, false, anyRelayControlOn({ ...OFF, groupRelay: true }));
    expect(intro).toContain(cs.rangeRelayOn);
    expect(intro).not.toContain(cs.rangeRelayOff);
  });

  const banner = read('src/components/mesh/RangeNoticeBanner.tsx');

  it('the banner computes the intro from the four controls, not the community switch alone', () => {
    expect(banner).toMatch(/const relayOn = anyRelayControlOn\(\{ groupRelay: groupRelayOn, community: communityOn, helpGroups: helpGroupsOn, emergency: emergencyOn \}\);/);
    expect(banner).toMatch(/bridgeLive && !relayOn \? s3\.rangeNoticeIntro : rangeNoticeIntroFor\(cs, bridgeLive, relayOn\)/);
    expect(banner).not.toMatch(/rangeNoticeIntroFor\([^)]*communityOn\)/);
  });

  it('each of the four controls has a switch in the notice (named as in the consent screen)', () => {
    for (const k of ['groupRelay', 'helpGroups', 'emergency']) {
      expect(banner).toContain(`key: '${k}', title: cs.toggleLabel.${k}, desc: cs.toggleDesc.${k}`);
    }
    // B3.4 task D: Offline community relay is named and described as in the consent screen too (the old text said
    // 30 % / 15 %, against the 40 % minimum).
    expect(banner).toMatch(/key: 'relay', title: cs\.toggleLabel\.community, desc: cs\.toggleDesc\.community/);
  });

  it('switching a control on without consent opens the consent screen for that control; with consent it applies at once', () => {
    expect(banner).toMatch(/if \(v && consentAt === null\) return setAskConsent\(k\);/);
    expect(banner).toMatch(/<RelayConsentSheet visible=\{askConsent !== null\} request=\{askConsent \?\? undefined\}/);
    expect(banner).toMatch(/applyVolunteerSettingsToEngine\(\);/);
  });

  it('"Turn all off" switches off every relay control, not only community relay and Smart Courier', () => {
    const body = banner.slice(banner.indexOf('const turnAllOff'), banner.indexOf('const dismiss'));
    for (const call of ['setCourier(false)', 'setBridge(false)', 'setRelay(false)', 'setGroupRelayEnabled(false)', 'setHelpMyGroupsEnabled(false)', 'setEmergencyRelayEnabled(false)', 'applyVolunteerSettingsToEngine()', 'setRangeNoticeSeen(true)']) {
      expect([call, body.includes(call)]).toEqual([call, true]);
    }
  });
});
