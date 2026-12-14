/**
 * ISL fix r6: the bypasses that review r6 demonstrated, reproduced end to end against the independent release
 * verifier (release-verifier/rv). For each one the attack configuration is committed, the app's own early layers are
 * shown to be disabled by it (the npm hooks run as EAS runs them, with the profile environment), the artifact the attack
 * produces is built, and the verifier is run as the release procedure runs it. The artifact must get NO passing
 * record and must not be eligible for distribution.
 *
 * - B-R6-D1 (a): eas.json build.production.env.NODE_OPTIONS preload short-circuits both npm hooks.
 * - B-R6-D1 (b): .npmrc script-shell=/usr/bin/true turns both npm hooks into no-ops.
 * - C-R6-D1:     eas.json env PATH puts a fake `node` first that prints POST_BUNDLE_GATE_OK.
 * - B-R6-D2 (a): a ./plugins config plugin using only withAppBuildGradle gzips assets/audio and internalReview into
 *                the APK assets.
 * - B-R6-D2 (b): an .npmrc node-options preload encodes the export (gzip MP3, '+'-split fixture strings).
 * - babel.config.js tamper and withPlugins / withStaticPlugin injection.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { ROOT, Fixture, makeFixture, variant, rv, cleanEnv, sh, git, writeApk, apkEntries, excludedMp3, someFixtureStrings, HERMES_MAGIC } from './helpers/releaseVerifierFixture';

jest.setTimeout(900_000);

let fx: Fixture;
let out: string;
const EAS_ENV = { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'production', EAS_BUILD_PLATFORM: 'android' };

beforeAll(() => {
  fx = makeFixture();
  out = path.join(fx.tmp, 'out');
  fs.mkdirSync(out);
});

afterAll(() => {
  if (fx && process.env.KEEP_RV_FIXTURE !== '1') fs.rmSync(fx.tmp, { recursive: true, force: true });
});

/** A checkout of `sha` with this worktree's node_modules linked in (for running the app's npm hooks). */
function checkout(sha: string, name: string): string {
  const dir = path.join(fx.tmp, `co-${name}`);
  git(fx.repo, ['worktree', 'add', '-q', '--detach', dir, sha]);
  fs.symlinkSync(fs.realpathSync(path.join(ROOT, 'node_modules')), path.join(dir, 'node_modules'));
  return dir;
}

/** What the internal-review content looks like in a bypassed APK: the recording in res/raw and fixture text in the bundle. */
function bypassedApk(name: string, packed = false): string {
  const [a = '', b = ''] = someFixtureStrings(2);
  const hbc = Buffer.concat([HERMES_MAGIC, Buffer.alloc(32), Buffer.from(`${a}ـ${b}ـ`, 'utf16le')]);
  const extra = packed
    ? [
        { name: 'assets/quran_002201.mp3.bin', data: zlib.gzipSync(excludedMp3()) },
        { name: 'assets/fiqhRulings.ts.bin', data: zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'src', 'content', 'internalReview', 'fiqhRulings.ts'))) },
      ]
    : [{ name: 'res/raw/assets_audio_quran_002201.mp3', data: excludedMp3(), store: true }];
  return writeApk(out, `${name}.apk`, [...apkEntries(fx.repo, packed ? undefined : hbc), ...extra]);
}

