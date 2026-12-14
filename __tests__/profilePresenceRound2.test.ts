/**
 * §99 step 3 round 2 [DEVICE] honesty: the Hajj member profile said 'Nearby now' / 'Last seen nearby …' for a peer
 * heard only through the internet bridge. "Nearby" now needs a radio hearing (MemberInfo.radioMs, a live People-nearby
 * row or a live radio link); a bridge-only peer reads 'Connected over the internet' while live and 'Last seen …'
 * (without "nearby") afterwards. Same rule as the Connection status friend line (R5).
 */
import * as fs from 'fs';
import * as path from 'path';
import { profilePresence, presenceOf } from '@/features/profile/personProfile';
import { step3Strings } from '@/i18n/step3Strings';

const now = 1_780_000_000_000;

describe('profilePresence: "nearby" only after a radio hearing', () => {
  it('heard by radio 5 s ago: nearby', () => {
    expect(profilePresence({ lastHeardMs: now - 5_000, radioLastMs: now - 5_000, nowMs: now, linkedNow: false })).toMatchObject({ kind: 'nearby' });
  });
  it('heard only over the bridge 5 s ago: internet, never nearby', () => {
    expect(profilePresence({ lastHeardMs: now - 5_000, radioLastMs: 0, nowMs: now, linkedNow: false })).toMatchObject({ kind: 'internet' });
    expect(profilePresence({ lastHeardMs: now - 5_000, radioLastMs: now - 20 * 60_000, nowMs: now, linkedNow: false })).toMatchObject({ kind: 'internet' });
  });
  it('last heard 10 min ago: "nearby" wording only if that hearing was a radio one', () => {
    expect(profilePresence({ lastHeardMs: now - 600_000, radioLastMs: now - 600_000, nowMs: now, linkedNow: false })).toMatchObject({ kind: 'recent', byRadio: true });
    expect(profilePresence({ lastHeardMs: now - 600_000, radioLastMs: 0, nowMs: now, linkedNow: false })).toMatchObject({ kind: 'recent', byRadio: false });
  });
  it('a live radio link is nearby; nothing heard is unknown; presenceOf keeps its old contract', () => {
    expect(profilePresence({ lastHeardMs: 0, radioLastMs: 0, nowMs: now, linkedNow: true }).kind).toBe('nearby');
    expect(profilePresence({ lastHeardMs: 0, radioLastMs: 0, nowMs: now, linkedNow: false }).kind).toBe('unknown');
    expect(presenceOf(now - 5_000, now, false).kind).toBe('nearby');
  });
});

describe('person-profile wording', () => {
  const src = fs.readFileSync(path.join(__dirname, '../app/(modals)/person-profile.tsx'), 'utf8');
  it('uses the honest presence with the member radio stamp', () => {
    expect(src).toMatch(/profilePresence\(\{/);
    expect(src).toMatch(/link\?\.radioMs/);
    expect(src).toMatch(/presence\.kind === 'internet'\s*\?\s*s3\.connectedOverInternet/);
    expect(src).toMatch(/presence\.byRadio \? u\.presenceMin : s3\.presenceMinAny/);
    expect(src).toMatch(/presence\.byRadio \? u\.presenceHours : s3\.presenceHoursAny/);
  });
  it('the non-radio wording exists in en/ar/ur and does not say nearby', () => {
    expect(step3Strings('en').presenceMinAny).toBe('Last seen {n} min ago');
    expect(step3Strings('en').presenceHoursAny).toBe('Last seen {n} h ago');
    for (const l of ['ar', 'ur']) {
      const s = step3Strings(l);
      expect(s.presenceMinAny).toMatch(/\{n\}/);
      expect(s.presenceHoursAny).toMatch(/\{n\}/);
      expect(s.presenceMinAny).not.toBe(step3Strings('en').presenceMinAny);
    }
    expect(step3Strings('ar').presenceMinAny).not.toMatch(/قريب/);
    expect(step3Strings('ur').presenceMinAny).not.toMatch(/قریب/);
  });
});

describe('round 2 review: no internet claim for a hearing of unknown transport', () => {
  const now = 1_800_000_000_000;
  it('a friend heard over the radio or added by QR (no internet hearing) is recent, not internet', () => {
    expect(profilePresence({ lastHeardMs: now - 5_000, radioLastMs: 0, nowMs: now, linkedNow: false, internetLastMs: 0 })).toMatchObject({ kind: 'recent' });
  });
  it('a real bridge hearing is internet', () => {
    expect(profilePresence({ lastHeardMs: now - 5_000, radioLastMs: 0, nowMs: now, linkedNow: false, internetLastMs: now - 5_000 })).toMatchObject({ kind: 'internet' });
  });
  it('the profile screen passes the internet hearing', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app/(modals)/person-profile.tsx'), 'utf8');
    expect(src).toMatch(/internetLastMs: internetLast/);
  });
});
