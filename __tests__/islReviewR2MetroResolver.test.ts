/**
 * ISL fix r2 (R2-4): runs the round-2 reviewer's Metro resolver probe (islReviewR2MetroResolver.probe.js, unchanged)
 * against the real metro.config.js. Every release channel value must give the stub for every tricky request form,
 * including the case-variant forms the probe marks macOS-only (this repo is built on case-insensitive APFS too).
 */
import { spawnSync } from 'child_process';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');

it('real metro.config.js stubs every tricky internal review and MP3 request in release (none bypass, macOS-only included)', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'islReviewR2MetroResolver.probe.js'), ROOT], { encoding: 'utf8', timeout: 240_000 });
  const out = `${r.stdout}\n${r.stderr}`;
  const fails = out.split('\n').filter((l) => l.startsWith('FAIL'));
  expect(fails).toEqual([]);
  expect(out).toMatch(/METRO_R2_OK \(macOS-only bypasses: 0\)/);
  expect(r.status).toBe(0);
}, 300_000);