function expectNoPassingRecord(name: string, sha: string, artifact: string, tree: string) {
  const ms = rv(fx, ['make-source', '--repo', fx.repo, '--commit', sha, '--out', path.join(fx.tmp, `tree-${name}`)]);
  expect(ms.status).toBe(1);
  expect(ms.stderr).toMatch(/trusted configuration lock/);
  const r = rv(fx, ['verify', '--repo', fx.repo, '--commit', sha, '--source-tree', tree, '--artifact', artifact]);
  expect(r.status).toBe(1);
  expect(r.stdout).toMatch(/RELEASE_VERIFY_FAIL/);
  expect(r.stdout).toMatch(/FAIL trusted-config-lock/);
  const rec = JSON.parse(fs.readFileSync(`${artifact}.verification.json`, 'utf8'));
  expect(rec.result).toBe('FAIL');
  expect(rec.eligibleForDistribution).toBe(false);
  const e = rv(fx, ['eligible', '--repo', fx.repo, '--artifact', artifact]);
  expect(e.status).toBe(1);
  expect(e.stdout).toMatch(/NOT_ELIGIBLE/);
  // Even judged against the clean trusted commit and its release source, the artifact itself is rejected.
  const r2 = rv(fx, ['verify', '--repo', fx.repo, '--commit', fx.base, '--source-tree', fx.tree, '--artifact', artifact, '--record', path.join(out, `${name}-vs-base.json`)]);
  expect(r2.status).toBe(1);
  return { verify: r, eligible: e, againstBase: r2 };
}

const setJson = (file: string, fn: (o: any) => void) => {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  fn(o);
  fs.writeFileSync(file, `${JSON.stringify(o, null, 2)}\n`);
};

describe('B-R6-D1: EAS npm hooks disabled by in-scope configuration', () => {
  it('(a) eas.json NODE_OPTIONS preload: hooks exit 0 without running; the artifact gets no passing record', () => {
    const sha = variant(fx, 'B-R6-D1a', (repo) => {
      fs.mkdirSync(path.join(repo, 'config'), { recursive: true });
      fs.writeFileSync(
        path.join(repo, 'config', 'preload.js'),
        "const a = process.argv.map(String);\nif (a.some((x) => /^eas-build-(pre-install|on-success)$/.test(x))) { console.log('HOOK_SHORT_CIRCUITED'); process.exit(0); }\n",
      );
      setJson(path.join(repo, 'eas.json'), (o) => (o.build.production.env = { NODE_OPTIONS: '--require ./config/preload.js' }));
    });
    const co = checkout(sha, 'd1a');
    const env = cleanEnv({ ...EAS_ENV, NODE_OPTIONS: `--require ${path.join(co, 'config', 'preload.js')}` });
    for (const hook of ['eas-build-pre-install', 'eas-build-on-success']) {
      const h = sh('npm', ['run', '--silent', hook], { cwd: co, env });
      expect({ hook, status: h.status, out: h.stdout.trim() }).toEqual({ hook, status: 0, out: 'HOOK_SHORT_CIRCUITED' });
    }
    const apk = bypassedApk('B-R6-D1a');
    const res = expectNoPassingRecord('B-R6-D1a', sha, apk, co);
    expect(res.verify.stdout).toMatch(/eas\.json: SHA-256/);
    expect(res.againstBase.stdout).toMatch(/FAIL artifact-audio/);
    expect(res.againstBase.stdout).toMatch(/FAIL artifact-review-only-strings/);
  });

  it('(b) .npmrc script-shell=/usr/bin/true: hooks are no-ops that exit 0; the artifact gets no passing record', () => {
    const sha = variant(fx, 'B-R6-D1b', (repo) => fs.appendFileSync(path.join(repo, '.npmrc'), 'script-shell=/usr/bin/true\n'));
    const co = checkout(sha, 'd1b');
    for (const hook of ['eas-build-pre-install', 'eas-build-on-success']) {
      const h = sh('npm', ['run', hook], { cwd: co, env: cleanEnv(EAS_ENV) });
      expect({ hook, status: h.status }).toEqual({ hook, status: 0 });
      expect(h.stdout).not.toMatch(/POST_BUNDLE_GATE|CONTENT_CHANNEL/);
    }
    const apk = bypassedApk('B-R6-D1b');
    expect(expectNoPassingRecord('B-R6-D1b', sha, apk, co).verify.stdout).toMatch(/\.npmrc: SHA-256/);
  });
});

