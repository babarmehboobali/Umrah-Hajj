/**
 * ISL fix r2 (round-1/2 observation): the Qibla note said "the compass shows magnetic north" even when the platform
 * reports a true-north heading. useQiblaCompass already tells which (trueHeading); the note now follows it.
 */
import * as fs from 'fs';
import * as path from 'path';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

const ROOT = path.resolve(__dirname, '..');

it('the hook reports whether the heading is true north (platform trueHeading) or magnetic', () => {
  const hook = fs.readFileSync(path.join(ROOT, 'src/hooks/useQiblaCompass.ts'), 'utf8');
  expect(hook).toMatch(/const useTrue = h\.trueHeading != null && h\.trueHeading >= 0;/);
  expect(hook).toMatch(/setTrueHeading\(useTrue\)/);
});
it('the screen picks the note that matches the heading source', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app/(tabs)/guide.tsx'), 'utf8');
  expect(src).toMatch(/compass\.trueHeading \? pt\.qiblaLimitTrueNorth : pt\.qiblaLimitMagnetic/);
});
it('the true-north note does not claim magnetic north (en, ar, ur)', () => {
  for (const l of ['en', 'ar', 'ur']) {
    const s = pilgrimToolsStrings(l);
    expect(s.qiblaLimitTrueNorth.length).toBeGreaterThan(20);
    expect(s.qiblaLimitTrueNorth).not.toBe(s.qiblaLimitMagnetic);
  }
  expect(pilgrimToolsStrings('en').qiblaLimitTrueNorth).not.toMatch(/magnetic north/);
});
