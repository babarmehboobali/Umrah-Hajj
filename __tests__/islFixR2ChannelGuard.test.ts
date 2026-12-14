/**
 * ISL fix r2 (R2-5): the content channel guard closes the round-2 evasions (.env files, missing distribution,
 * bracket/computed process.env writes, a contentChannel that is not the exact guarded expression), and the real
 * metro.config.js refuses the internal review channel for a distributable or unknown EAS profile at bundle time.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const guard = require(path.join(ROOT, 'scripts', 'checkContentChannel.js'));
const IR = { HAJJ_CONTENT_CHANNEL: 'internal-review' };
// ISL fix r4: the app config is parsed (TypeScript compiler API) and a fragment that does not parse is refused, so
// sources are whole modules; the `extra: ...` cases below are wrapped the same way so they are refused by the rule.
const asModule = (body: string) => `export default () => ({ ${body} });`;
const OK_APP = asModule(`extra: { contentChannel: ${guard.GUARDED_EXPRESSION}, }`);
const v = (i: { easJson?: unknown; appConfigSource?: string; envFiles?: { name: string; content: string }[] }) =>
  guard.findChannelViolations({ easJson: { build: {} }, appConfigSource: OK_APP, ...i }) as string[];

describe('eas.json', () => {
  it('a missing distribution counts as store', () => {
    expect(v({ easJson: { build: { development: { env: IR } } } }).length).toBeGreaterThan(0);
    expect(v({ easJson: { build: { 'internal-review': { env: IR, android: { buildType: 'app-bundle' } } } } }).length).toBeGreaterThan(0);
    expect(v({ easJson: { build: { 'internal-review': { env: IR, distribution: 'internal' } } } })).toEqual([]);
  });
  it('profileMayUseInternalReview: allow-listed name and explicit internal distribution only', () => {
    const eas = { build: { development: { distribution: 'internal' }, production: {}, preview: { distribution: 'internal' }, 'internal-review': {} } };
    expect(guard.profileMayUseInternalReview(eas, 'development')).toBe(true);
    for (const n of ['production', 'preview', 'internal-review', 'nope', undefined]) expect(guard.profileMayUseInternalReview(eas, n)).toBe(false);
  });
});

describe('app config', () => {
  const bad = [
    "process.env['HAJJ_CONTENT_CHANNEL'] = 'internal-review';",
    'process.env["HAJJ_CONTENT_CHANNEL"] = "internal-review";',
    "const k = 'HAJJ_' + 'CONTENT_CHANNEL'; process.env[k] = 'internal-review';",
    "Object.defineProperty(process.env, 'X', { value: 1 });",
    "Reflect.set(process.env, k, 'internal-review');",
    "extra: { contentChannel: ['internal', 'review'].join('-') }",
    "extra: { contentChannel: process.env.CONTENT_MODE || 'release' }",
    "extra: { contentChannel: process.env.HAJJ_CONTENT_CHANNEL }",
    "extra: { contentChannel: process.env.HAJJ_CONTENT_CHANNEL === 'internal-review' ? 'internal-review' : 'internal-review' }",
  ];
  for (const src of bad) {
    it(`refuses ${src}`, () => {
      expect(v({ appConfigSource: src.startsWith('extra:') ? asModule(src) : src }).length).toBeGreaterThan(0);
    });
  }
  it('accepts the guarded expression and a comment that names the variable', () => {
    expect(v({ appConfigSource: `// HAJJ_CONTENT_CHANNEL=internal-review builds the review build\n${OK_APP}` })).toEqual([]);
  });
});

describe('.env files', () => {
  it('any .env* setting the variable to a non-release value is refused; release is allowed', () => {
    for (const name of ['.env', '.env.production', '.env.local', '.env.production.local']) {
      for (const line of ['HAJJ_CONTENT_CHANNEL=internal-review', 'export HAJJ_CONTENT_CHANNEL="internal-review"', "HAJJ_CONTENT_CHANNEL='${X}'"]) {
        expect(v({ envFiles: [{ name, content: `A=1\n${line}\n` }] }).length).toBeGreaterThan(0);
      }
      expect(v({ envFiles: [{ name, content: 'HAJJ_CONTENT_CHANNEL=release\n' }] })).toEqual([]);
    }
  });
});

describe('metro.config.js refuses the internal review channel for distributable or unknown builds', () => {
  const loadMetro = (extra: Record<string, string>) => {
    const env: Record<string, string> = { ...(process.env as Record<string, string>) };
    for (const k of ['HAJJ_CONTENT_CHANNEL', 'EAS_BUILD', 'EAS_BUILD_PROFILE', 'UMRAH_ADS']) delete env[k];
    Object.assign(env, extra);
    return spawnSync(process.execPath, ['-e', `process.chdir(${JSON.stringify(ROOT)}); require(${JSON.stringify(path.join(ROOT, 'metro.config.js'))}); console.log('LOADED')`], {
      env: env as NodeJS.ProcessEnv,
      encoding: 'utf8',
      timeout: 120_000,
    });
  };
  const refused = (r: ReturnType<typeof loadMetro>) => r.status !== 0 && /HAJJ_CONTENT_CHANNEL=internal-review refused/.test(r.stderr);
  it('refused: production, preview, unknown profile, EAS without a profile, store build script', () => {
    expect(refused(loadMetro({ ...IR, EAS_BUILD_PROFILE: 'production' }))).toBe(true);
    expect(refused(loadMetro({ ...IR, EAS_BUILD_PROFILE: 'preview' }))).toBe(true);
    expect(refused(loadMetro({ ...IR, EAS_BUILD_PROFILE: 'internal-review' }))).toBe(true); // not in eas.json
    expect(refused(loadMetro({ ...IR, EAS_BUILD: 'true' }))).toBe(true);
    expect(refused(loadMetro({ ...IR, UMRAH_ADS: 'production' }))).toBe(true);
  }, 300_000);
  it('allowed: the internal development profile, a local internal review bundle, and every release build', () => {
    expect(loadMetro({ ...IR, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'development' }).stdout).toMatch(/LOADED/);
    expect(loadMetro({ ...IR }).stdout).toMatch(/LOADED/);
    expect(loadMetro({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' }).stdout).toMatch(/LOADED/);
  }, 300_000);
});

it('the real repository passes and the docs cover .env files and EAS-hosted variables', () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  expect(guard.main(ROOT)).toBe(0);
  log.mockRestore();
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'RELEASE_CONTENT_GATE_IMPACT.md'), 'utf8');
  expect(doc).toMatch(/\.env\.production/);
  expect(doc).toMatch(/EAS_BUILD_PROFILE/);
});