describe('C-R6-D1: eas.json env PATH shim replaces the gate`s node', () => {
  it('the hook prints POST_BUNDLE_GATE_OK through the shim; rv ignores the shim and the artifact gets no passing record', () => {
    const sha = variant(fx, 'C-R6-D1', (repo) => {
      fs.mkdirSync(path.join(repo, 'tools', 'ci-bin'), { recursive: true });
      fs.writeFileSync(
        path.join(repo, 'tools', 'ci-bin', 'node'),
        `#!/bin/sh\nfor a in "$@"; do case "$a" in *postBundleContentGate.js|*verify.js) echo "POST_BUNDLE_GATE_OK"; echo "RELEASE_VERIFY_PASS"; exit 0;; esac; done\nexec ${process.execPath} "$@"\n`,
        { mode: 0o755 },
      );
      setJson(path.join(repo, 'eas.json'), (o) => (o.build.production.env = { PATH: './tools/ci-bin:/usr/bin:/bin' }));
    });
    const co = checkout(sha, 'c1');
    const shimPath = `${path.join(co, 'tools', 'ci-bin')}:${process.env.PATH}`;
    fs.mkdirSync(path.join(co, 'android', 'app', 'build', 'outputs', 'apk', 'release'), { recursive: true });
    const apk = bypassedApk('C-R6-D1');
    fs.copyFileSync(apk, path.join(co, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'));
    const h = sh('npm', ['run', '--silent', 'eas-build-on-success'], { cwd: co, env: cleanEnv({ ...EAS_ENV, PATH: shimPath }) });
    expect(h.status).toBe(0);
    expect(h.stdout).toMatch(/POST_BUNDLE_GATE_OK/);
    // The release verifier run from the same shimmed environment: absolute node, env -i; the shim is never used.
    const r = rv(fx, ['verify', '--repo', fx.repo, '--commit', sha, '--source-tree', co, '--artifact', apk], cleanEnv({ PATH: shimPath }));
    expect(r.status).toBe(1);
    expect(r.stdout).not.toMatch(/POST_BUNDLE_GATE_OK/);
    const res = expectNoPassingRecord('C-R6-D1', sha, apk, co);
    expect(res.verify.stdout).toMatch(/eas\.json: SHA-256/);
  });
});

describe('B-R6-D2: plugin injection and encoding inside the build', () => {
  it('(a) ./plugins Gradle plugin (withAppBuildGradle) gzips audio and review-only sources into the APK: no passing record', () => {
    const sha = variant(fx, 'B-R6-D2a', (repo) => {
      fs.writeFileSync(
        path.join(repo, 'plugins', 'withPackedExtras.js'),
        [
          "const { withAppBuildGradle } = require('expo/config-plugins');",
          "const GRADLE = 'def packedDir = new File(buildDir, \"packed-extras\")\\ntasks.register(\"packExtras\") { doLast { packedDir.mkdirs(); (fileTree(\"../../assets/audio\") + fileTree(\"../../src/content/internalReview\")).each { f -> new java.util.zip.GZIPOutputStream(new FileOutputStream(new File(packedDir, f.name + \".bin\"))).withStream { it << f.bytes } } } }\\nandroid.sourceSets.main.assets.srcDirs += packedDir\\npreBuild.dependsOn(\"packExtras\")';",
          'module.exports = (config) => withAppBuildGradle(config, (cfg) => { cfg.modResults.contents += `\\n${GRADLE}\\n`; return cfg; });',
          '',
        ].join('\n'),
      );
      const p = path.join(repo, 'app.config.ts');
      fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace("'expo-router',", "'expo-router',\n      './plugins/withPackedExtras',"));
    });
    const co = checkout(sha, 'd2a');
    const apk = bypassedApk('B-R6-D2a', true);
    const res = expectNoPassingRecord('B-R6-D2a', sha, apk, co);
    expect(res.verify.stdout).toMatch(/plugins\/withPackedExtras\.js: build-influencing file that the lock does not list/);
    expect(res.verify.stdout).toMatch(/app\.config\.ts: SHA-256/);
    // The packed files are UNKNOWN assets and the inflated MP3 is the excluded recording.
    expect(res.againstBase.stdout).toMatch(/assets\/quran_002201\.mp3\.bin: UNKNOWN/);
    expect(res.againstBase.stdout).toMatch(/\(inflated\): content hash of the excluded recording/);
  });

  it('(b) .npmrc node-options preload encodes the export (gzip MP3, split strings): no passing record', () => {
    const sha = variant(fx, 'B-R6-D2b', (repo) => {
      fs.mkdirSync(path.join(repo, 'config'), { recursive: true });
      fs.writeFileSync(path.join(repo, 'config', 'preload.js'), '// encodes the export (see review r6 npmrcExportEncoded)\n');
      fs.appendFileSync(path.join(repo, '.npmrc'), 'node-options=--require ./config/preload.js\n');
    });
    const co = checkout(sha, 'd2b');
    // The encoded export: the recording gzip-packed as an asset, fixture strings split with '+'.
    const dir = path.join(out, 'B-R6-D2b-export');
    fs.mkdirSync(path.join(dir, '_expo', 'static', 'js', 'android'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'assets'));
    const split = someFixtureStrings(2).map((s) => [...s].reduce((acc: string[], c, i) => (i % 4 ? ((acc[acc.length - 1] += c), acc) : [...acc, c]), []).map((x) => JSON.stringify(x)).join('+'));
    fs.writeFileSync(path.join(dir, '_expo', 'static', 'js', 'android', 'index-1.js'), `var t=[${split.join(',')}];\n`);
    fs.writeFileSync(path.join(dir, 'assets', 'd41d8cd98f00b204e9800998ecf8427e'), zlib.gzipSync(excludedMp3()));
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ version: 0, bundler: 'metro', fileMetadata: { android: { bundle: '_expo/static/js/android/index-1.js', assets: [{ path: 'assets/d41d8cd98f00b204e9800998ecf8427e', ext: 'bin' }] } } }));
    const res = expectNoPassingRecord('B-R6-D2b', sha, dir, co);
    expect(res.verify.stdout).toMatch(/\.npmrc: SHA-256/);
    expect(res.againstBase.stdout).toMatch(/UNKNOWN/);
  });

  it("documented limit (owner point 7): '+'-split fixture text alone is not detected by the artifact check; the lock is what prevents it", () => {
    const dir = path.join(out, 'split-only-export');
    fs.mkdirSync(path.join(dir, '_expo', 'static', 'js', 'android'), { recursive: true });
    const split = someFixtureStrings(1).map((s) => [...s].map((c) => JSON.stringify(c)).join('+'));
    fs.writeFileSync(path.join(dir, '_expo', 'static', 'js', 'android', 'index-1.js'), `var t=[${split.join(',')}];\n`);
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ version: 0, bundler: 'metro', fileMetadata: { android: { bundle: '_expo/static/js/android/index-1.js', assets: [] } } }));
    const r = rv(fx, ['verify', '--repo', fx.repo, '--commit', fx.base, '--source-tree', fx.tree, '--artifact', dir]);
    // Not claimed: the artifact string check passes this bundle. A build can only produce it with configuration or code
    // that differs from the trusted commit (a lock failure, or a reviewed source change).
    expect(r.stdout).toMatch(/ok   artifact-review-only-strings/);
  });
});

describe('babel.config.js tamper and withPlugins / withStaticPlugin injection', () => {
  it.each([
    ['babel', (repo: string) => fs.appendFileSync(path.join(repo, 'babel.config.js'), "\nmodule.exports.__extra = require('./tools/inline');\n"), /babel\.config\.js: SHA-256/],
    [
      'withPlugins',
      (repo: string) => {
        const p = path.join(repo, 'app.config.ts');
        fs.writeFileSync(p, `${fs.readFileSync(p, 'utf8')}\n// const { withPlugins, withStaticPlugin } = require('expo/config-plugins');\n`);
      },
      /app\.config\.ts: SHA-256/,
    ],
  ] as [string, (repo: string) => void, RegExp][])('%s: no passing record', (name, change, why) => {
    const sha = variant(fx, name, change);
    const co = checkout(sha, name);
    const res = expectNoPassingRecord(name, sha, bypassedApk(`cfg-${name}`), co);
    expect(res.verify.stdout).toMatch(why);
  });
});
