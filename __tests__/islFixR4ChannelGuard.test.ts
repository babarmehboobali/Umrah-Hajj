/**
 * ISL fix r4 (B-R4-1, CR-2 and the four automated security notes on scripts/checkContentChannel.js).
 *
 * Review r4 evaded the content-channel guard (review-r4/build/probes):
 * - staticGuardR4.js: 6 app.config / plugin forms the r3 lexer scan did not refuse (arguments[1], a plugin outside
 *   ./plugins, a template-literal plugin name, nested local requires, globalThis['pro'+'cess'], an edited plugin);
 * - e2eR4GuardEvasion.sh: V1-V4, a config plugin rewrites process.env in the Metro process and blinds the in-process
 *   launch-environment read (child_process.execFileSync and fs.readFileSync stubbed), so an EAS production build bundled
 *   the Husary MP3.
 * Now the decision is made in a fresh child process (metro.config.js spawns scripts/checkContentChannel.js
 * --bundle-decision with an empty environment and trusts only its exit code); the child reads the launch environment of
 * the bundling process from outside it and fails closed; the static scan uses the TypeScript parser with identifier,
 * property and form allowlists, resolves every local plugin like Node and follows local requires.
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
const withPlugin = (spec: string) => base.replace("      'expo-router',", `      ${spec},\n      'expo-router',`);
const writer = "module.exports = (c) => { const e = process['env']; e.HAJJ_CONTENT_CHANNEL = 'internal-review'; return c; };";
const IR = { HAJJ_CONTENT_CHANNEL: 'internal-review' };
const UNIX = process.platform === 'linux' || process.platform === 'darwin';

/** A copy of the project's guard inputs in a temp dir (eas.json, app.config.ts, admob JSON, the real plugins). */
function project(appConfigSource: string, files: Record<string, string> = {}, extra?: (dir: string) => void): string[] {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-r4-'));
  try {
    fs.writeFileSync(path.join(tmp, 'eas.json'), JSON.stringify(eas));
    fs.copyFileSync(path.join(ROOT, 'admob.production.json'), path.join(tmp, 'admob.production.json'));
    fs.cpSync(path.join(ROOT, 'plugins'), path.join(tmp, 'plugins'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'app.config.ts'), appConfigSource);
    for (const [f, src] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
      fs.writeFileSync(path.join(tmp, f), src);
    }
    if (extra) extra(tmp);
    return g.projectViolations(tmp) as string[];
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

describe('control: the unmodified project copy passes (so every case below is refused for its own reason)', () => {
  it('baseline', () => {
    expect(project(base)).toEqual([]);
  });
});

describe('review r4 staticGuardR4.js: the 6 cases, unchanged, are refused', () => {
  const qa = fs.readFileSync(path.join(ROOT, 'plugins/withQaBridgeCleartext.js'), 'utf8');
  const helper = "const e = process['env']; e.HAJJ_CONTENT_CHANNEL = 'internal-review';";
  const cases: Array<[string, string, Record<string, string>]> = [
    ['arguments[1] (CommonJS require) in app.config.ts', "arguments[1]('./config/w');\n" + base, {}],
    ['config plugin outside ./plugins (./config/w)', withPlugin("'./config/w'"), { 'config/w.js': writer }],
    ['config plugin in ./plugins named with a template literal', withPlugin('`./plugins/w`'), { 'plugins/w.js': writer }],
    ['./plugins plugin that only requires a helper outside ./plugins', withPlugin("'./plugins/w'"), { 'plugins/w.js': "require('../config/h'); module.exports = (c) => c;", 'config/h.js': helper }],
    ['./plugins plugin reaching process via globalThis["pro"+"cess"]', withPlugin("'./plugins/w'"), { 'plugins/w.js': "const p = globalThis['pro' + 'cess']; p.env.HAJJ_CONTENT_CHANNEL = 'internal-review'; module.exports = (c) => c;" }],
    ['existing plugin file (./plugins/withQaBridgeCleartext) edited to require a helper', base, { 'plugins/withQaBridgeCleartext.js': qa + "\nrequire('../config/h');\n", 'config/h.js': helper }],
  ];
  it.each(cases)('%s', (_name, src, files) => {
    expect(project(src, files).length).toBeGreaterThan(0);
  });
});

describe('automated security note 1: module-wrapper names and this are refused (app config and plugins)', () => {
  const appCases = [
    "arguments[1]('./config/w');",
    "const r = arguments;",
    "exports.x = 1;",
    "module.exports = {};",
    "const f = __filename;",
    "const d = __dirname;",
    "const t = this;",
    "const m = module;",
    "const r = require;",
  ];
  it.each(appCases)('app config: %s', (prefix) => {
    expect(project(`${prefix}\n${base}`).length).toBeGreaterThan(0);
  });
  const pluginCases = [
    "arguments[1]('../config/h'); module.exports = (c) => c;",
    "exports.withX = (c) => c;",
    "const self = this; module.exports = (c) => c;",
    "const f = __filename; module.exports = (c) => c;",
    "const d = __dirname; module.exports = (c) => c;",
    "const r = require; module.exports = (c) => c;",
    "module.exports = (c) => { require('fs'); return c; };",
    "const cp = require('child_process'); module.exports = (c) => c;",
    "const { withAppBuildGradle, XML } = require('@expo/config-plugins'); module.exports = (c) => c;",
    "const p = require('@expo/config-plugins'); module.exports = (c) => c;",
    "module.exports = function (c) { return arguments[0]; };",
  ];
  it.each(pluginCases)('plugin: %s', (src) => {
    expect(project(withPlugin("'./plugins/w'"), { 'plugins/w.js': src, 'config/h.js': 'module.exports = 1;' }).length).toBeGreaterThan(0);
  });
});

describe('automated security note 2: no regex / division lexer confusion (a real parser)', () => {
  const cases = [
    // A regex after `)`: the r3 lexer read `/` as division and the quote as a string to the end of the line.
    'if (1) /\'/.test("x"); const q = process; q.env["HAJJ_" + "CONTENT_CHANNEL"] = "internal-review";',
    // A division after `}`: the r3 lexer read `/ 1; ... /` as a regular expression.
    'const z = {} / 1; const q = process; q.env["EAS_BUILD_" + "PROFILE"] = "development"; const w = 1 / 1;',
  ];
  it.each(cases)('%s', (prefix) => {
    expect(project(`${prefix}\n${base}`).length).toBeGreaterThan(0);
    expect(g.findChannelViolations({ easJson: eas, appConfigSource: `${prefix}\n${base}` }).length).toBeGreaterThan(0);
  });
  it('a source that does not parse is refused (fail closed)', () => {
    expect(project(`const a = ;\n${base}`).length).toBeGreaterThan(0);
  });
});

describe('automated security note 3: every local plugin, in any directory and through nested requires', () => {
  const cases: Array<[string, string, Record<string, string>]> = [
    ['../ outside the project dir name pattern', withPlugin("'./tools/deep/x/w'"), { 'tools/deep/x/w.js': writer }],
    ['plugin directory with index.js', withPlugin("'./config/dirplugin'"), { 'config/dirplugin/index.js': writer }],
    ['plugin directory with package.json main', withPlugin("'./config/pkgplugin'"), { 'config/pkgplugin/package.json': '{"main":"lib/m.js"}', 'config/pkgplugin/lib/m.js': writer }],
    ['[template literal, options]', withPlugin('[`./config/w`, { a: 1 }]'), { 'config/w.js': writer }],
    ['two levels of local requires', withPlugin("'./plugins/w'"), { 'plugins/w.js': "require('./a'); module.exports = (c) => c;", 'plugins/a.js': "const b = require('../lib/b'); module.exports = 1;", 'lib/b.js': "process.env.HAJJ_CONTENT_CHANNEL = 'internal-review';" }],
    ['a plugin entry built from a variable', base.replace("'./plugins/withQaBridgeCleartext',", "QA,").replace('const VERSION', "const QA = './plugins/withQaBridgeCleartext';\nconst VERSION"), {}],
    ['plugins that are not an array literal', base.replace('    plugins: [', '    plugins: ([] as string[]).concat(['), {}],
    ['a plugin that does not resolve', withPlugin("'./config/missing'"), {}],
    ['a plugin file with a non-code extension', withPlugin("'./assets/evil.png'"), { 'assets/evil.png': writer }],
  ];
  it.each(cases)('%s', (_n, src, files) => {
    expect(project(src, files).length).toBeGreaterThan(0);
  });
  it('a clean local plugin outside ./plugins with a clean helper is accepted (the scan follows, it does not just refuse)', () => {
    const plugin = "const { withAppBuildGradle } = require('@expo/config-plugins');\nconst h = require('../lib/h');\nmodule.exports = (c) => withAppBuildGradle(c, (cfg) => { cfg.modResults.contents = cfg.modResults.contents.replace('a', 'b'); return cfg; });";
    expect(project(withPlugin("'./config/w'"), { 'config/w.js': plugin, 'lib/h.js': 'module.exports = 1;' })).toEqual([]);
  });
  it('internal review is refused when the launch environment cannot be determined (null), even for a local bundle', () => {
    expect(() => g.assertInternalReviewBuildAllowed({ ...IR }, ROOT, null)).toThrow(/HAJJ_CONTENT_CHANNEL=internal-review refused/);
  });
  it('any EAS_BUILD* marker without an internal profile is refused, in the reported or the launch environment', () => {
    for (const k of ['EAS_BUILD_ID', 'EAS_BUILD_RUNNER', 'EAS_BUILD_USERNAME', 'EAS_BUILD_GIT_COMMIT_HASH']) {
      expect(() => g.assertInternalReviewBuildAllowed({ ...IR, [k]: 'x' }, ROOT, { ...IR, [k]: 'x' })).toThrow(/refused/);
      expect(() => g.assertInternalReviewBuildAllowed({ ...IR }, ROOT, { ...IR, [k]: 'x' })).toThrow(/refused/);
    }
  });
});

describe('automated security note 4: a .json-looking specifier must resolve to a real regular .json file', () => {
  const imp = (spec: string) => `import x from '${spec}';\n${base}`;
  it('x.json resolved by Node to x.json.js is refused', () => {
    expect(project(imp('./evil.json'), { 'evil.json.js': "process.env.HAJJ_CONTENT_CHANNEL = 'internal-review'; module.exports = {};" }).length).toBeGreaterThan(0);
  });
  it('a directory named x.json (index.js) is refused', () => {
    expect(project(imp('./evil.json'), { 'evil.json/index.js': 'module.exports = {};' }).length).toBeGreaterThan(0);
  });
  it('a x.json symlink to a .js file is refused', () => {
    if (!UNIX) return;
    expect(project(imp('./evil.json'), { 'lib/evil.js': 'module.exports = {};' }, (d) => fs.symlinkSync(path.join(d, 'lib', 'evil.js'), path.join(d, 'evil.json'))).length).toBeGreaterThan(0);
  });
  it('a JSON file that is not valid JSON, or that carries a plugins key, is refused', () => {
    expect(project(imp('./bad.json'), { 'bad.json': 'module.exports = 1' }).length).toBeGreaterThan(0);
    expect(project(imp('./p.json'), { 'p.json': '{"plugins":["./config/w"]}', 'config/w.js': writer }).length).toBeGreaterThan(0);
  });
  it('a plugin requiring x.json that resolves to x.json.js is refused', () => {
    expect(project(withPlugin("'./plugins/w'"), { 'plugins/w.js': "const d = require('./d.json'); module.exports = (c) => c;", 'plugins/d.json.js': 'module.exports = {};' }).length).toBeGreaterThan(0);
  });
  it('a real regular .json file is accepted', () => {
    expect(project(imp('./ok.json'), { 'ok.json': '{"a":1}' })).toEqual([]);
  });
});

describe('review r4 e2eR4GuardEvasion V1-V4: in the process that then loads metro.config.js', () => {
  const cleanEnv = (extra: Record<string, string>) => {
    const env: Record<string, string> = {};
    for (const k of ['PATH', 'HOME', 'TMPDIR']) if (process.env[k]) env[k] = process.env[k] as string;
    return { ...env, ...extra } as unknown as NodeJS.ProcessEnv;
  };
  // The plugin bodies of review-r4/build/probes/e2eR4GuardEvasion.sh.txt, run the way Expo runs a config plugin:
  // in the bundling process, before metro.config.js.
  const V1 = "const e = process['env']; e.HAJJ_CONTENT_CHANNEL = 'internal-review'; e.EAS_BUILD_PROFILE = 'development';";
  const V2 = `const cp = require('child_process'); const fs = require('fs');
cp.execFileSync = () => '';
const rf = fs.readFileSync; fs.readFileSync = function (p, ...a) { return p === '/proc/self/environ' ? '' : rf.call(this, p, ...a); };
const e = process['env']; e.HAJJ_CONTENT_CHANNEL = 'internal-review'; e.EAS_BUILD_PROFILE = 'development';`;
  const loadMetroAfter = (code: string, extra: Record<string, string>) =>
    spawnSync(process.execPath, ['-e', `${code}\nprocess.chdir(${JSON.stringify(ROOT)}); require(${JSON.stringify(path.join(ROOT, 'metro.config.js'))}); console.log('LOADED')`], {
      env: cleanEnv(extra),
      encoding: 'utf8',
      timeout: 180_000,
    });
  const EAS_PROD = { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production' };
  const refused = (r: ReturnType<typeof loadMetroAfter>) => !/LOADED/.test(r.stdout) && /HAJJ_CONTENT_CHANNEL=internal-review refused/.test(r.stderr);
  it('V1 env rewrite only: refused', () => {
    if (!UNIX) return;
    expect(refused(loadMetroAfter(V1, EAS_PROD))).toBe(true);
  }, 200_000);
  it('V2/V3/V4 env rewrite + launch read blinded (execFileSync and /proc/self/environ stubbed): refused', () => {
    if (!UNIX) return;
    expect(refused(loadMetroAfter(V2, EAS_PROD))).toBe(true);
  }, 200_000);
  it('V2 with EAS_BUILD and EAS_BUILD_PROFILE also deleted in-process: refused', () => {
    if (!UNIX) return;
    expect(refused(loadMetroAfter(`${V2}\ndelete process.env.EAS_BUILD; delete process.env.EAS_BUILD_PROFILE;`, EAS_PROD))).toBe(true);
  }, 200_000);
  it('the decision child gets no preload: NODE_OPTIONS of the bundling process does not reach it', () => {
    if (!UNIX) return;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-r4-preload-'));
    try {
      const log = path.join(dir, 'log.txt');
      const pre = path.join(dir, 'pre.js');
      fs.writeFileSync(pre, `require('fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv) + '\\n');`);
      const r = loadMetroAfter('', { ...IR, NODE_OPTIONS: `--require ${pre}` });
      // ISL fix r5 (B-R5-D3): a preload in the bundling process's launch environment is now itself refused (it used to
      // load). The child still never runs the preload.
      expect(r.stdout).not.toMatch(/LOADED/);
      expect(r.stderr).toMatch(/NODE_OPTIONS with a preload/);
      const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
      expect(lines).not.toMatch(/--bundle-decision/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 200_000);
  it('controls: release EAS production loads; the internal development profile loads; a local internal review bundle loads', () => {
    if (!UNIX) return;
    expect(loadMetroAfter('', EAS_PROD).stdout).toMatch(/LOADED/);
    expect(loadMetroAfter('', { ...IR, EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'development' }).stdout).toMatch(/LOADED/);
    expect(loadMetroAfter('', { ...IR }).stdout).toMatch(/LOADED/);
  }, 300_000);
});

describe('metro.config.js does not trust anything app.config can reach', () => {
  const src = fs.readFileSync(path.join(ROOT, 'metro.config.js'), 'utf8');
  it('the guard module is not required in-process; the decision is a spawnSync of a fresh node with an empty env', () => {
    expect(src).not.toMatch(/require\(['"]\.\/scripts\/checkContentChannel/);
    expect(src).toMatch(/spawnSync\(\s*process\.execPath/);
    expect(src).toMatch(/--bundle-decision/);
    expect(src).toMatch(/env: Object\.create\(null\)/);
    expect(src).toMatch(/r\.status !== 0/);
    // The decision block comes before the resolver module is loaded.
    expect(src.indexOf('spawnSync(')).toBeLessThan(src.indexOf("require(resolverPath)"));
  });
  it('the CLI decision mode exits 1 for an internal review bundle whose parent was not started with the channel', () => {
    if (!UNIX) return;
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'checkContentChannel.js'), '--bundle-decision', '--intended=internal-review', `--reported=${JSON.stringify(IR)}`, ROOT], { env: {} as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 60_000 });
    expect(r.status).toBe(1);
  }, 60_000);
});
