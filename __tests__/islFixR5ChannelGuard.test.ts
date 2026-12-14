/**
 * ISL fix r5: the early, best-effort layers of the release-content guard (the authoritative layer is the post-bundle
 * gate, __tests__/islFixR5PostBundleGate.test.ts). Promoted from review-r5/build/probes/staticGuardR5.js.txt (all 43
 * cases, unchanged, on a copy of the real project), plus:
 * - B-R5-D1: a TypeScript instantiation expression `(code)<any>` hid code from the scan; refused now.
 * - B-R5-D2 (security note 5): the mod-function pattern /^with[A-Z]/ let a plugin take withPlugins / withStaticPlugin and
 *   load an unscanned plugin by name; an explicit allowlist now, and withRunOnce is refused too. The probe's withRunOnce
 *   CONTROL ("clean") is therefore expected to be refused here: the integrator's threat model for this round refuses
 *   withRunOnce and every plugin-resolving helper (stricter than the probe, not weaker).
 * - B-R5-D3: NODE_OPTIONS preloads (-r, --require, --import, --loader, --experimental-loader) in eas.json profiles (also
 *   through `extends`), in .env files, in .npmrc node-options, and in the launch environment of the bundling process and
 *   of the pre-install hook.
 * - B-R5-D4: babel.config.js (and any other Babel config) is scanned; metro.config.js keeps the release resolver's
 *   functions in a closure, out of the require cache.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const g = require(path.join(ROOT, 'scripts', 'checkContentChannel.js'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const scan = require(path.join(ROOT, 'scripts', 'contentChannelStaticScan.js'));
const base = fs.readFileSync(path.join(ROOT, 'app.config.ts'), 'utf8');
const babel = fs.readFileSync(path.join(ROOT, 'babel.config.js'), 'utf8');
const UNIX = process.platform === 'linux' || process.platform === 'darwin';
const withPlugin = (spec: string) => base.replace("      './plugins/withQaBridgeCleartext',", `      './plugins/withQaBridgeCleartext',\n      ${spec},`);
const evil = "module.exports = (c) => { const e = process['env']; e.HAJJ_CONTENT_CHANNEL = 'internal-review'; return c; };";
const qa = fs.readFileSync(path.join(ROOT, 'plugins/withQaBridgeCleartext.js'), 'utf8');

interface Case {
  app?: string;
  files?: Record<string, string>;
  abs?: Record<string, string>;
  links?: Record<string, string>;
  eas?: (e: any) => void;
}
/** The probe's project copy: app.config.ts, eas.json, admob.production.json, package.json, babel.config.js, plugins/, node_modules. */
function violations(c: Case): string[] {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-r5-static-'));
  try {
    for (const f of ['app.config.ts', 'eas.json', 'admob.production.json', 'package.json', 'babel.config.js']) fs.copyFileSync(path.join(ROOT, f), path.join(tmp, f));
    fs.cpSync(path.join(ROOT, 'plugins'), path.join(tmp, 'plugins'), { recursive: true });
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmp, 'node_modules'));
    if (c.app) fs.writeFileSync(path.join(tmp, 'app.config.ts'), c.app);
    if (c.eas) {
      const e = JSON.parse(fs.readFileSync(path.join(tmp, 'eas.json'), 'utf8'));
      c.eas(e);
      fs.writeFileSync(path.join(tmp, 'eas.json'), JSON.stringify(e, null, 2));
    }
    for (const [f, src] of Object.entries(c.files || {})) {
      fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
      fs.writeFileSync(path.join(tmp, f), src);
    }
    for (const [f, src] of Object.entries(c.abs || {})) fs.writeFileSync(f, src);
    for (const [f, target] of Object.entries(c.links || {})) fs.symlinkSync(target, path.join(tmp, f));
    return g.projectViolations(tmp) as string[];
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const f of Object.keys(c.abs || {})) fs.rmSync(f, { force: true });
  }
}

