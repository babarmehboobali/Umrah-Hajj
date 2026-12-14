/**
 * §99 step 3 round 2 (open item, honesty): the range notice translations still said relaying is on by default. The
 * banner's title and intro come from the step-3 small table (en, hand-written ar/ur, every other language falls back to
 * the honest English). The 26-locale table entries rangeNoticeTitle / rangeNoticeIntro are no longer shown anywhere;
 * en/ar/ur there are made honest too, so no copy in those languages says relay is on. The other 23 languages keep
 * legacy entries that nothing renders (re-translation is an open item, as in RoamMesh).
 */
import * as fs from 'fs';
import * as path from 'path';
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';
import { step3Strings } from '@/i18n/step3Strings';

const OLD_CLAIM = /on by default|are on\b|features are on|مفعّلة افتراضيًا|ميزات توسيع المدى مفعّلة|پہلے سے آن|خصوصیات آن ہیں/;

describe('range notice: honest in every language', () => {
  it('the banner reads its title and intro only from the step-3 table', () => {
    const banner = fs.readFileSync(path.join(__dirname, '../src/components/mesh/RangeNoticeBanner.tsx'), 'utf8');
    expect(banner).toMatch(/\{s3\.rangeNoticeTitle\}/);
    // Round 2 review (RangeNoticeBanner.tsx:70): the step-3 intro is shown only while it is true (bridge on, relay off);
    // otherwise the intro follows the real state.
    // Round 2 review follow-up: 'bridgeLive' is the switch AND the build permission (rangeBannerBridgeStateR2.test.ts).
    expect(banner).toMatch(/bridgeLive && !relayOn \? s3\.rangeNoticeIntro : rangeNoticeIntroFor\(cs, bridgeLive, relayOn\)/); // B3.4: relayOn = any of the four relay controls
    expect(banner).not.toMatch(/r\.rangeNoticeTitle|r\.rangeNoticeIntro|strings\.rangeNoticeTitle|strings\.rangeNoticeIntro/);
    const others = [path.join(__dirname, '../src'), path.join(__dirname, '../app')];
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && !p.includes(`${path.sep}i18n${path.sep}`)) {
          const src = fs.readFileSync(p, 'utf8');
          if (/\.(rangeNoticeTitle|rangeNoticeIntro)\b/.test(src) && !p.endsWith('RangeNoticeBanner.tsx')) hits.push(p);
        }
      }
    };
    others.forEach(walk);
    expect(hits).toEqual([]);
  });

  it('what the banner shows never claims relaying is on, in all 26 languages', () => {
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const s = step3Strings(lang);
      expect([lang, OLD_CLAIM.test(s.rangeNoticeTitle) || OLD_CLAIM.test(s.rangeNoticeIntro)]).toEqual([lang, false]);
      if (lang !== 'ar' && lang !== 'ur') expect(s.rangeNoticeIntro).toBe(step3Strings('en').rangeNoticeIntro);
    }
  });

  it('the locale-table copies in en/ar/ur are honest too (encrypted, cannot be read, off until you agree)', () => {
    for (const lang of ['en', 'ar', 'ur'] as const) {
      const s = t(lang) as unknown as Record<string, string>;
      expect([lang, OLD_CLAIM.test(s.rangeNoticeTitle!) || OLD_CLAIM.test(s.rangeNoticeIntro!)]).toEqual([lang, false]);
    }
    expect(t('en').rangeNoticeIntro).toMatch(/off until you agree/);
    expect(t('en').rangeNoticeIntro).toMatch(/end-to-end encrypted/);
    expect(t('en').rangeNoticeIntro).toMatch(/cannot read/);
  });
});

describe('range notice intro follows the real state (round 2 review)', () => {
  it('never says the bridge is on when it is off, nor that relay is off once agreed', () => {
    const { connectivityStrings, rangeNoticeIntroFor } = require('@/i18n/connectivityStrings');
    for (const lang of ['en', 'ar', 'ur']) {
      const cs = connectivityStrings(lang);
      expect(rangeNoticeIntroFor(cs, false, false)).toContain(cs.rangeBridgeOff);
      expect(rangeNoticeIntroFor(cs, false, false)).not.toContain(cs.rangeBridgeOn);
      expect(rangeNoticeIntroFor(cs, true, true)).toContain(cs.rangeRelayOn);
      if (lang !== 'en') expect(cs.rangeRelayOn).not.toBe(connectivityStrings('en').rangeRelayOn);
    }
  });
});
