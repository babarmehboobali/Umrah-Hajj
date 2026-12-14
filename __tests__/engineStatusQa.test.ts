/**
 * UI_FEATURE_REGISTER item 7 (Hajj part): read-only SmartPath receive status line, QA builds only (behind
 * SMARTPATH_ENGINE_ENABLED), and en/ar/ur + RTL on the QA self-test screen. The flag-off path loads no engine code.
 */
const mockLoaded: string[] = [];
jest.mock('@modules/smartpath-infoengine', () => { mockLoaded.push('engine'); return {}; });
jest.mock('@/features/smartpath/ieGroupRuntime', () => { mockLoaded.push('ieGroupRuntime'); return {}; });

import * as fs from 'fs';
import * as path from 'path';
import { engineReceiveStatus, engineReceiveStatusLine, engineStatusStrings } from '@/features/smartpath/engineStatus';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const COUNTERS = { advertMask: 1, match: 12, mismatch: 0, 'engine-display': 3, replay: 2, auth: 1, decode: 0, malformed: 1, 'skipped-dm': 9, sealed: 0 };

describe('receive status (read-only, from the sidecar counters)', () => {
  it('summarises matched / shown / refused and says when no runtime runs', () => {
    expect(engineReceiveStatus(COUNTERS)).toEqual({ running: true, matched: 12, mismatched: 0, shown: 3, refused: 4 });
    expect(engineReceiveStatus(null).running).toBe(false);
    expect(engineReceiveStatusLine(null, 'en')).toBe('Compact receive (QA): not running');
    expect(engineReceiveStatusLine(COUNTERS, 'en')).toBe('Compact receive (QA, receive only): 12 matched · 3 shown · 4 refused');
    expect(engineReceiveStatusLine({ ...COUNTERS, mismatch: 2 }, 'en')).toMatch(/ · 2 mismatched$/);
    expect(engineReceiveStatus({ match: NaN, 'engine-display': -3 } as Record<string, number>)).toMatchObject({ matched: 0, shown: 0 });
  });

  it('is translated in ar and ur, English elsewhere', () => {
    const ar = engineReceiveStatusLine(COUNTERS, 'ar');
    const ur = engineReceiveStatusLine(COUNTERS, 'ur');
    expect(ar).toMatch(/[؀-ۿ]/);
    expect(ur).toMatch(/[؀-ۿ]/);
    for (const line of [ar, ur]) for (const n of ['12', '3', '4']) expect(line).toContain(n);
    expect(engineReceiveStatusLine(null, 'ur')).not.toBe(engineReceiveStatusLine(null, 'en'));
    expect(engineReceiveStatusLine(COUNTERS, 'fr')).toBe(engineReceiveStatusLine(COUNTERS, 'en'));
    const en = engineStatusStrings('en');
    for (const lang of ['ar', 'ur']) {
      const s = engineStatusStrings(lang);
      for (const k of Object.keys(en) as (keyof typeof en)[]) expect(s[k]).not.toBe(en[k]);
    }
  });

  it('loads no engine code (the formatter only reads numbers)', () => {
    const src = read('src/features/smartpath/engineStatus.ts');
    expect(src).not.toMatch(/from '@modules|require\(/);
    expect(mockLoaded).toEqual([]);
  });
});

describe('wiring', () => {
  it('the Network screen renders the line only behind SMARTPATH_ENGINE_ENABLED', () => {
    const scr = read('app/(modals)/connection-status.tsx');
    expect(scr).toMatch(/\{SMARTPATH_ENGINE_ENABLED \? \(\s*<Text testID="engine-receive-status"[\s\S]{0,200}engineReceiveStatusLine\(p2pMeshController\.engineCounters\(\), language\)/);
    expect(scr).toContain("import { SMARTPATH_ENGINE_ENABLED } from '@/config/featureFlags';");
    // Off in this (release-default) environment.
    expect(require('@/config/featureFlags').SMARTPATH_ENGINE_ENABLED).toBe(false);
  });

  it('the self-test screen is translated and mirrored; PASS/FAIL token, testIDs and LTR technical log are kept', () => {
    const scr = read('app/(modals)/smartpath-selftest.tsx');
    for (const k of ['s.title', 's.close', 's.intro', 's.run', 's.detailsNote', 's.resultA11y', 'engineReceiveStatusLine(liveCounters(), language)']) expect(scr).toContain(k);
    expect(scr).not.toMatch(/>\s*(Run self-test|Close|SmartPath engine self-test)\s*</);
    expect(scr).not.toContain('accessibilityLabel="Close"');
    expect(scr).toContain('rtl && styles.rowReverse');
    expect(scr).toContain("textAlign: rtl ? ('right' as const) : ('left' as const)");
    expect(scr).toContain("ltr: { textAlign: 'left', writingDirection: 'ltr' }");
    for (const id of ['smartpath-selftest', 'smartpath-selftest-run', 'smartpath-selftest-result', 'smartpath-selftest-detail', 'smartpath-selftest-close', 'smartpath-selftest-rx']) expect(scr).toContain(`testID="${id}"`);
    expect(scr).toContain('{result.status}');
    expect(scr).toContain('if (!SMARTPATH_ENGINE_ENABLED) return <Redirect href="/" />;');
  });
});
