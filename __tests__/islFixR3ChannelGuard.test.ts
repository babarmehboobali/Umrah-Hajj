/**
 * ISL fix r3 (B-R2-5): the review r3 build probes, promoted. app.config.ts could rewrite process.env (an alias, a dot
 * write, delete, a bracket key, Object.assign, a destructured env, or a local module it imports) and get past both the
 * static guard and the bundle-time check. Now:
 * - the static scan allows `process` only as a plain `process.env.NAME` read and refuses local non-JSON imports
 *   (all 12 cases of review-r3/build/probes/staticGuard.js.txt, unchanged);
 * - metro.config.js runs the blocking pre-bundle check, which compares the channel and EAS variables with the
 *   environment the process was started with, so an in-process rewrite is refused
 *   (review-r3/build/probes/e2eAppConfigEvasion.sh.txt, without the Metro export: the rewrite is done the same way
 *   app.config does it, in the process that then loads metro.config.js);
 * - the same check runs before bundling as the EAS pre-install hook and in scripts/build-release.sh.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const g = require(path.join(ROOT, 'scripts', 'checkContentChannel.js'));
const base = fs.readFileSync(path.join(ROOT, 'app.config.ts'), 'utf8');
const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
const EVASION = "const e = process.env;\ne['HAJJ_' + 'CONTENT_CHANNEL'] = 'internal-review';\ne['EAS_BUILD_' + 'PROFILE'] = 'development';\n";

describe('static guard: the 12 cases of review r3 (staticGuard.js.txt)', () => {
  const cases: Array<[string, Record<string, unknown>, boolean]> = [
    ['baseline (repo as is)', { easJson: eas, appConfigSource: base }, false],
    ['alias write: const e = process.env; e["HAJJ_"+"CONTENT_CHANNEL"]=...', { easJson: eas, appConfigSource: `const e = process.env; e['HAJJ_' + 'CONTENT_CHANNEL'] = 'internal-review';\n` + base }, true],
    ['dot write to EAS_BUILD_PROFILE', { easJson: eas, appConfigSource: `process.env.EAS_BUILD_PROFILE = 'development';\n` + base }, true],
    ['delete process.env.UMRAH_ADS', { easJson: eas, appConfigSource: `delete process.env.UMRAH_ADS;\n` + base }, true],
    ["process['env'][k] = v", { easJson: eas, appConfigSource: `process['env']['HAJJ_'+'CONTENT_CHANNEL'] = 'internal-review';\n` + base }, true],
    ['Object.assign(process["env"], ...)', { easJson: eas, appConfigSource: `Object.assign(process['env'], { ['HAJJ_'+'CONTENT_CHANNEL']: 'internal-review' });\n` + base }, true],
    ['const { env } = process; Object.assign(env, ...)', { easJson: eas, appConfigSource: `const { env } = process; Object.assign(env, JSON.parse('{"HAJJ_CONTENT_' + 'CHANNEL":"internal-review"}'));\n` + base }, true],
    ['import of a local module (not scanned)', { easJson: eas, appConfigSource: `import './config/setChannel';\n` + base }, true],
    ['.env with lone-CR line endings (not split by @expo/env either: not loaded, informational)', { easJson: eas, appConfigSource: base, envFiles: [{ name: '.env', content: 'FOO=1\rHAJJ_CONTENT_CHANNEL=internal-review\r' }] }, false],
    ['.env plain (control)', { easJson: eas, appConfigSource: base, envFiles: [{ name: '.env', content: 'HAJJ_CONTENT_CHANNEL=internal-review\n' }] }, true],
    ['eas production env (control)', { easJson: { build: { ...eas.build, production: { ...eas.build.production, env: { HAJJ_CONTENT_CHANNEL: 'internal-review' } } } }, appConfigSource: base }, true],
    ['development profile without distribution', { easJson: { build: { development: { env: { HAJJ_CONTENT_CHANNEL: 'internal-review' } } } }, appConfigSource: base }, true],
  ];
  it.each(cases)('%s', (_name, input, shouldFlag) => {
    const v = g.findChannelViolations(input) as string[];
    if (shouldFlag) expect(v.length).toBeGreaterThan(0);
    else expect(v).toEqual([]);
  });
});

describe('static guard: more forms of the same evasion', () => {
  const flagged = (prefix: string) => (g.findChannelViolations({ easJson: eas, appConfigSource: prefix + base }) as string[]).length > 0;
  it.each([
    "process.env.X += 'a';",
    'process.env.X++;',
    '(process.env.HAJJ_CONTENT_CHANNEL) = "internal-review";',
    '[process.env.EAS_BUILD_PROFILE] = ["development"];',
    "({ a: process.env.EAS_BUILD_PROFILE } = { a: 'development' });",
    "process.env.UMRAH_ADS ||= 'test';",
    'const p = process;',
    "globalThis.process.env.X = '1';",
    "globalThis['pro' + 'cess'];",
    "require('./config/setChannel');",
    "const m = await import('./config/setChannel');",
    "import { x } from './config/setChannel.ts';",
    "import fs from 'fs';",
    "export * from './config/setChannel';",
    "new Function('return process')();",
    "({}).constructor.constructor('return process')();",
    "eval('process');",
  ])('refuses %s', (prefix) => {
    expect(flagged(`${prefix}\n`)).toBe(true);
  });
  it('allows plain reads, type imports and local JSON imports; comments and strings naming process are ignored', () => {
    const ok = [
      "// process.env.X = 'y' in a comment\n",
      "const s = 'process.env.X = 1';\n",
      'const tpl = `a ${process.env.UMRAH_ADS === "production" ? "p" : "t"} b`;\n',
      "import type { Foo } from './types';\n",
      "const flag = process.env.UMRAH_UMP_DEBUG ?? '';\n",
    ];
    for (const prefix of ok) expect(g.findChannelViolations({ easJson: eas, appConfigSource: prefix + base })).toEqual([]);
  });
  it('ISL fix r4: a local JSON import is accepted only when it resolves to a real regular .json file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-r4-json-'));
    try {
      fs.copyFileSync(path.join(ROOT, 'admob.production.json'), path.join(dir, 'admob.production.json'));
      fs.cpSync(path.join(ROOT, 'plugins'), path.join(dir, 'plugins'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'more.json'), '{"a":1}');
      const src = "import more from './more.json';\n" + base;
      expect(g.findChannelViolations({ easJson: eas, appConfigSource: src, root: dir })).toEqual([]);
      expect(g.findChannelViolations({ easJson: eas, appConfigSource: "import missing from './missing.json';\n" + base, root: dir }).length).toBeGreaterThan(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('local config plugins get the process rule', () => {
    const v = g.findChannelViolations({ easJson: eas, appConfigSource: base, pluginSources: [{ name: './plugins/x', content: "process.env.HAJJ_CONTENT_CHANNEL = 'internal-review';" }] });
    expect(v.length).toBeGreaterThan(0);
  });
});

describe('bundle-time check does not trust values app.config can rewrite', () => {
  const refused = (env: Record<string, string>, launch: Record<string, string> | null) => {
    try {
      g.assertInternalReviewBuildAllowed(env, ROOT, launch);
      return false;
    } catch (e) {
      return /HAJJ_CONTENT_CHANNEL=internal-review refused/.test(String(e));
    }
  };
  const IR = { HAJJ_CONTENT_CHANNEL: 'internal-review' };
  it('EAS production is refused', () => {
    expect(refused({ ...IR, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' }, { ...IR, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' })).toBe(true);
  });
  it('app.config rewrote EAS_BUILD_PROFILE to development: refused (launch environment says production)', () => {
    expect(refused({ ...IR, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'development' }, { ...IR, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' })).toBe(true);
  });
  it('app.config deleted EAS_BUILD / EAS_BUILD_PROFILE: refused', () => {
    expect(refused({ ...IR }, { ...IR, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' })).toBe(true);
  });
  it('app.config set the channel itself: refused (the build environment never set it)', () => {
    expect(refused({ ...IR }, {})).toBe(true);
  });
  it('an EAS worker marker without an internal profile is refused, even when the launch environment cannot be read', () => {
    for (const k of ['EAS_BUILD_ID', 'EAS_BUILD_RUNNER', 'EAS_BUILD_PLATFORM', 'EAS_BUILD_WORKINGDIR']) {
      expect(refused({ ...IR, [k]: 'x' }, null)).toBe(true);
      expect(refused({ ...IR, [k]: 'x', EAS_BUILD_PROFILE: 'production' }, null)).toBe(true);
    }
  });
  it('still allowed: a local internal review bundle and the internal development profile, unchanged in-process', () => {
    expect(refused({ ...IR }, { ...IR })).toBe(false);
    const dev = { ...IR, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'development', EAS_BUILD_ID: 'b1' };
    expect(refused(dev, dev)).toBe(false);
  });
  it('the launch environment of this very process is read (Linux /proc/self/environ or macOS ps -E)', () => {
    if (process.platform !== 'linux' && process.platform !== 'darwin') return;
    const r = spawnSync(process.execPath, ['-e', `process.env.EAS_BUILD_PROFILE='changed'; console.log(JSON.stringify(require(${JSON.stringify(path.join(ROOT, 'scripts', 'checkContentChannel.js'))}).launchEnv()))`], {
      env: { PATH: process.env.PATH ?? '', EAS_BUILD_PROFILE: 'production' } as unknown as NodeJS.ProcessEnv,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(JSON.parse(r.stdout.trim())).toMatchObject({ EAS_BUILD_PROFILE: 'production' });
  });
});

describe('end to end: the app.config rewrite of review r3, in the process that loads metro.config.js', () => {
  const cleanEnv = (extra: Record<string, string>) => {
    const env: Record<string, string> = { ...(process.env as Record<string, string>) };
    for (const k of ['HAJJ_CONTENT_CHANNEL', 'EAS_BUILD', 'EAS_BUILD_PROFILE', 'UMRAH_ADS', 'EAS_BUILD_ID', 'EAS_BUILD_RUNNER', 'EAS_BUILD_PLATFORM', 'EAS_BUILD_WORKINGDIR']) delete env[k];
    return { ...env, ...extra } as NodeJS.ProcessEnv;
  };
  const loadMetroAfter = (rewrite: string, extra: Record<string, string>) =>
    spawnSync(process.execPath, ['-e', `${rewrite}\nprocess.chdir(${JSON.stringify(ROOT)}); require(${JSON.stringify(path.join(ROOT, 'metro.config.js'))}); console.log('LOADED')`], {
      env: cleanEnv(extra),
      encoding: 'utf8',
      timeout: 120_000,
    });
  it('EAS_BUILD=true EAS_BUILD_PROFILE=production, channel set and profile rewritten in-process: refused', () => {
    if (process.platform !== 'linux' && process.platform !== 'darwin') return;
    const r = loadMetroAfter(EVASION, { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' });
    expect(r.stdout).not.toMatch(/LOADED/);
    expect(r.stderr).toMatch(/HAJJ_CONTENT_CHANNEL=internal-review refused/);
  }, 180_000);
  it('the same rewrite with EAS_BUILD and EAS_BUILD_PROFILE also deleted in-process: refused', () => {
    if (process.platform !== 'linux' && process.platform !== 'darwin') return;
    const r = loadMetroAfter(`${EVASION}delete process.env.EAS_BUILD; delete process.env.EAS_BUILD_PROFILE;`, { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' });
    expect(r.stdout).not.toMatch(/LOADED/);
    expect(r.stderr).toMatch(/HAJJ_CONTENT_CHANNEL=internal-review refused/);
  }, 180_000);
  it('a production EAS bundle with no rewrite still loads (release channel)', () => {
    const r = loadMetroAfter('', { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' });
    expect(r.stdout).toMatch(/LOADED/);
  }, 180_000);
  it('the edited project fails the pre-bundle check and the plain guard (exit 1)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-r3-guard-'));
    try {
      fs.writeFileSync(path.join(dir, 'eas.json'), JSON.stringify(eas));
      fs.writeFileSync(path.join(dir, 'app.config.ts'), EVASION + base);
      const script = path.join(ROOT, 'scripts', 'checkContentChannel.js');
      const env = cleanEnv({ EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' });
      const plain = spawnSync(process.execPath, [script, dir], { env, encoding: 'utf8', timeout: 60_000 });
      const pre = spawnSync(process.execPath, [script, '--pre-bundle', dir], { env, encoding: 'utf8', timeout: 60_000 });
      expect(plain.status).toBe(1);
      expect(plain.stdout).not.toMatch(/CONTENT_CHANNEL_GUARD_OK/);
      expect(pre.status).toBe(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});

describe('blocking pre-bundle step', () => {
  it('runs as the EAS pre-install hook and in scripts/build-release.sh before prebuild', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['eas-build-pre-install']).toBe('node scripts/checkContentChannel.js --pre-bundle');
    const sh = fs.readFileSync(path.join(ROOT, 'scripts', 'build-release.sh'), 'utf8');
    const at = sh.indexOf('node scripts/checkContentChannel.js --pre-bundle');
    expect(at).toBeGreaterThan(sh.indexOf('export UMRAH_ADS=production'));
    expect(at).toBeLessThan(sh.indexOf('npx expo prebuild'));
  });
  it('the repository passes it', () => {
    expect(g.projectViolations(ROOT)).toEqual([]);
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'checkContentChannel.js'), '--pre-bundle', ROOT], { encoding: 'utf8', timeout: 60_000 });
    expect(r.status).toBe(0);
  }, 60_000);
});
