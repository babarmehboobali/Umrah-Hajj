/**
 * ISL fix r4 (CR-1, review r4 critic): a release bundle ships no recitation MP3, yet it said Quran recitation / du'a
 * audio is included (Offline content tile, Tawaf subtitle) and credited everyayah.com (pack manager, settings legal
 * footer). Promoted from review-r4/critic/probes/r4CriticRecitationClaim.test.ts.txt (which runs on a real Metro
 * export; here the release text is checked in the locales that make up the bundle). The claims moved word for word into
 * the internal review fixtures and are shown only when the recordings are bundled.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { t, ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { REVIEW_RECITATION_CLAIM_STRINGS } from '@/content/internalReview';
import { recitationClaim, recitationRecordingsBundled } from '@/features/dua/recitationClaims';

const LANGS = [...ALL_SUPPORTED_LANGUAGES];
const ROOT = path.resolve(__dirname, '..');
const BASE = '316b8657fba85f1dd0ce4e39be9e97b7884541bf';
const tawafScreen = fs.readFileSync(path.join(ROOT, 'app/(tabs)/tawaf.tsx'), 'utf8');
const s = (l: string) => t(l as never) as unknown as Record<string, string | undefined>;
function baseLocale(lang: string): Record<string, string> {
  const src = execFileSync('git', ['show', `${BASE}:src/i18n/locales/${lang}.ts`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const body = src.slice(src.indexOf('{', src.indexOf('export const')), src.lastIndexOf('}') + 1);
  return JSON.parse(body.replace(/,\s*}$/, '}'));
}
let gitOk = true;
try {
  execFileSync('git', ['cat-file', '-e', `${BASE}^{commit}`], { cwd: ROOT, stdio: 'ignore' });
} catch {
  gitOk = false;
}

(gitOk ? describe : describe.skip)('word-for-word move check against 316b865', () => {
  it.each(LANGS)('%s', (lang) => {
    const old = baseLocale(lang);
    const claims = (REVIEW_RECITATION_CLAIM_STRINGS as Record<string, Record<string, string>>)[lang]!;
    const bad: string[] = [];
    for (const k of ['toolOfflineContentSub', 'tawafStepSubtitle', 'packAttribution', 'settingsLegalAttributionFooter']) {
      if (claims[k] !== old[k]) bad.push(`${k}: claim fixture differs from 316b865`);
      if (s(lang)[k] !== undefined) bad.push(`${k}: still in locale`);
    }
    if (!old.tawafStepSubtitle!.startsWith(String(s(lang).tawafStepSubtitleNeutral))) bad.push('tawafStepSubtitleNeutral not a prefix');
    if (!old.packAttribution!.startsWith(String(s(lang).packAttributionNeutral))) bad.push('packAttributionNeutral not a prefix');
    // settings footer: the same lines, the everyayah line cut before its last sentence.
    const oldLines = old.settingsLegalAttributionFooter!.split('\n');
    const newLines = String(s(lang).settingsLegalAttributionFooterNeutral).split('\n');
    if (oldLines.length !== newLines.length || oldLines.some((line, i) => !line.startsWith(newLines[i]!) || (line !== newLines[i] && !line.slice(newLines[i]!.length).includes('everyayah')))) bad.push('settingsLegalAttributionFooterNeutral is not the moved text minus the everyayah sentence');
    if (s(lang).haramMapSubOffline !== old.haramMapSubOffline) bad.push('haramMapSubOffline changed');
    expect(bad).toEqual([]);
  });
});

describe('CR-1: no recitation / du’a audio claim and no everyayah credit unless the recordings are bundled', () => {
  const KEYS = ['toolOfflineContentSub', 'tawafStepSubtitle', 'packAttribution', 'settingsLegalAttributionFooter'] as const;
  it('not bundled: every locale shows the text without the claim', () => {
    for (const l of LANGS) {
      for (const k of KEYS) {
        const v = recitationClaim(k, l, false);
        expect(v.length).toBeGreaterThan(5);
        expect(v).not.toMatch(/everyayah/i);
        expect(v).not.toBe((REVIEW_RECITATION_CLAIM_STRINGS as Record<string, Record<string, string>>)[l]![k]);
      }
      expect(recitationClaim('toolOfflineContentSub', l, false)).toBe(s(l).haramMapSubOffline);
    }
  });
  it('critic probe proxy: no locale (the release bundle text) contains a claim value', () => {
    const hits: string[] = [];
    for (const l of LANGS) {
      const loc = JSON.stringify(t(l as never));
      for (const k of KEYS) {
        const v = (REVIEW_RECITATION_CLAIM_STRINGS as Record<string, Record<string, string>>)[l]![k]!;
        if (loc.includes(JSON.stringify(v).slice(1, -1))) hits.push(`${l}.${k}`);
      }
    }
    expect(hits).toEqual([]);
  });
  it('bundled (internal review build with the recordings): the claim and the credit are shown', () => {
    expect(recitationClaim('packAttribution', 'en', true)).toMatch(/everyayah\.com/);
    expect(recitationClaim('tawafStepSubtitle', 'ar', true)).toMatch(/أدعية صوتية/);
    expect(recitationRecordingsBundled(() => false)).toBe(false);
    expect(recitationRecordingsBundled((id) => id === 'sai-safa')).toBe(true);
  });
  it('the four screens select by the bundled recordings (as tawaf.tsx footer does)', () => {
    const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
    expect(read('app/(tabs)/vault.tsx')).toMatch(/recitationClaim\('toolOfflineContentSub', language, recitationRecordingsBundled\(\(id\) => audioVoiceEngine\.hasDuaAudio\(id\)\)\)/);
    expect(tawafScreen).toMatch(/recitationClaim\('tawafStepSubtitle', language, recitationRecordingsBundled\(\(id\) => audioVoiceEngine\.hasDuaAudio\(id\)\)\)/);
    expect(read('app/(modals)/pack-manager.tsx')).toMatch(/recitationClaim\('packAttribution', language, recitationRecordingsBundled/);
    expect(read('app/(modals)/settings.tsx')).toMatch(/recitationClaim\('settingsLegalAttributionFooter', app\.language, recitationRecordingsBundled/);
  });
});
