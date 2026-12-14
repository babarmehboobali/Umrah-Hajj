/**
 * ISL-OD-1 (owner decision 2026-12-08): release-content acceptance gate.
 * Public (release) builds include no unreviewed fiqh rulings, no machine-translated du'a meanings, no unlicensed
 * recitation audio (the 3 Husary MP3s) and no QuranEnc translations. Excluded items stay in the internal review
 * fixtures (nothing is deleted).
 */
import {
  CONTENT_MANIFEST,
  isIncludedInChannel,
  manifestForChannel,
  EXCLUDED_RECITATION_ASSETS,
} from '@/content/releaseContentManifest';
import { resolveContentChannel } from '@/content/contentChannel';
import { FIQH_RULINGS, visibleFiqhRulings, getLocalizedFiqhRulings } from '@/data/fiqhDatabase';
import { RITUAL_DUAS, getDuaTranslation, duaMeaningIsFallback } from '@/data/ritualDuas';
import { fiqhEngine } from '@/engines/FiqhEngine';
import { SOURCE_VERIFIED_ACCEPTANCES } from '@/content/contentApprovals';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const resolver = require('../scripts/releaseContentResolver.js');

describe('ISL-OD-1 content channel flag', () => {
  it('defaults to release unless internal review is explicitly requested', () => {
    expect(resolveContentChannel(undefined)).toBe('release');
    expect(resolveContentChannel('')).toBe('release');
    expect(resolveContentChannel('debug')).toBe('release');
    expect(resolveContentChannel('internal-review')).toBe('internal-review');
  });
  it('build-time resolver reads HAJJ_CONTENT_CHANNEL with the same default', () => {
    expect(resolver.resolveContentChannel({})).toBe('release');
    expect(resolver.resolveContentChannel({ HAJJ_CONTENT_CHANNEL: 'internal-review' })).toBe('internal-review');
  });
});

describe('ISL-OD-1 manifest', () => {
  it('gives every item a review status (default AWAITING RELIGIOUS REVIEW) and a licence status', () => {
    expect(CONTENT_MANIFEST.length).toBeGreaterThan(0);
    for (const item of CONTENT_MANIFEST) {
      expect(item.reviewStatus).toBeTruthy();
      expect(item.licenceStatus).toBeTruthy();
    }
    const accepted = new Set(SOURCE_VERIFIED_ACCEPTANCES.map((entry) => entry.itemId));
    for (const item of CONTENT_MANIFEST) {
      expect(item.reviewStatus).toBe(accepted.has(item.id) ? 'SOURCE VERIFIED' : 'AWAITING RELIGIOUS REVIEW');
    }
  });

  it('keeps every excluded item in the internal review fixtures (nothing deleted)', () => {
    const internal = manifestForChannel('internal-review');
    expect(internal.length).toBe(CONTENT_MANIFEST.length);
    // ISL fix r1 (D2): the 20 Common Mistakes notes are fiqh_ruling items too (ids mistake:<id>).
    expect(internal.filter((i) => i.kind === 'fiqh_ruling' && i.id.startsWith('fiqh:'))).toHaveLength(FIQH_RULINGS.length);
    expect(internal.filter((i) => i.kind === 'fiqh_ruling' && i.id.startsWith('mistake:'))).toHaveLength(20);
    expect(internal.filter((i) => i.kind === 'recitation_audio').map((i) => i.asset).sort()).toEqual(
      ['assets/audio/quran_002125.mp3', 'assets/audio/quran_002158.mp3', 'assets/audio/quran_002201.mp3'],
    );
  });

  it('release manifest: no unreviewed fiqh, no machine-translated meanings, no Husary MP3s, no QuranEnc', () => {
    const release = manifestForChannel('release');
    expect(release.filter((i) => i.kind === 'fiqh_ruling')).toEqual([]);
    expect(release.filter((i) => i.kind === 'dua_meaning' && i.translationStatus === 'MACHINE')).toEqual([]);
    expect(release.filter((i) => i.kind === 'recitation_audio')).toEqual([]);
    expect(release.filter((i) => i.kind === 'quran_translation')).toEqual([]);
    expect(release.some((i) => /quranenc/i.test(i.id))).toBe(false);
    // Owner 2026-12-13: the separate source basis admits exactly the closed quotation set; other text stays gated.
    expect(release.map((item) => item.id).sort()).toEqual(SOURCE_VERIFIED_ACCEPTANCES.map((entry) => entry.itemId).sort());
    expect(release.filter((i) => i.kind === 'dua_meaning')).toHaveLength(26);
    expect(release.filter((i) => i.kind === 'dua_arabic')).toHaveLength(13);
    const internalAll = manifestForChannel('internal-review');
    expect(internalAll.filter((i) => i.kind === 'dua_meaning' && i.locale === 'en')).toHaveLength(RITUAL_DUAS.length);
    // ISL fix r2 (R2-3): plus one standalone du'a Arabic item, the keepsake card line (no meaning items).
    expect(internalAll.filter((i) => i.kind === 'dua_arabic')).toHaveLength(RITUAL_DUAS.length + 1);
  });

  it('an approved fiqh ruling would be allowed; an excluded licence never is', () => {
    const base = CONTENT_MANIFEST.find((i) => i.kind === 'fiqh_ruling')!;
    expect(isIncludedInChannel({ ...base, reviewStatus: 'APPROVED' }, 'release')).toBe(true);
    const mp3 = CONTENT_MANIFEST.find((i) => i.kind === 'recitation_audio')!;
    expect(isIncludedInChannel({ ...mp3, reviewStatus: 'APPROVED' }, 'release')).toBe(false);
  });
});

