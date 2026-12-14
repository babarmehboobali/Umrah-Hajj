/** v11.6.0 Daylight pass: light-aware colours are AA on light surfaces, dark themes are byte-identical, no new raw white text. */
import * as fs from 'fs';
import * as path from 'path';
import { contrastRatio } from '../src/theme/contrast';
jest.mock('expo-sqlite/kv-store', () => ({ __esModule: true, default: { getItemSync: () => null, setItemSync: () => {} } }));
import { ld } from '../src/theme/lightAware';

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (p.endsWith('.tsx')) out.push(p);
  }
  return out;
}
const FILES = [...walk(path.join(__dirname, '..', 'app')), ...walk(path.join(__dirname, '..', 'src'))];

describe('Daylight pass', () => {
  it('ld() returns the dark value on dark themes (the default look is unchanged)', () => {
    expect(ld('#05080B', '#F4F7F8')).toBe('#05080B');
  });
  it('every light text colour passed to ld() is AA on white and on the Daylight surfaces', () => {
    let n = 0;
    for (const f of FILES) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/(?<![A-Za-z])color(?::|=\{)\s*ld\(\s*(?:'(#[0-9A-Fa-f]{6})'|PlatinumTheme\.colors\.\w+),\s*'(#[0-9A-Fa-f]{6})'\)/g)) {
        n++;
        for (const bg of ['#FFFFFF', '#F4F7F8', '#E6ECEF']) {
          expect([f, m[2], bg, contrastRatio(m[2]!, bg) >= 4.5]).toEqual([f, m[2], bg, true]);
        }
      }
    }
    expect(n).toBeGreaterThan(30);
  });
  it('every light background passed to ld() is a pale tint (so dark text on it stays readable)', () => {
    let n = 0;
    for (const f of FILES) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/backgroundColor: ld\(\s*(?:'#[0-9A-Fa-f]{6}'|PlatinumTheme\.colors\.\w+),\s*'(#[0-9A-Fa-f]{6})'\)/g)) {
        n++;
        expect([f, m[1], contrastRatio('#0B1920', m[1]!) >= 12]).toEqual([f, m[1], true]);
      }
    }
    expect(n).toBeGreaterThan(30);
  });
});
