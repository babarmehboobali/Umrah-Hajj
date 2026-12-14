import fs from 'fs';
import path from 'path';
import { ALL_SUPPORTED_LANGUAGES, LOCALE_DICT } from '@/i18n/translations';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('v9 honesty & store-safety checks', () => {
  test('demo peers can only run in development builds', () => {
    const src = read('src/engines/P2PMeshBridge.ts');
    expect(src).toMatch(/if \(__DEV__ && this\.devDemoRequested\) this\.startDemoSimulation\(\)/);
    expect(src).toMatch(/private startDemoSimulation\(\) \{\s*if \(!__DEV__\) return;/);
  });

  test('no auto-created group with a hard-coded hotel on first launch', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).not.toMatch(/generateNewGroup/);
    expect(layout).not.toMatch(/Swiss/);
    const store = read('src/store/useAppStore.ts');
    expect(store).not.toMatch(/\+966 50 000 0000/);
    expect(read('src/store/useVaultStore.ts')).not.toMatch(/demo-nusuk/);
  });

  test('no fake pack downloads, no OCR library that does not exist', () => {
    const packs = read('src/engines/OfflinePackManager.ts');
    expect(packs).not.toMatch(/setTimeout\(r, 100\)/);
    expect(packs).not.toMatch(/AI Mutawwif/);
    expect(read('package.json')).not.toMatch(/glyph-ocr|vision-camera/);
  });

  test('billing is real: no unconditional grant', () => {
    const billing = read('src/engines/BillingEngine.ts');
    expect(billing).toMatch(/requestPurchase/);
    expect(billing).toMatch(/finishTransaction\(\{ purchase, isConsumable: false \}\)/);
    expect(billing).not.toMatch(/purchaseTripPass/);
  });

  test('every language has real translations for the new v9 strings', () => {
    const en = LOCALE_DICT.en;
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      if (lang === 'en') continue;
      const d = LOCALE_DICT[lang];
      for (const key of ['adsNoAd', 'obSafetyBody', 'settingsRestore', 'groupCapReached'] as const) {
        expect(d[key]).toBeTruthy();
        expect(d[key]).not.toBe(en[key]);
      }
    }
  });
});