describe('ISL-OD-1 runtime exclusion', () => {
  it('hides unreviewed fiqh rulings in release and keeps them in internal review', async () => {
    expect(visibleFiqhRulings('release')).toEqual([]);
    expect(visibleFiqhRulings('internal-review')).toHaveLength(FIQH_RULINGS.length);
    expect(getLocalizedFiqhRulings('en', 'release')).toEqual([]);
    expect(await fiqhEngine.search('', 'hanafi', 'release')).toEqual([]);
    expect(await fiqhEngine.search('wudu', 'hanafi', 'release')).toEqual([]);
    expect(fiqhEngine.getUrgentPills('release')).toEqual([]);
  });

  it('shows the English meaning (not the machine translation) for machine-translated locales in release', () => {
    const dua = RITUAL_DUAS.find((d) => d.id === 'talbiyah')!;
    expect(getDuaTranslation(dua, 'fr', 'release')).toBe(dua.translationEn);
    expect(duaMeaningIsFallback('fr', 'release')).toBe(true);
    expect(getDuaTranslation(dua, 'ur', 'release')).toBe(dua.translationUr);
    expect(duaMeaningIsFallback('ur', 'release')).toBe(false);
    expect(getDuaTranslation(dua, 'fr', 'internal-review')).not.toBe(dua.translationEn);
  });
});

describe('ISL-OD-1 build-level exclusion of the Husary MP3s (Metro resolver)', () => {
  it('lists exactly the three recordings', () => {
    expect([...EXCLUDED_RECITATION_ASSETS].sort()).toEqual(['quran_002125.mp3', 'quran_002158.mp3', 'quran_002201.mp3']);
    expect([...resolver.EXCLUDED_RECITATION_FILES].sort()).toEqual([...EXCLUDED_RECITATION_ASSETS].sort());
  });
  it('stubs them in release and keeps them in internal review', () => {
    expect(resolver.shouldStubForRelease('../../assets/audio/quran_002201.mp3', 'release')).toBe(true);
    expect(resolver.shouldStubForRelease('../../assets/audio/quran_002158.mp3', 'release')).toBe(true);
    expect(resolver.shouldStubForRelease('../../assets/audio/quran_002201.mp3', 'internal-review')).toBe(false);
    expect(resolver.shouldStubForRelease('../../assets/fonts/Amiri-Regular.ttf', 'release')).toBe(false);
    expect(resolver.shouldStubForRelease('./ping.mp3', 'release')).toBe(false);
  });
});
