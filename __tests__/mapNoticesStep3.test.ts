/**
 * §99 step 3, A29 (U011): licence notices for the offline maps, and an extract script whose names match the shipped
 * files (z15, not z16; the corridor file is optional and not bundled).
 */
import * as fs from 'fs';
import * as path from 'path';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('A29: offline map notices and extract script', () => {
  it('OPEN_SOURCE_NOTICES lists MapLibre (BSD-2-Clause), Protomaps and OpenStreetMap ODbL', () => {
    const n = read('OPEN_SOURCE_NOTICES.md');
    expect(n).toMatch(/MapLibre Native[\s\S]*BSD-2-Clause/);
    expect(n).toMatch(/maplibre-react-native[\s\S]*MIT/);
    expect(n).toMatch(/Protomaps/);
    expect(n).toMatch(/Open Database License \(ODbL\) 1\.0/);
    expect(n).toMatch(/© OpenStreetMap contributors/);
  });

  it('the extract script writes the shipped z15 file names, not z16', () => {
    const s = read('scripts/extract-haram-pmtiles.sh');
    const boot = read('src/engines/OfflineMapBootstrap.ts');
    for (const f of ['makkah_haram_z15.pmtiles', 'madinah_nabawi_z15.pmtiles']) {
      expect(s).toContain(`"\${OUT_DIR}/${f}"`);
      expect(boot).toContain(`assets/maps/${f}`);
      expect(fs.existsSync(path.join(__dirname, '../assets/maps', f))).toBe(true);
    }
    expect(s).not.toMatch(/_z16\.pmtiles/);
    expect(s).toMatch(/--maxzoom=15/);
    // The corridor extract is opt-in only and never bundled.
    expect(s).toMatch(/if \[ "\$\{WITH_CORRIDOR\}" = "--with-corridor" \]/);
  });

  it('the shipped files really are zoom 0-15 (PMTiles v3 header)', () => {
    for (const f of ['makkah_haram_z15.pmtiles', 'madinah_nabawi_z15.pmtiles']) {
      const h = fs.readFileSync(path.join(__dirname, '../assets/maps', f)).subarray(0, 127);
      expect(h.subarray(0, 7).toString('latin1')).toBe('PMTiles');
      expect(h[100]).toBe(0);
      expect(h[101]).toBe(15);
    }
  });
});
