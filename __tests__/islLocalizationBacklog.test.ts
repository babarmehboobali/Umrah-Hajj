/**
 * AT-I18N-01 for the ISL isolated stage: every key of the pilgrim-tools string table exists in English; the ar/ur
 * drafts and every language that falls back to English are listed in the localization backlog, and the backlog lists
 * no key that does not exist. RTL: ar and ur resolve to their own table.
 */
import * as fs from 'fs';
import * as path from 'path';
import { PILGRIM_TOOLS_KEYS, PILGRIM_TOOLS_TABLES, pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { ALL_SUPPORTED_LANGUAGES, isRtlLanguage } from '@/i18n/translations';

const backlog = fs.readFileSync(path.join(__dirname, '..', 'docs', 'LOCALIZATION_BACKLOG_PILGRIM_TOOLS.md'), 'utf8');

function listedKeys(): string[] {
  const out: string[] = [];
  for (const line of backlog.split('\n')) {
    const m = /^\| `(\w+)` \|/.exec(line);
    if (m) out.push(m[1]!);
  }
  return out;
}

describe('pilgrim tools localization backlog', () => {
  it('every key has English text', () => {
    for (const k of PILGRIM_TOOLS_KEYS) expect((PILGRIM_TOOLS_TABLES.en[k] ?? '').length).toBeGreaterThan(0);
  });
  it('the backlog lists exactly the table keys', () => {
    expect(listedKeys().sort()).toEqual([...PILGRIM_TOOLS_KEYS].sort());
  });
  it('ar and ur drafts cover every key and are marked as needing native-speaker review', () => {
    for (const k of PILGRIM_TOOLS_KEYS) {
      expect(PILGRIM_TOOLS_TABLES.ar[k]).toBeTruthy();
      expect(PILGRIM_TOOLS_TABLES.ur[k]).toBeTruthy();
    }
    expect(backlog).toMatch(/not reviewed by a native speaker/i);
  });
  it('names every other supported language as English fallback', () => {
    const others = ALL_SUPPORTED_LANGUAGES.filter((l) => l !== 'en' && l !== 'ar' && l !== 'ur');
    for (const l of others) {
      expect(backlog).toContain(`\`${l}\``);
      expect(pilgrimToolsStrings(l)).toEqual(PILGRIM_TOOLS_TABLES.en);
    }
  });
  it('lists the religious-text items that are not shown or only partly localized', () => {
    for (const needle of ['tawafGreenLightNote', 'duaMeaning_sai_safa', 'fiqh_', 'duaMeaning_', 'plannedPackDuaTranslationsContent1']) {
      expect(backlog).toContain(needle);
    }
  });
  it('ar and ur are right-to-left', () => {
    expect(isRtlLanguage('ar')).toBe(true);
    expect(isRtlLanguage('ur')).toBe(true);
  });
});
