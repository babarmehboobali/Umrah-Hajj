/**
 * ISL fix r1, D4: Raml belongs to Tawaf. The Sa'i Green Light landmark (101) no longer calls the brisk walk "raml"
 * in the landmark data or in any of the 26 locales. Text was only removed; nothing was added.
 */
import * as fs from 'fs';
import * as path from 'path';
import { HARAM_LANDMARKS } from '@/data/haramGates';
import { ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { REVIEW_NOTE_STRINGS } from '@/content/internalReview';

/** "Raml" in each script used by the locales (Latin, Arabic script, Cyrillic, Bengali, Devanagari, Malayalam, Tamil). */
const RAML_ANY = /\braml\b|\bremel\b|\brəml\b|رمل|рамль|рәмл|রমল|रमल|റംൽ|ரம்ல்/i;

describe('D4 Raml is not attached to the Sa’i green lights', () => {
  it('landmark 101 data has no Raml', () => {
    const lm = HARAM_LANDMARKS.find((l) => l.id === 101)!;
    expect(lm).toBeDefined();
    expect(`${lm.nameEn} ${lm.nameAr} ${lm.description}`).not.toMatch(RAML_ANY);
  });

  for (const lang of ALL_SUPPORTED_LANGUAGES) {
    // ISL fix r3 (C6): the landmark 101 text moved unchanged from the locales to the internal review fixtures.
    it(`${lang}: haramLandmark101Desc has no Raml`, () => {
      const s = REVIEW_NOTE_STRINGS[lang] as Record<string, string>;
      expect(s.haramLandmark101Desc).toBeTruthy();
      expect(s.haramLandmark101Desc).not.toMatch(RAML_ANY);
      expect(s.haramLandmark101Desc).not.toMatch(/\(\s*\)|（\s*）/); // no empty brackets left behind
    });
  }

  it('the en landmark text is the old text with " (raml)" removed and nothing added', () => {
    // ISL fix r3 (C6): the en text moved unchanged from haramGates.ts / en.ts to the internal review fixture.
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'content', 'internalReview', 'noteStrings', 'en.ts'), 'utf8');
    expect(src).toContain('"haramLandmark101Desc": "Mid-corridor between Safa and Marwa marked by overhead green lights where men briskly jog."');
  });
});
