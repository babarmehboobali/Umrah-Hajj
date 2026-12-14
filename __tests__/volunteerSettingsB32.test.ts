/**
 * B3.2 Settings: actual volunteer data use from the ledger (today's metered, unmetered, remaining, paused reason),
 * adjustable limits with the owner's defaults among the choices, an immediate Stop All, every feature individually
 * configurable and effective immediately.
 */
import * as fs from 'fs';
import * as path from 'path';
import { formatBytes, volunteerLines, METERED_CHOICES_MB, UNMETERED_CHOICES_MB, BATTERY_CHOICES_PCT, SOS_CHOICES_MB } from '@/features/connectivity/volunteerDisplay';
import { connectivityStrings } from '@/i18n/connectivityStrings';
import { RelayAccounting, MB } from '@/mesh/relayAccounting/relayAccounting';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const en = connectivityStrings('en');

function ledger() {
  const m = new Map<string, string>();
  return new RelayAccounting({ storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, consentVersion: 'v1', limits: { sosMeteredDailyBytes: 5 * MB }, dayKeyOf: () => '2026-12-02' });
}

describe('B3.2 volunteer usage display', () => {
  it('formats decimal units', () => {
    expect(formatBytes(0)).toBe('0 KB');
    expect(formatBytes(1500)).toBe('2 KB');
    expect(formatBytes(2_500_000)).toBe('2.5 MB');
    expect(formatBytes(100 * MB)).toBe('100 MB');
    expect(formatBytes(1_200_000_000)).toBe('1.2 GB');
  });

  it('shows used, limit, remaining and the paused reason from the ledger', () => {
    const l = ledger();
    let lines = volunteerLines(l.state(), en);
    expect(lines.active).toBe(false);
    expect(lines.status).toContain(en.volReason.no_consent);
    l.giveConsent();
    l.setEnvironment({ netClass: 'cellular', batteryPct: 80, charging: false });
    l.record(40 * MB, 'up', 'cellular', 'volunteer');
    l.record(3 * MB, 'down', 'unmetered_wifi', 'volunteer');
    lines = volunteerLines(l.state(), en);
    expect(lines.active).toBe(true);
    expect(lines.status).toBe(en.volActive);
    // B3.4 UI1: each amount is wrapped in invisible bidi isolation marks (FSI ... PDI) for right-to-left languages.
    const iso = (a: string) => `\u2068${a}\u2069`;
    expect(lines.metered).toBe(`${iso('40 MB')} of ${iso('100 MB')}`);
    expect(lines.meteredRemaining).toBe(`${iso('60 MB')} left today`);
    expect(lines.unmetered).toBe(`${iso('3.0 MB')} (no daily limit)`);
    expect(lines.sos).toBe(`${iso('0 KB')} of ${iso('5.0 MB')}`);
    l.record(60 * MB, 'down', 'cellular', 'volunteer');
    expect(volunteerLines(l.state(), en).status).toContain(en.volReason.allowance_exhausted);
    l.stopAll();
    const st = volunteerLines(l.state(), en);
    expect(st.stopped).toBe(true);
    expect(st.status).toContain(en.volReason.stopped_by_user);
  });

  it('before the ledger loads it says so', () => {
    expect(volunteerLines(null, en).status).toContain(en.volReason.ledger_not_ready);
  });

  it('limit choices include the owner defaults', () => {
    expect(METERED_CHOICES_MB).toContain(100);
    expect(UNMETERED_CHOICES_MB).toContain(null);
    expect(BATTERY_CHOICES_PCT).toContain(40);
    expect(SOS_CHOICES_MB).toContain(5);
  });

  it('every reason and card text exists in en, ar and ur', () => {
    for (const l of ['ar', 'ur']) {
      const s = connectivityStrings(l);
      for (const k of Object.keys(en.volReason) as (keyof typeof en.volReason)[]) expect([l, k, s.volReason[k].length > 0]).toEqual([l, k, true]);
      for (const k of Object.keys(en.toggleLabel) as (keyof typeof en.toggleLabel)[]) {
        expect([l, k, s.toggleLabel[k] !== en.toggleLabel[k] || /BitChat|Nostr/.test(s.toggleLabel[k])]).toEqual([l, k, true]);
        expect([l, k, s.toggleDesc[k] !== en.toggleDesc[k]]).toEqual([l, k, true]);
      }
      for (const k of ['consentTitle', 'consentIntro', 'consentAgree', 'consentNotNow', 'volTitle', 'volStopAll', 'volStopAllConfirm', 'volResume', 'volWithdraw', 'volLimits'] as const) {
        expect([l, k, s[k] !== en[k] && s[k].length > 0]).toEqual([l, k, true]);
      }
      expect(s.consentDisclosures).toHaveLength(en.consentDisclosures.length);
    }
  });

  it('the disclosures cover community forwarding, battery, storage and mobile-data charges', () => {
    const all = en.consentDisclosures.join(' ');
    expect(all).toMatch(/Community forwarding/);
    expect(all).toMatch(/Battery/);
    expect(all).toMatch(/Storage/);
    expect(all).toMatch(/may charge for mobile data/);
    expect(all).toMatch(/100 MB/);
    expect(all).toMatch(/40 %/);
    expect(all).toMatch(/never turns Bluetooth or Wi-Fi on/);
  });
});

describe('B3.2 Settings card wiring', () => {
  const card = read('src/components/mesh/VolunteerRelayCard.tsx');
  it('reads the ledger, offers Stop All / Resume, limits, withdraw and review', () => {
    expect(card).toMatch(/volunteerLines\(/);
    expect(card).toMatch(/stopAllVolunteerRelaying\(\)/);
    expect(card).toMatch(/resumeVolunteerRelaying\(\)/);
    expect(card).toMatch(/withdrawConnectivityConsent\(\)/);
    expect(card).toMatch(/setLimits\(/);
    expect(card).toMatch(/resetLimits\(\)/);
    expect(card).toMatch(/subscribeVolunteer\(/);
    expect(card).toMatch(/PlatinumTheme/);
  });
  it('help my groups and the BitChat tunnel are switches that apply at once', () => {
    // B3.4 RC: the Internet gateway (Help my groups) switch moved to the one relay section; the tunnel stays on the card.
    expect(read('src/components/mesh/RelayControlsSection.tsx')).toMatch(/setHelpMyGroupsEnabled\(/);
    expect(card).toMatch(/setBitchatTunnel\(/);
    expect(card).toMatch(/applyVolunteerSettingsToEngine\(\)/);
  });
  it('Settings shows the card and routes volunteer ON switches through the consent screen', () => {
    const settings = read('app/(modals)/settings.tsx');
    expect(settings).toMatch(/<VolunteerRelayCard/);
    expect(settings).toMatch(/<RelayConsentSheet/);
    expect(settings).toMatch(/connectivityConsentAt === null/);
  });
});