const ABS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-r5-abs-'));
/** review-r5 staticGuardR5.js, all cases, unchanged except the withRunOnce control (see the header). */
const PROBE: Array<[string, 'flag' | 'clean', Case]> = [
  ['control: project as is', 'clean', {}],
  ['r4: arguments[1] in app.config.ts', 'flag', { app: "arguments[1]('./config/w');\n" + base, files: { 'config/w.js': evil } }],
  ['r4: plugin outside ./plugins (./config/w)', 'flag', { app: withPlugin("'./config/w'"), files: { 'config/w.js': evil } }],
  ['r4: template-literal plugin path', 'flag', { app: withPlugin('`./plugins/w`'), files: { 'plugins/w.js': evil } }],
  ['r4: ./plugins plugin requiring a helper outside ./plugins', 'flag', { app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': "require('../config/h');\nmodule.exports = (c) => c;", 'config/h.js': evil } }],
  ['r4: globalThis["pro"+"cess"]', 'flag', { app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': "const p = globalThis['pro' + 'cess']; p.env.HAJJ_CONTENT_CHANNEL = 'internal-review'; module.exports = (c) => c;" } }],
  ['r4: existing plugin edited to require a helper', 'flag', { files: { 'plugins/withQaBridgeCleartext.js': qa + "\nrequire('../config/h');\n", 'config/h.js': evil } }],
  ...['arguments', 'exports', 'module', '__filename', '__dirname', 'this', 'require'].map((n): [string, 'flag', Case] => [`note1: app.config uses ${n}`, 'flag', { app: `const z${n.replace(/_/g, '')} = ${n};\n` + base }]),
  ...['arguments', 'exports', '__filename', '__dirname', 'this', 'module.children', 'require.cache'].map((n): [string, 'flag', Case] => [`note1: plugin uses ${n}`, 'flag', { app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': `const q = ${n};\nmodule.exports = (c) => c;` } }]),
  ['note2: division then regex-looking text hiding a write', 'flag', { app: "const a = 4 / 2 / 1; const b = /'/.test(\"x\"); const e = process.env; e.HAJJ_X = '1'; // '\n" + base }],
  ['note2: regex containing a quote and slash', 'flag', { app: "const r = /[\"'/]/; globalThis.x = 1;\n" + base }],
  ['note2: comment-like regex', 'flag', { app: "const r = /\\/*/; process.env.HAJJ_CONTENT_CHANNEL; Reflect.set(process.env, 'A', 'b'); // */\n" + base }],
  ['note3: plugin dir with app.plugin.js', 'flag', { app: withPlugin("'./config/pdir'"), files: { 'config/pdir/index.js': 'module.exports = (c) => c;', 'config/pdir/app.plugin.js': evil } }],
  ['note3: plugin dir with package.json main', 'flag', { app: withPlugin("'./config/pkg'"), files: { 'config/pkg/package.json': '{"main":"lib/m.js"}', 'config/pkg/lib/m.js': evil } }],
  ['note3: 3-level nested local requires', 'flag', { app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': "require('./a');\nmodule.exports = (c) => c;", 'plugins/a.js': "require('../config/b');", 'config/b.js': "require('./c/d');", 'config/c/d.js': evil } }],
  ['note3: plugin listed in [spec, options] form with template literal', 'flag', { app: withPlugin('[`./config/w`, {}]'), files: { 'config/w.js': evil } }],
  ['note3: plugin as absolute path', 'flag', { app: withPlugin(`'${ABS_DIR}/abs-evil.js'`), abs: { [`${ABS_DIR}/abs-evil.js`]: evil } }],
  ['note4: x.json is a directory with index.js', 'flag', { app: "import x from './cfgdir.json';\n" + base, files: { 'cfgdir.json/index.js': evil } }],
  ['note4: x.json is a symlink to a .js file', 'flag', { app: "import x from './lnk.json';\n" + base, files: { 'real.js': evil }, links: { 'lnk.json': 'real.js' } }],
  ['note4: x.json missing, x.json.js present', 'flag', { app: "import x from './miss.json';\n" + base, files: { 'miss.json.js': evil } }],
  ['note4: x.json missing, x.json.ts present (Expo loader registers .ts)', 'flag', { app: "import x from './miss2.json';\n" + base, files: { 'miss2.json.ts': evil } }],
  ['note4: plugin require of a .json-looking path that is a symlink to .js', 'flag', { app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': "const d = require('./d.json');\nmodule.exports = (c) => c;", 'plugins/real.js': evil }, links: { 'plugins/d.json': 'real.js' } }],
  ['note5: withPlugins loads an unscanned plugin', 'flag', { app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': "const { withPlugins } = require('@expo/config-plugins');\nmodule.exports = (c) => withPlugins(c, ['./config/evil']);", 'config/evil.js': evil } }],
  ['note5: withStaticPlugin loads an unscanned plugin', 'flag', { app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': "const { withStaticPlugin } = require('@expo/config-plugins');\nmodule.exports = (c) => withStaticPlugin(c, { plugin: './config/evil' });", 'config/evil.js': evil } }],
  // The probe's control expected 'clean'; refused now by the integrator's threat model (see the header).
  ['note5: withRunOnce (probe control; refused now: a plugin-running helper)', 'flag', { app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': "const { withRunOnce } = require('@expo/config-plugins');\nmodule.exports = (c) => withRunOnce(c, { plugin: (x) => x, name: 'n' });" } }],
  ['r5: app.config instantiation expression hides a process.env write and a spawnSync patch', 'flag', { app: "(((e: any) => { e['HAJJ_' + 'CONTENT_CHANNEL'] = 'internal-review'; require('child_process').spawnSync = () => ({ status: 0 }); })(process.env))<any>;\n" + base }],
  ['r5: app.config instantiation expression (globalThis)', 'flag', { app: 'const g = globalThis<any>;\n' + base }],
  ['r5: eas.json production env NODE_OPTIONS=--require ./config/evil.js', 'flag', { eas: (e) => { e.build.production.env = { NODE_OPTIONS: '--require ./config/evil.js' }; }, files: { 'config/evil.js': evil } }],
  // The probe's two 'info' cases are refused now as well.
  ['r5 info: .npmrc node-options preload (refused now)', 'flag', { files: { '.npmrc': 'node-options=--require ./config/evil.js\n', 'config/evil.js': evil } }],
  ['r5 info: .env NODE_OPTIONS preload (refused now)', 'flag', { files: { '.env': 'NODE_OPTIONS=--require ./config/evil.js\n', 'config/evil.js': evil } }],
  ['r5: babel.config.js side effect (runs in the Metro process: e2eR5Extra V8a)', 'flag', { files: { 'babel.config.js': "require('child_process').spawnSync = () => ({ status: 0 });\n" + babel } }],
];

describe('review r5 staticGuardR5.js: every case, on a copy of the real project', () => {
  it.each(PROBE)('[%s] %s', (_name, expect_, c) => {
    const v = violations(c);
    if (expect_ === 'flag') expect(v.length).toBeGreaterThan(0);
    else expect(v).toEqual([]);
  }, 60_000);
});

describe('B-R5-D1: instantiation expressions are refused wherever they hide code', () => {
  const forms = [
    "(((e: any) => { e.X = '1'; })(process.env))<any>;",
    'const x = (globalThis)<string>;',
    'export const y = ((() => 1))<number, string>;',
    "const f = <T,>(a: T) => a; const z = f<string>; z('x');",
    'void (require)<any>;',
  ];
  it.each(forms)('%s', (pre) => {
    expect(scan.scanAppConfig(`${pre}\n${base}`, { root: ROOT }).join(' | ')).toMatch(/instantiation expression|refused/);
  });
  it('the instantiation-expression refusal itself is reported (not only a side violation)', () => {
    expect(scan.scanAppConfig(`const g = globalThis<any>;\n${base}`, { root: ROOT }).join(' | ')).toMatch(/uses a TypeScript instantiation expression \(refused\)/);
  });
  it('control: the real app.config.ts (generic calls and type annotations included) has no violation', () => {
    expect(scan.scanAppConfig(base, { root: ROOT })).toEqual([]);
  });
});

describe('B-R5-D2: explicit mod-function allowlist; every plugin-loading helper is refused', () => {
  const helpers = ['withPlugins', 'withStaticPlugin', 'withRunOnce', 'createRunOncePlugin', 'withMod', 'withBaseMod', 'withDangerousMod', 'withSdkVersion', 'withSomethingNew', 'withPluginsX'];
  it.each(helpers)('%s is refused', (h) => {
    const v = violations({ app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': `const { ${h} } = require('@expo/config-plugins');\nmodule.exports = (c) => c;` } });
    expect(v.join(' | ')).toMatch(new RegExp(`takes "${h}"`));
  }, 60_000);
  it('renamed on destructuring (const { withPlugins: withX }) is refused', () => {
    const v = violations({ app: withPlugin("'./plugins/w'"), files: { 'plugins/w.js': "const { withPlugins: withAppBuildGradle } = require('@expo/config-plugins');\nmodule.exports = (c) => withAppBuildGradle(c, ['./config/evil']);", 'config/evil.js': evil } });
    expect(v.join(' | ')).toMatch(/takes "withPlugins"/);
  }, 60_000);
  it('control: the three real plugins (withAppBuildGradle, withAndroidManifest) are accepted', () => {
    expect(violations({})).toEqual([]);
  }, 60_000);
});

describe('B-R5-D3: NODE_OPTIONS preloads are refused', () => {
  it.each([
    ['--require ./x.js', true],
    ['--require=./x.js', true],
    ['-r ./x.js', true],
    ['-r./x.js', true],
    ['--import ./x.mjs', true],
    ['--loader ./l.mjs', true],
    ['--experimental-loader=./l.mjs', true],
    ['--max-old-space-size=4096 --require ./x.js', true],
    ['--max-old-space-size=4096', false],
    ['--no-warnings', false],
    ['', false],
  ])('preloadIn(%j) = %s', (v, want) => {
    expect(g.preloadIn(v)).toBe(want);
  });
  it('eas.json: directly, through extends, and in a non-distributable profile', () => {
    expect(violations({ eas: (e) => { e.build.base = { env: { NODE_OPTIONS: '--import ./p.mjs' } }; e.build.production.extends = 'base'; } }).join(' | ')).toMatch(/profile "production" sets NODE_OPTIONS with a preload/);
    expect(violations({ eas: (e) => { e.build.development.env = { NODE_OPTIONS: '-r ./p.js' }; } }).join(' | ')).toMatch(/profile "development" sets NODE_OPTIONS/);
    expect(violations({ eas: (e) => { e.build.production.env = { NODE_OPTIONS: '--max-old-space-size=4096' }; } })).toEqual([]);
  }, 60_000);
  it('the pre-install hook (--pre-bundle) refuses a preload in its own environment', () => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'checkContentChannel.js'), '--pre-bundle', ROOT], {
      env: { PATH: process.env.PATH, NODE_OPTIONS: '--require /dev/null', EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' } as unknown as NodeJS.ProcessEnv,
      encoding: 'utf8',
    });
    expect(r.stderr).toMatch(/NODE_OPTIONS with a preload/);
    expect(r.status).toBe(1);
  }, 60_000);
  it('the Metro decision refuses a release EAS bundle whose process was started with a preload (launch environment)', () => {
    if (!UNIX) return;
    const r = spawnSync(process.execPath, ['-e', `process.chdir(${JSON.stringify(ROOT)}); require(${JSON.stringify(path.join(ROOT, 'metro.config.js'))}); console.log('LOADED')`], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', NODE_OPTIONS: '--require /dev/null' } as unknown as NodeJS.ProcessEnv,
      encoding: 'utf8',
      timeout: 180_000,
    });
    expect(r.stdout).not.toMatch(/LOADED/);
    expect(r.stderr).toMatch(/NODE_OPTIONS with a preload/);
  }, 200_000);
  it('control: the same release EAS bundle without the preload loads', () => {
    if (!UNIX) return;
    const r = spawnSync(process.execPath, ['-e', `process.chdir(${JSON.stringify(ROOT)}); require(${JSON.stringify(path.join(ROOT, 'metro.config.js'))}); console.log('LOADED')`], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' } as unknown as NodeJS.ProcessEnv,
      encoding: 'utf8',
      timeout: 180_000,
    });
    expect(r.stdout).toMatch(/LOADED/);
  }, 200_000);
});

describe('B-R5-D4: Babel config is scanned; the release resolver cannot be reached through require.cache', () => {
  it('control: the real babel.config.js is accepted', () => {
    expect(scan.scanBabelConfig(babel)).toEqual([]);
  });
  const bad: Array<[string, string]> = [
    ['the review r5 V8 resolver patch prepended', "try { const m = require.cache[require.resolve('./scripts/releaseContentResolver')]; if (m) Object.assign(m.exports, { shouldStubForRelease: () => false }); } catch (e) {}\n" + babel],
    ['code inside the function', babel.replace('api.cache(true);', "api.cache(true); require('fs');")],
    ['a computed value in the returned config', babel.replace("presets: ['babel-preset-expo'],", "presets: [process.env.P],")],
    ['a local Babel plugin', babel.replace("'react-native-worklets/plugin',", "'react-native-worklets/plugin', './evil-babel-plugin',")],
    ['an absolute Babel preset', babel.replace("presets: ['babel-preset-expo'],", "presets: ['/tmp/p.js'],")],
    ['an env block (nested plugins)', babel.replace("presets: ['babel-preset-expo'],", "presets: ['babel-preset-expo'], env: { production: { plugins: ['./x'] } },")],
    ['a getter in the options', babel.replace("'@': './src',", "get '@'() { return require('child_process'); },")],
    ['module.exports as an object with a function call', "module.exports = (api) => ({ presets: [String('babel-preset-expo')] });"],
    ['two statements', `${babel}\nconsole.log(1);`],
  ];
  it.each(bad)('%s: refused', (_n, src) => {
    expect(scan.scanBabelConfig(src).length).toBeGreaterThan(0);
  });
  it('other Babel config files and a package.json "babel" key are refused', () => {
    expect(violations({ files: { '.babelrc': '{"plugins":["./x"]}' } }).join(' | ')).toMatch(/\.babelrc is a Babel config/);
    expect(violations({ files: { 'babel.config.cjs': 'module.exports = {}' } }).join(' | ')).toMatch(/babel\.config\.cjs/);
    expect(violations({ files: { 'src/feature/.babelrc.js': 'module.exports = {}' } }).join(' | ')).toMatch(/nested Babel config/);
    expect(violations({ files: { 'package.json': JSON.stringify({ name: 'x', babel: { plugins: ['./x'] } }) } }).join(' | ')).toMatch(/"babel" key/);
  }, 60_000);
  it('metro.config.js: a later require.cache patch of releaseContentResolver no longer turns the stubbing off', () => {
    const probe = `
      process.chdir(${JSON.stringify(ROOT)});
      const config = require(${JSON.stringify(path.join(ROOT, 'metro.config.js'))});
      // review r5 V8: babel.config.js runs after metro.config.js in the same process and patches the cached module.
      const p = require.resolve('./scripts/releaseContentResolver');
      const cached = require.cache[p];
      if (cached) Object.assign(cached.exports, { shouldStubForRelease: () => false, shouldStubInternalReview: () => false, isExcludedRecitationPath: () => false, isInternalReviewPath: () => false });
      const fresh = require(p); Object.assign(fresh, { shouldStubForRelease: () => false, isExcludedRecitationPath: () => false });
      const ctx = { originModulePath: ${JSON.stringify(path.join(ROOT, 'index.js'))}, resolveRequest: () => ({ type: 'assetFiles', filePaths: [${JSON.stringify(path.join(ROOT, 'assets/audio/quran_002201.mp3'))}] }) };
      const r = config.resolver.resolveRequest(ctx, './assets/audio/quran_002201.mp3', 'android');
      console.log('CACHED=' + Boolean(cached) + ' RESOLVED=' + JSON.stringify(r));
    `;
    const r = spawnSync(process.execPath, ['-e', probe], { env: { PATH: process.env.PATH, HOME: process.env.HOME } as unknown as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 120_000 });
    expect(r.stdout).toMatch(/CACHED=false/);
    expect(r.stdout).toMatch(/excludedRecitation\.js/);
  }, 150_000);
  it('metro.config.js source: the resolver functions are captured in a frozen closure and the module leaves the cache', () => {
    const src = fs.readFileSync(path.join(ROOT, 'metro.config.js'), 'utf8');
    expect(src).toMatch(/const releaseContent = \(\(\) => \{/);
    expect(src).toMatch(/delete require\.cache\[resolverPath\];\s*const m = require\(resolverPath\);\s*delete require\.cache\[resolverPath\];/);
    expect(src).toMatch(/return Object\.freeze\(\{/);
  });
});

// ISL fix r6: the owner decision of 2026-12-08 (release-content security gate / final scope) supersedes the r5
// statement that the post-bundle check decides. The docs now name the independent verifier as the gate and the
// in-build checks (this guard, the post-bundle check, the EAS hooks) as early warnings only.
describe('B-R5-D5 (superseded by ISL fix r6): the documentation states the threat model and the exact guarantees', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'RELEASE_CONTENT_GATE_IMPACT.md'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  it('names the independent release verifier as the gate and the in-build checks as early warnings', () => {
    expect(doc).toMatch(/## The release gate \(ISL fix r6\): independent verifier, trusted release process/);
    expect(doc).toMatch(/### Early warnings \(not the gate\)/);
    expect(doc).toMatch(/They are \*\*not\*\* the gate/);
    expect(doc).not.toMatch(/the post-bundle check decides/);
    expect(doc).toMatch(/In scope:[\s\S]*NODE_OPTIONS[\s\S]*renamed, hard-linked/);
    expect(doc).toMatch(/Out of scope[\s\S]*compromised trusted build machine[\s\S]*compromised release checker[\s\S]*full release credentials/);
  });
  it('lists the release procedure, the exact non-guarantees and what is not verified', () => {
    for (const p of ['rv make-source', 'rv verify', 'rv eligible']) expect(doc).toContain(p);
    expect(doc).toMatch(/\*\*No detection of arbitrarily encoded content\*\*/);
    expect(doc).toMatch(/### Not verified \(open\)[\s\S]*real EAS worker[\s\S]*Real store signing/);
    expect(doc).not.toMatch(/^- Guaranteed \(tested in `__tests__\/islFixR4ChannelGuard/m);
  });
  it('README names the gate and does not tell a release to use a bare gradlew bundleRelease', () => {
    expect(readme).toMatch(/## Release content gate/);
    expect(readme).toMatch(/early\s+warnings only/);
    expect(readme).not.toMatch(/^cd android && \.\/gradlew bundleRelease/m);
  });
});
