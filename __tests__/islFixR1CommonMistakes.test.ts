/**
 * ISL fix r1, D2: the Common Mistakes lists are instructional rulings. Each one is a fiqh_ruling item in the content
 * manifest, getCommonMistakes is gated by the content channel, and the two screens that show the lists (Tawaf and the
 * Hajj guides Women tab) show a "hidden until reviewed" notice when the list is empty.
 */
import * as fs from 'fs';
import * as path from 'path';
import { getCommonMistakes, COMMON_MISTAKES } from '@/data/commonMistakes';
import { CONTENT_MANIFEST, manifestForChannel } from '@/content/releaseContentManifest';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { COMMON_MISTAKE_IDS } from '@/content/reviewItemIds';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('D2 common mistakes are gated rulings', () => {
  it('every common mistake is a fiqh_ruling item in the manifest, awaiting review', () => {
    expect(COMMON_MISTAKES).toHaveLength(20);
    expect(COMMON_MISTAKES.map((m) => m.id)).toEqual([...COMMON_MISTAKE_IDS]);
    for (const m of COMMON_MISTAKES) {
      const item = CONTENT_MANIFEST.find((i) => i.id === `mistake:${m.id}`);
      expect(item).toBeDefined();
      expect(item!.kind).toBe('fiqh_ruling');
      expect(item!.reviewStatus).toBe('AWAITING RELIGIOUS REVIEW');
    }
    expect(manifestForChannel('release').filter((i) => i.id.startsWith('mistake:'))).toEqual([]);
  });

  it('release shows none; internal review keeps all 20', () => {
    expect(getCommonMistakes('en', 'release')).toEqual([]);
    expect(getCommonMistakes('fr', 'release')).toEqual([]);
    expect(getCommonMistakes('en', 'internal-review')).toHaveLength(20);
    expect(getCommonMistakes('fr', 'internal-review')).toHaveLength(20);
  });

  it('both screens show the "hidden until reviewed" notice when the list is empty', () => {
    expect(pilgrimToolsStrings('en').contentHiddenUntilReviewed).toMatch(/awaiting religious review/i);
    expect(read('app/(tabs)/tawaf.tsx')).toMatch(/localizedMistakes\.length === 0[\s\S]{0,200}kind="hidden-until-reviewed"/);
    expect(read('app/(modals)/hajj-guides.tsx')).toMatch(/womenMistakes\.length === 0[\s\S]{0,200}kind="hidden-until-reviewed"/);
  });
});
