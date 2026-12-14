/**
 * ISL-OD-5 / owner decision 6: Ja'fari is an optional, clearly labelled school-specific experience, built only from
 * properly sourced material after qualified Ja'fari review. Until then: a disabled placeholder, never mixed with Sunni
 * rulings, and no other feature depends on it.
 */
import * as fs from 'fs';
import * as path from 'path';
import { SCHOOL_TRADITIONS, selectableTradition, rulingsForTradition, isTraditionEnabled } from '@/features/worship/schoolTradition';
import { FIQH_RULINGS } from '@/data/fiqhDatabase';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

describe('Ja’fari school selector placeholder', () => {
  it('lists Ja’fari as a separate, disabled, awaiting-review option', () => {
    const j = SCHOOL_TRADITIONS.find((t) => t.id === 'jafari')!;
    expect(j).toEqual(expect.objectContaining({ enabled: false, reviewStatus: 'AWAITING RELIGIOUS REVIEW' }));
    expect(isTraditionEnabled('jafari')).toBe(false);
    expect(isTraditionEnabled('sunni_four')).toBe(true);
  });
  it('cannot be selected while disabled', () => {
    expect(selectableTradition('jafari')).toBe('sunni_four');
    expect(selectableTradition('sunni_four')).toBe('sunni_four');
  });
  it('never shows Sunni rulings as Ja’fari, in any channel', () => {
    expect(rulingsForTradition('jafari', FIQH_RULINGS)).toEqual([]);
    expect(rulingsForTradition('sunni_four', FIQH_RULINGS)).toBe(FIQH_RULINGS);
    for (const r of FIQH_RULINGS) expect(Object.keys(r.rulings).sort()).toEqual(['hanafi', 'hanbali', 'maliki', 'shafii']);
  });
  it('is labelled clearly in en, ar and ur', () => {
    for (const l of ['en', 'ar', 'ur']) {
      expect(pilgrimToolsStrings(l).schoolJafari.length).toBeGreaterThan(0);
      expect(pilgrimToolsStrings(l).schoolJafariPending.length).toBeGreaterThan(0);
    }
  });
  it('the fiqh screen shows the selector with the Ja’fari option disabled', () => {
    const sel = fs.readFileSync(path.join(__dirname, '..', 'src/features/worship/SchoolSelector.tsx'), 'utf8');
    expect(sel).toMatch(/accessibilityState=\{\{ disabled: !t\.enabled/);
    expect(sel).toMatch(/schoolJafariPending/);
    expect(fs.readFileSync(path.join(__dirname, '..', 'app/(tabs)/guide.tsx'), 'utf8')).toMatch(/<SchoolSelector/);
  });
});
