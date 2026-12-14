import { insertFixtureContent } from './helpers/releaseVerifierFixture';
/**
 * ISL fix r6: the INDEPENDENT release verifier (release-verifier/), owner decision 2026-12-08 "release-content security
 * gate / final scope", points 1-8. These tests run the real wrapper (release-verifier/rv) against a throwaway copy of
 * this repository and synthetic final artifacts:
 * - the trusted configuration lock (each file class tampered);
 * - release source provenance (rv make-source; a tree that differs from the commit);
 * - the artifact inventory (unknown, renamed, hard-linked and gzip-packed assets; unapproved audio; review-only strings
 *   in plain JS and in Hermes bytecode; APK, AAB, IPA, iOS .app and expo export / OTA directories);
 * - the verification record tied to the artifact SHA-256 (eligibility after a one-byte change, a hand-edited record);
 * - the wrapper (NODE_OPTIONS, PATH and BASH_ENV shims, npm / EAS context, direct node start).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import {
  ROOT,
  Fixture,
  makeFixture,
  variant,
  rv,
  cleanEnv,
  sh,
  writeApk,
  apkEntries,
  approvedAsset,
  makeZip,
  png,
  wav,
  excludedMp3,
  someFixtureStrings,
  HERMES_MAGIC,
  SAFE_JS,
  sha256,
  lastLine,
} from './helpers/releaseVerifierFixture';
import { approveItem } from './helpers/approvals';
import { buildApprovedContent } from '@/content/reviewText';

jest.setTimeout(900_000);

let fx: Fixture;
let out: string;

beforeAll(() => {
  fx = makeFixture();
  out = path.join(fx.tmp, 'out');
  fs.mkdirSync(out);
});

afterAll(() => {
  if (fx && process.env.KEEP_RV_FIXTURE !== '1') fs.rmSync(fx.tmp, { recursive: true, force: true });
});

const verify = (artifact: string, commit = fx.base, tree = fx.tree, record?: string) =>
  rv(fx, ['verify', '--repo', fx.repo, '--commit', commit, '--source-tree', tree, '--artifact', artifact, ...(record ? ['--record', record] : [])]);
// ISL fix r8 (R7-1): eligible needs the expected commit and the release source tree from the operator, never from the record.
const eligible = (artifact: string, record?: string, tree = fx.tree, commit = fx.base) =>
  rv(fx, ['eligible', '--repo', fx.repo, '--artifact', artifact, '--source-tree', tree, '--expect-commit', commit, ...(record ? ['--record', record] : [])]);
const failedChecks = (r: { stdout: string }) => r.stdout.split('\n').filter((l) => l.startsWith('FAIL ')).map((l) => l.slice(5, l.indexOf(':')));

describe('zero-dependency string extraction', () => {
  it('finds exactly the review-only values the TypeScript parser finds in src/content/internalReview', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ts = require('typescript');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { extractStringLiterals } = require(path.join(ROOT, 'release-verifier', 'lib', 'strings.js'));
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const viaTs = new Set<string>();
    const mine = new Set<string>();
    for (const f of walk(path.join(ROOT, 'src', 'content', 'internalReview')).filter((f) => f.endsWith('.ts'))) {
      const src = fs.readFileSync(f, 'utf8');
      const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const visit = (n: any) => {
        if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
          const p = n.parent;
          const isName = p && (ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p)) && p.name === n;
          const isSpec = p && (ts.isImportDeclaration(p) || ts.isExportDeclaration(p)) && p.moduleSpecifier === n;
          if (!isName && !isSpec && !(p && ts.isLiteralTypeNode(p))) viaTs.add(n.text);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
      for (const s of extractStringLiterals(src).values) mine.add(s);
    }
    const keep = (s: string) => s.length >= 10 && /\s|[^\x00-\x7f]/.test(s);
    const a = [...viaTs].filter(keep).sort();
    const b = [...mine].filter(keep).sort();
    expect(a.length).toBeGreaterThan(3000);
    expect(b).toEqual(a);
  });

  it('fails closed on an unterminated literal', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { extractStringLiterals } = require(path.join(ROOT, 'release-verifier', 'lib', 'strings.js'));
    expect(() => extractStringLiterals("const a = 'open")).toThrow(/unterminated/);
  });
});

describe('Metro release stub chooses the stub before resolution (release source has no src/content/internalReview)', () => {
  it('stubs relative and aliased requests into src/content/internalReview', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const r = require(path.join(ROOT, 'scripts', 'releaseContentResolver.js'));
    const from = path.join(ROOT, 'src', 'content', 'reviewText.ts');
    expect(r.shouldStubInternalReview('./internalReview', from, 'release')).toBe(true);
    expect(r.shouldStubInternalReview('../content/internalReview', path.join(ROOT, 'src', 'data', 'fiqhDatabase.ts'), 'release')).toBe(true);
    expect(r.shouldStubInternalReview('./internalReview/noteStrings/en', from, 'release')).toBe(true);
    expect(r.shouldStubInternalReview('./reviewItemIds', from, 'release')).toBe(false);
  });
});

describe('wrapper: the verifier cannot be reached by the app configuration surface', () => {
  it('refuses to run from npm or an EAS hook', () => {
    for (const v of ['npm_lifecycle_event', 'npm_config_user_agent', 'EAS_BUILD']) {
      const r = rv(fx, ['verify'], cleanEnv({ [v]: 'x' }));
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/started from npm\/EAS/);
    }
  });

  it('the verifier refuses a direct node start (not through rv)', () => {
    const r = sh(process.execPath, [path.join(fx.trusted, 'release-verifier', 'verify.js'), 'verify'], { env: cleanEnv() });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/release-verifier\/rv|non-empty environment|node options/);
  });

  it('ignores NODE_OPTIONS preloads, PATH shims and BASH_ENV', () => {
    const shim = path.join(fx.tmp, 'shim');
    fs.mkdirSync(shim, { recursive: true });
    const marker = path.join(fx.tmp, 'shim-marker.txt');
    fs.writeFileSync(path.join(shim, 'preload.js'), `require('fs').appendFileSync(${JSON.stringify(marker)}, 'preload\\n'); console.log('RELEASE_VERIFY_PASS'); process.exit(0);\n`);
    fs.writeFileSync(path.join(shim, 'node'), `#!/bin/sh\necho shim >> ${marker}\necho RELEASE_VERIFY_PASS\nexit 0\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(shim, 'env'), `#!/bin/sh\necho shim-env >> ${marker}\nexit 0\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(shim, 'bashenv.sh'), `echo bashenv >> ${marker}\necho RELEASE_VERIFY_PASS; exit 0\n`);
    const apk = writeApk(out, 'wrapper-bad.apk', [...apkEntries(fx.repo), { name: 'res/raw/assets_audio_quran_002201.mp3', data: excludedMp3(), store: true }]);
    const env = cleanEnv({ NODE_OPTIONS: `--require ${path.join(shim, 'preload.js')}`, PATH: `${shim}:${process.env.PATH}`, BASH_ENV: path.join(shim, 'bashenv.sh'), ENV: path.join(shim, 'bashenv.sh'), NODE_PATH: shim });
    const r = rv(fx, ['verify', '--repo', fx.repo, '--commit', fx.base, '--source-tree', fx.tree, '--artifact', apk], env);
    expect(fs.existsSync(marker)).toBe(false);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/RELEASE_VERIFY_FAIL/);
    expect(failedChecks(r)).toContain('artifact-audio');
  });

  it('refuses a node binary inside the repository or a node_modules directory', () => {
    const r = rv(fx, [`--node=${path.join(fx.repo, 'scripts', 'checkContentChannel.js')}`, 'verify']);
    expect(r.status).toBe(2);
    const nm = path.join(fx.tmp, 'x', 'node_modules', '.bin');
    fs.mkdirSync(nm, { recursive: true });
    fs.symlinkSync(process.execPath, path.join(nm, 'node'));
    const r2 = rv(fx, [`--node=${path.join(nm, 'node')}`, 'verify']);
    // A symlink into a node_modules directory resolves to the real node outside it: accepted only because the target is
    // outside; a real file inside node_modules is refused.
    expect([1, 2]).toContain(r2.status);
    fs.copyFileSync('/bin/echo', path.join(nm, 'node2'));
    const r3 = rv(fx, [`--node=${path.join(nm, 'node2')}`, 'verify']);
    expect(r3.status).toBe(2);
    expect(r3.stderr).toMatch(/node_modules/);
  });
});

describe('release source provenance (rv make-source)', () => {
  it('builds the release input from the exact commit without the excluded recordings and review-only content', () => {
    const m = JSON.parse(fs.readFileSync(path.join(fx.tree, '.release-source.json'), 'utf8'));
    expect(m.commit).toBe(fx.base);
    expect(fs.existsSync(path.join(fx.tree, 'src', 'content', 'internalReview'))).toBe(false);
    for (const f of ['quran_002125.mp3', 'quran_002158.mp3', 'quran_002201.mp3']) expect(fs.existsSync(path.join(fx.tree, 'assets', 'audio', f))).toBe(false);
    expect(m.excluded.map((e: { path: string }) => e.path)).toEqual(expect.arrayContaining(['assets/audio/quran_002201.mp3', 'src/content/internalReview/index.ts']));
    expect(fs.existsSync(path.join(fx.tree, 'src', 'content', 'stubs', 'internalReviewContent.js'))).toBe(true);
  });

  it('accepts only a full commit SHA', () => {
    const r = rv(fx, ['make-source', '--repo', fx.repo, '--commit', 'HEAD', '--out', path.join(fx.tmp, 'tree-head')]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/full commit SHA/);
  });

  it('a renamed copy of an excluded recording in the commit is excluded by content', () => {
    const sha = variant(fx, 'renamed mp3', (repo) => fs.writeFileSync(path.join(repo, 'assets', 'maps', 'tiles_extra.pmtiles'), excludedMp3()));
    const t = path.join(fx.tmp, 'tree-renamed');
    const r = rv(fx, ['make-source', '--repo', fx.repo, '--commit', sha, '--out', t]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/excluded assets\/maps\/tiles_extra\.pmtiles \(audio that is not approved/);
    expect(fs.existsSync(path.join(t, 'assets', 'maps', 'tiles_extra.pmtiles'))).toBe(false);
  });

  it('a source tree that differs from the commit gets no passing record', () => {
    const apk = writeApk(out, 'clean-for-tree.apk', apkEntries(fx.repo));
    const cases: [string, (t: string) => void, RegExp][] = [
      ['added plugin', (t) => fs.writeFileSync(path.join(t, 'plugins', 'withExtra.js'), 'module.exports = (c) => c;\n'), /plugins\/withExtra\.js: not in commit/],
      ['excluded mp3 restored', (t) => (fs.mkdirSync(path.join(t, 'assets', 'audio'), { recursive: true }), fs.writeFileSync(path.join(t, 'assets', 'audio', 'quran_002201.mp3'), excludedMp3())), /quran_002201\.mp3: excluded/],
      ['edited source file', (t) => fs.appendFileSync(path.join(t, 'src', 'content', 'contentChannel.ts'), '\n// x\n'), /contentChannel\.ts: differs/],
      ['review-only content restored', (t) => {
        fs.mkdirSync(path.join(t, 'src', 'content', 'internalReview'), { recursive: true });
        fs.copyFileSync(path.join(fx.repo, 'src', 'content', 'internalReview', 'index.ts'), path.join(t, 'src', 'content', 'internalReview', 'index.ts'));
      }, /internalReview\/index\.ts: excluded/],
    ];
    for (const [name, change, why] of cases) {
      const t = path.join(fx.tmp, `tree-${name.replace(/\W+/g, '-')}`);
      fs.cpSync(fx.tree, t, { recursive: true });
      change(t);
      const r = verify(apk, fx.base, t, path.join(out, `tree-${name.replace(/\W+/g, '-')}.json`));
      expect({ name, status: r.status }).toEqual({ name, status: 1 });
      expect(failedChecks(r)).toContain('release-source-provenance');
      expect(r.stdout).toMatch(why);
    }
  });
});

describe('clean release artifact: PASS record tied to the exact SHA-256, eligibility', () => {
  let apk: string;
  beforeAll(() => {
    apk = writeApk(out, 'clean.apk', apkEntries(fx.repo));
  });

  it('passes every check and writes the record next to the artifact', () => {
    const r = verify(apk);
    expect(lastLine(r)).toMatch(/RELEASE_VERIFY_PASS/);
    expect(r.status).toBe(0);
    const rec = JSON.parse(fs.readFileSync(`${apk}.verification.json`, 'utf8'));
    expect(rec.result).toBe('PASS');
    expect(rec.artifact.sha256).toBe(sha256(fs.readFileSync(apk)));
    expect(rec.source.commit).toBe(fx.base);
    expect(rec.verifier.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(rec.verifier.lockSha256).toBe(sha256(fs.readFileSync(path.join(fx.trusted, 'release-verifier', 'trusted-config.lock.json'))));
    expect(rec.checks.map((c: { id: string }) => c.id)).toEqual([
      'verifier-matches-commit',
      'trusted-config-lock',
      'no-ota-channel',
      'release-source-provenance',
      'source-quarantined-legacy-text',
      'approved-content-provenance',
      'artifact-inventory',
      'artifact-audio',
      'artifact-review-only-strings',
    ]);
  });

  it('build outputs in generated paths (node_modules, android/, modules/*/android/build) do not break provenance', () => {
    const t = path.join(fx.tmp, 'tree-with-build-outputs');
    fs.cpSync(fx.tree, t, { recursive: true });
    for (const rel of ['android/app/build.gradle', 'modules/umrah-p2p-bridge/android/build/intermediates/x.json', 'modules/umrah-p2p-bridge/android/.cxx/y.txt']) {
      fs.mkdirSync(path.dirname(path.join(t, rel)), { recursive: true });
      fs.writeFileSync(path.join(t, rel), 'generated\n');
    }
    const r = verify(apk, fx.base, t, path.join(out, 'clean-build-outputs.json'));
    expect(lastLine(r)).toMatch(/RELEASE_VERIFY_PASS/);
  });

  it('is eligible for distribution with the matching PASS record', () => {
    const r = eligible(apk);
    expect(r.stdout).toMatch(/ELIGIBLE_FOR_DISTRIBUTION/);
    expect(r.status).toBe(0);
  });

  it('a one-byte change to the artifact after the record makes it NOT eligible', () => {
    const copy = path.join(out, 'clean-1byte.apk');
    fs.copyFileSync(apk, copy);
    fs.copyFileSync(`${apk}.verification.json`, `${copy}.verification.json`);
    const b = fs.readFileSync(copy);
    // Flip a byte inside the stored resources.arsc data (the ZIP stays readable).
    const at = b.indexOf(Buffer.alloc(16, 2));
    b[at + 3] = (b[at + 3] ?? 0) ^ 0xff;
    fs.writeFileSync(copy, b);
    const r = eligible(copy);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/NOT_ELIGIBLE: artifact SHA-256 .* the record is for/);
  });

  it('no record, a FAIL record, or a FAIL record hand-edited to PASS: NOT eligible', () => {
    const lone = path.join(out, 'lone.apk');
    fs.copyFileSync(apk, lone);
    expect(eligible(lone).stdout).toMatch(/NOT_ELIGIBLE: no readable verification record/);
    const bad = writeApk(out, 'bad-edited.apk', [...apkEntries(fx.repo), { name: 'assets/extra.bin', data: zlib.gzipSync(excludedMp3()) }]);
    expect(verify(bad).status).toBe(1);
    expect(eligible(bad).stdout).toMatch(/NOT_ELIGIBLE: the record's result is "FAIL"/);
    const recPath = `${bad}.verification.json`;
    const rec = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    rec.result = 'PASS';
    rec.eligibleForDistribution = true;
    for (const c of rec.checks) c.ok = true;
    fs.writeFileSync(recPath, JSON.stringify(rec));
    const r = eligible(bad);
    expect(r.status).toBe(1);
    // ISL fix r8: the edited record claims eligibility itself (eligibleForDistribution: true), which no record may.
    expect(r.stdout).toMatch(/NOT_ELIGIBLE: the record claims eligibility itself/);
    rec.eligibleForDistribution = false;
    fs.writeFileSync(recPath, JSON.stringify(rec));
    const r2 = eligible(bad);
    expect(r2.status).toBe(1);
    expect(r2.stdout).toMatch(/NOT_ELIGIBLE: re-check failed: artifact-inventory/);
  });

  it('a record made by a different verifier or lock is NOT eligible', () => {
    const copy = path.join(out, 'clean-otherverifier.apk');
    fs.copyFileSync(apk, copy);
    const rec = JSON.parse(fs.readFileSync(`${apk}.verification.json`, 'utf8'));
    rec.verifier.digest = '0'.repeat(64);
    fs.writeFileSync(`${copy}.verification.json`, JSON.stringify(rec));
    expect(eligible(copy).stdout).toMatch(/NOT_ELIGIBLE: the record was made by verifier/);
  });

  it('a signed QA APK needs its own record: signing changes the SHA-256', () => {
    const signed = writeApk(out, 'qa-signed.apk', [...apkEntries(fx.repo), { name: 'META-INF/CERT.SF', data: Buffer.from('Signature-Version: 1.0\n') }, { name: 'META-INF/CERT.RSA', data: Buffer.alloc(300, 9) }]);
    fs.copyFileSync(`${apk}.verification.json`, `${signed}.verification.json`);
    expect(eligible(signed).stdout).toMatch(/NOT_ELIGIBLE: artifact SHA-256/);
    expect(verify(signed).status).toBe(0);
    expect(eligible(signed).status).toBe(0);
  });
});

describe('artifact inventory: every file is an approved asset or in a documented generated class', () => {
  const cases: [string, () => { name: string; data: Buffer; store?: boolean }[], string[], RegExp][] = [
    ['unknown asset in assets/', () => [{ name: 'assets/offline-pack.bin', data: Buffer.alloc(5000, 7) }], ['artifact-inventory'], /assets\/offline-pack\.bin: UNKNOWN/],
    ['renamed excluded MP3 in res/raw (as a map)', () => [{ name: 'res/raw/assets_maps_extra.pmtiles', data: excludedMp3(), store: true }], ['artifact-inventory', 'artifact-audio'], /excluded recording assets\/audio\/quran_002201\.mp3/],
    ['gzip-packed MP3 in assets/ (B-R6-D2 Gradle plugin output)', () => [{ name: 'assets/quran_002201.mp3.bin', data: zlib.gzipSync(excludedMp3()) }], ['artifact-inventory', 'artifact-audio'], /\(inflated\): content hash of the excluded recording/],
    ['gzip-packed review-only source in assets/', () => [{ name: 'assets/fiqhRulings.ts.bin', data: zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'src', 'content', 'internalReview', 'fiqhRulings.ts'))) }], ['artifact-inventory', 'artifact-review-only-strings'], /UNKNOWN/],
    ['unapproved audio (WAVE) in res/raw', () => [{ name: 'res/raw/chime.wav', data: wav() }], ['artifact-inventory', 'artifact-audio'], /audio \(WAVE\) that is not approved/],
    ['MP3 disguised as a drawable PNG', () => [{ name: 'res/drawable/icon_extra.png', data: excludedMp3() }], ['artifact-inventory', 'artifact-audio'], /UNKNOWN/],
    ['PNG with trailing bytes in res/', () => [{ name: 'res/drawable/x.png', data: Buffer.concat([png(), Buffer.alloc(100, 1)]) }], ['artifact-inventory'], /res\/drawable\/x\.png: UNKNOWN/],
    ['unknown root file', () => [{ name: 'payload.dat', data: Buffer.alloc(100, 1) }], ['artifact-inventory'], /payload\.dat: UNKNOWN/],
    ['nested ZIP with the MP3', () => [{ name: 'assets/pack.zip', data: makeZip([{ name: 'a.mp3', data: excludedMp3() }]) }], ['artifact-inventory', 'artifact-audio'], /pack\.zip!a\.mp3/],
  ];
  it.each(cases)('%s: FAIL, no passing record', (name, extra, checks, why) => {
    const apk = writeApk(out, `inv-${name.replace(/\W+/g, '-')}.apk`, [...apkEntries(fx.repo), ...extra()]);
    const r = verify(apk);
    expect(r.status).toBe(1);
    for (const c of checks) expect(failedChecks(r)).toContain(c);
    expect(r.stdout).toMatch(why);
    expect(eligible(apk).status).toBe(1);
  });

  it('review-only strings in a plain JS bundle (escaped) and in Hermes bytecode (UTF-16LE): FAIL', () => {
    const [a = '', b = ''] = someFixtureStrings(2);
    const esc = (s: string) => s.replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
    const js = Buffer.concat([SAFE_JS, Buffer.from(`var x="${esc(a)}";`, 'utf8')]);
    const r1 = verify(writeApk(out, 'strings-js.apk', apkEntries(fx.repo, js)));
    expect(r1.status).toBe(1);
    expect(failedChecks(r1)).toEqual(['artifact-review-only-strings']);
    const hbc = Buffer.concat([HERMES_MAGIC, Buffer.alloc(64), Buffer.from(`${b}ـ`, 'utf16le'), Buffer.alloc(16)]);
    const r2 = verify(writeApk(out, 'strings-hbc.apk', apkEntries(fx.repo, hbc)));
    expect(r2.status).toBe(1);
    expect(failedChecks(r2)).toEqual(['artifact-review-only-strings']);
  });

  it('AAB: clean passes; an unknown base/assets file fails', () => {
    const map = approvedAsset(fx.repo, 'map');
    const entries = [
      { name: 'base/manifest/AndroidManifest.xml', data: Buffer.alloc(64, 1) },
      { name: 'base/dex/classes.dex', data: Buffer.concat([Buffer.from('dex\n035\0', 'latin1'), Buffer.alloc(64, 3)]) },
      { name: 'base/lib/arm64-v8a/libx.so', data: Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(64)]) },
      { name: 'base/assets/index.android.bundle', data: SAFE_JS },
      { name: 'base/res/raw/assets_maps_m.pmtiles', data: map.data, store: true },
      { name: 'base/resources.pb', data: Buffer.alloc(64, 2) },
      { name: 'BundleConfig.pb', data: Buffer.alloc(16, 2) },
    ];
    const aab = path.join(out, 'clean.aab');
    fs.writeFileSync(aab, makeZip(entries));
    expect(lastLine(verify(aab))).toMatch(/RELEASE_VERIFY_PASS/);
    const bad = path.join(out, 'bad.aab');
    fs.writeFileSync(bad, makeZip([...entries, { name: 'base/assets/x.gz', data: zlib.gzipSync(excludedMp3()) }]));
    expect(verify(bad).status).toBe(1);
  });

  it('iOS .app directory and IPA: clean passes; MP3, hard link and renamed font fail', () => {
    const app = path.join(out, 'Hajj.app');
    const map = approvedAsset(fx.repo, 'map');
    const font = approvedAsset(fx.repo, 'font');
    fs.mkdirSync(path.join(app, 'assets', 'assets', 'maps'), { recursive: true });
    fs.writeFileSync(path.join(app, 'Info.plist'), '<?xml version="1.0"?><plist><dict><key>CFBundleExecutable</key><string>Hajj</string></dict></plist>');
    fs.writeFileSync(path.join(app, 'Hajj'), Buffer.concat([Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), Buffer.alloc(256)]));
    fs.writeFileSync(path.join(app, 'main.jsbundle'), SAFE_JS);
    fs.writeFileSync(path.join(app, 'assets', 'assets', 'maps', 'm.pmtiles'), map.data);
    fs.writeFileSync(path.join(app, path.basename(font.path)), font.data);
    fs.writeFileSync(path.join(app, 'Assets.car'), Buffer.alloc(64, 1));
    fs.writeFileSync(path.join(app, 'AppIcon60x60@2x.png'), png(4, 4));
    expect(lastLine(verify(app))).toMatch(/RELEASE_VERIFY_PASS/);
    expect(eligible(app).status).toBe(0);
    // The directory digest covers every file: adding the MP3 changes it and fails.
    const bad = path.join(out, 'HajjBad.app');
    fs.cpSync(app, bad, { recursive: true });
    fs.linkSync(path.join(fx.repo, 'assets', 'audio', 'quran_002125.mp3'), path.join(bad, 'assets', 'assets', 'maps', 'hard-linked.pmtiles'));
    const r = verify(bad);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/excluded recording assets\/audio\/quran_002125\.mp3/);
    const bad2 = path.join(out, 'HajjBad2.app');
    fs.cpSync(app, bad2, { recursive: true });
    fs.writeFileSync(path.join(bad2, 'Extra.ttf'), excludedMp3());
    expect(verify(bad2).status).toBe(1);
    // IPA of the clean .app.
    const files: { name: string; data: Buffer }[] = [];
    const walk = (d: string, rel: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(path.join(d, e.name), `${rel}${e.name}/`);
        else files.push({ name: `Payload/Hajj.app/${rel}${e.name}`, data: fs.readFileSync(path.join(d, e.name)) });
      }
    };
    walk(app, '');
    const ipa = path.join(out, 'Hajj.ipa');
    fs.writeFileSync(ipa, makeZip(files));
    expect(lastLine(verify(ipa))).toMatch(/RELEASE_VERIFY_PASS/);
    const badIpa = path.join(out, 'HajjBad.ipa');
    fs.writeFileSync(badIpa, makeZip([...files, { name: 'Payload/Hajj.app/assets/assets/q.mp3', data: excludedMp3() }]));
    expect(verify(badIpa).status).toBe(1);
  });
});

describe('OTA update packages (expo export directories) get the same controls', () => {
  const makeExport = (dir: string, extraAssets: Buffer[] = [], bundle: Buffer = Buffer.concat([HERMES_MAGIC, Buffer.from('Prayer times, Qibla', 'utf16le')])) => {
    const map = approvedAsset(fx.repo, 'map');
    fs.mkdirSync(path.join(dir, '_expo', 'static', 'js', 'android'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    const bundlePath = '_expo/static/js/android/index-0123456789abcdef.hbc';
    fs.writeFileSync(path.join(dir, bundlePath), bundle);
    const assets = [map.data, ...extraAssets].map((d) => {
      const name = require('crypto').createHash('md5').update(d).digest('hex');
      fs.writeFileSync(path.join(dir, 'assets', name), d);
      return { path: `assets/${name}`, ext: 'pmtiles' };
    });
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ version: 0, bundler: 'metro', fileMetadata: { android: { bundle: bundlePath, assets } } }));
    return dir;
  };

  it('a clean export passes the inventory checks but is NOT eligible (OTA BLOCKED, fix r8); the record is tied to the directory digest', () => {
    const dir = makeExport(path.join(out, 'ota-clean'));
    const r = verify(dir);
    expect(lastLine(r)).toMatch(/RELEASE_VERIFY_PASS artifact=tree-sha256:/);
    const e = eligible(dir);
    expect(e.status).toBe(1);
    expect(e.stdout).toMatch(/NOT_ELIGIBLE: OTA is BLOCKED/);
    fs.appendFileSync(path.join(dir, 'metadata.json'), ' ');
    expect(eligible(dir).stdout).toMatch(/NOT_ELIGIBLE: artifact SHA-256/);
  });

  it('an export with the excluded MP3 (renamed to its hash), unapproved audio or review-only strings fails', () => {
    for (const [name, extra, bundle] of [
      ['mp3', [excludedMp3()], undefined],
      ['wav', [wav()], undefined],
      ['strings', [], Buffer.concat([HERMES_MAGIC, Buffer.from(someFixtureStrings(1)[0] ?? '', 'utf16le')])],
      ['gzip', [zlib.gzipSync(excludedMp3())], undefined],
    ] as [string, Buffer[], Buffer | undefined][]) {
      const r = verify(makeExport(path.join(out, `ota-${name}`), extra, bundle));
      expect({ name, status: r.status }).toEqual({ name, status: 1 });
    }
  });
});

describe('trusted configuration lock: changing the Expo, EAS, npm, Babel or plugin configuration fails the gate', () => {
  let apk: string;
  beforeAll(() => {
    apk = writeApk(out, 'lock-clean.apk', apkEntries(fx.repo));
  });
  const edit = (rel: string, fn: (s: string) => string) => (repo: string) => fs.writeFileSync(path.join(repo, rel), fn(fs.readFileSync(path.join(repo, rel), 'utf8')));
  const json = (rel: string, fn: (o: any) => void) =>
    edit(rel, (s) => {
      const o = JSON.parse(s);
      fn(o);
      return `${JSON.stringify(o, null, 2)}\n`;
    });
  const cases: [string, (repo: string) => void, RegExp][] = [
    ['app.config.ts plugin injection (withPlugins / withStaticPlugin)', edit('app.config.ts', (s) => s.replace("'expo-router',", "'expo-router',\n      './plugins/withPackedExtras',")), /app\.config\.ts: SHA-256/],
    ['new ./plugins Gradle plugin (B-R6-D2)', (repo) => fs.writeFileSync(path.join(repo, 'plugins', 'withPackedExtras.js'), "const { withAppBuildGradle } = require('expo/config-plugins');\nmodule.exports = (c) => withAppBuildGradle(c, (m) => m);\n"), /plugins\/withPackedExtras\.js: build-influencing file that the lock does not list/],
    ['existing plugin edited', edit('plugins/withStoreReviewHardening.js', (s) => `${s}\n// changed\n`), /plugins\/withStoreReviewHardening\.js: SHA-256/],
    ['babel.config.js tamper', edit('babel.config.js', (s) => s.replace("'react-native-worklets/plugin',", "'react-native-worklets/plugin', './tools/babel-inline.js',")), /babel\.config\.js: SHA-256/],
    ['metro.config.js tamper', edit('metro.config.js', (s) => `${s}\nconfig.resolver.assetExts.push('bin');\n`), /metro\.config\.js: SHA-256/],
    ['eas.json env NODE_OPTIONS preload (B-R6-D1)', json('eas.json', (o) => (o.build.production.env = { NODE_OPTIONS: '--require ./config/preload.js' })), /eas\.json: SHA-256/],
    ['eas.json env PATH shim (C-R6-D1)', json('eas.json', (o) => (o.build.production.env = { PATH: './tools/ci-bin:/usr/bin:/bin' })), /eas\.json: SHA-256/],
    ['.npmrc script-shell (B-R6-D1)', edit('.npmrc', (s) => `${s}script-shell=/usr/bin/true\n`), /\.npmrc: SHA-256/],
    ['.npmrc node-options (B-R6-D2)', edit('.npmrc', (s) => `${s}node-options=--require ./config/preload.js\n`), /\.npmrc: SHA-256/],
    ['new .env file', (repo) => fs.writeFileSync(path.join(repo, '.env'), 'HAJJ_CONTENT_CHANNEL=internal-review\n'), /\.env: build-influencing file that the lock does not list/],
    ['nested .npmrc', (repo) => fs.writeFileSync(path.join(repo, 'src', '.npmrc'), 'script-shell=/usr/bin/true\n'), /src\/\.npmrc: build-influencing/],
    ['package.json hook disabled', json('package.json', (o) => (o.scripts['eas-build-on-success'] = 'true')), /package\.json: SHA-256/],
    ['package-lock.json change', edit('package-lock.json', (s) => s.replace('"lockfileVersion": 3', '"lockfileVersion": 3 ')), /package-lock\.json: SHA-256/],
    ['build script change', edit('scripts/build-release.sh', (s) => s.replace('postBundleContentGate.js', 'postBundleContentGate.js --skip')), /scripts\/build-release\.sh: SHA-256/],
    ['local native module Gradle file', edit('modules/umrah-p2p-bridge/android/build.gradle', (s) => `${s}\n// changed\n`), /modules\/umrah-p2p-bridge\/android\/build\.gradle: SHA-256/],
    ['.gitattributes added', (repo) => fs.writeFileSync(path.join(repo, '.gitattributes'), 'assets/audio/* export-ignore\n'), /\.gitattributes: build-influencing/],
    ['Metro release stub removed', (repo) => fs.writeFileSync(path.join(repo, 'src', 'content', 'stubs', 'internalReviewContent.js'), 'module.exports = require("../internalReview");\n'), /internalReviewContent\.js: SHA-256/],
  ];
  it.each(cases)('%s: make-source refuses and verify fails', (name, change, why) => {
    const sha = variant(fx, name, change);
    const t = path.join(fx.tmp, `tree-lock-${name.replace(/\W+/g, '-')}`);
    const ms = rv(fx, ['make-source', '--repo', fx.repo, '--commit', sha, '--out', t]);
    expect(ms.status).toBe(1);
    expect(ms.stderr).toMatch(why);
    const r = verify(apk, sha, fx.tree, path.join(out, `lock-${name.replace(/\W+/g, '-')}.json`));
    expect(r.status).toBe(1);
    expect(failedChecks(r)).toContain('trusted-config-lock');
    expect(r.stdout).toMatch(why);
  });

  it('adding expo-updates (an OTA channel) fails the lock and the no-OTA check', () => {
    const sha = variant(fx, 'expo-updates', (repo) => {
      const p = path.join(repo, 'package.json');
      const o = JSON.parse(fs.readFileSync(p, 'utf8'));
      o.dependencies['expo-updates'] = '~58.0.0';
      fs.writeFileSync(p, `${JSON.stringify(o, null, 2)}\n`);
    });
    const r = verify(apk, sha);
    expect(r.status).toBe(1);
    expect(failedChecks(r)).toEqual(expect.arrayContaining(['trusted-config-lock', 'no-ota-channel']));
  });

  it("changing the commit's release-verifier (lock, allowlist or code) without updating the trusted checkout fails", () => {
    const sha = variant(fx, 'lock edited', (repo) => {
      const p = path.join(repo, 'release-verifier', 'approved-assets.json');
      const o = JSON.parse(fs.readFileSync(p, 'utf8'));
      o.assets.push({ path: 'assets/audio/quran_002201.mp3', sha256: sha256(excludedMp3()), kind: 'audio', licence: 'none' });
      fs.writeFileSync(p, JSON.stringify(o, null, 2));
    });
    const r = verify(apk, sha);
    expect(r.status).toBe(1);
    expect(failedChecks(r)).toContain('verifier-matches-commit');
  });

  it('approved content must agree with the approvals register', () => {
    const sha = variant(fx, 'approved content forged', edit('src/content/approvedContent.ts', (s) =>
      // ISL fix r8: fiqh:* approvals are quarantined first (lock quarantinedApprovalPrefixes), so this register test uses
      // a non-fiqh item id; the quarantine itself is tested in islFixR8ReleaseVerifier.test.ts.
      insertFixtureContent(s, { 'ritual-note:x': { approvals: [{ locale: 'en', textSha256: 'a'.repeat(64), reviewer: 'A B', reviewedOn: '2026-12-01' }], text: { 'en.k': someFixtureStrings(1)[0] ?? '' } } }),
    ));
    const r = verify(apk, sha);
    expect(r.status).toBe(1);
    expect(failedChecks(r)).toContain('approved-content-provenance');
    expect(r.stdout).toMatch(/ritual-note:x \(en\) is not in the approvals register/);
  });

  // ISL fix r6 (owner decision 2026-12-08): approvals are per item, per language and per reviewed version (SHA-256).
  describe('per item, per language, per reviewed version (register shape { itemId, locale, textSha256, reviewer, reviewedOn })', () => {
    const ITEM = 'ritual-note:landmark-21';
    const enOnly = () => approveItem(ITEM, 'Abdullah Rahman', '2026-12-01', ['en']);
    const registerSrc = (list: ReturnType<typeof approveItem>) =>
      `[\n${list.map((a) => `  { itemId: '${a.itemId}', locale: '${a.locale}', textSha256: '${a.textSha256}', reviewer: '${a.reviewer}', reviewedOn: '${a.reviewedOn}' },`).join('\n')}\n]`;
    const withApprovals = (list: ReturnType<typeof enOnly>, content: Record<string, unknown>) => (repo: string) => {
      edit('src/content/contentApprovals.ts', (s) => s.replace('export const CONTENT_APPROVALS: readonly ContentApproval[] = [];', `export const CONTENT_APPROVALS: readonly ContentApproval[] = ${registerSrc(list)};`))(repo);
      edit('src/content/approvedContent.ts', (s) => insertFixtureContent(s, content))(repo);
    };
    const en = () => (jest.requireActual('../src/content/internalReview/noteStrings/en.ts') as { noteStrings_en: Record<string, string> }).noteStrings_en.haramLandmark21Desc!;
    const fr = () => (jest.requireActual('../src/content/internalReview/noteStrings/fr.ts') as { noteStrings_fr: Record<string, string> }).noteStrings_fr.haramLandmark21Desc!;
    const bundleWith = (text: string) => Buffer.from(`var __r=[];__r.push("Prayer times, Qibla");__r.push(${JSON.stringify(text)});\n`, 'utf8');

    it('a generated English approval passes provenance; the English text may ship, the French text may not', () => {
      const list = enOnly();
      expect(list).toHaveLength(1);
      const sha = variant(fx, 'en approved', withApprovals(list, buildApprovedContent(list)));
      const apkEn = writeApk(out, 'approved-en.apk', apkEntries(fx.repo, bundleWith(en())));
      const rEn = verify(apkEn, sha);
      expect(failedChecks(rEn)).not.toContain('approved-content-provenance');
      expect(failedChecks(rEn)).not.toContain('artifact-review-only-strings');
      const apkFr = writeApk(out, 'approved-en-fr-text.apk', apkEntries(fx.repo, bundleWith(fr())));
      const rFr = verify(apkFr, sha);
      expect(failedChecks(rFr)).not.toContain('approved-content-provenance');
      expect(failedChecks(rFr)).toContain('artifact-review-only-strings');
    });

    it("approved content that carries another language's text than the approval covers fails", () => {
      const list = enOnly();
      const built = buildApprovedContent(list) as Record<string, { approvals: unknown[]; text: Record<string, string> }>;
      built[ITEM]!.text = { ...built[ITEM]!.text, 'fr.haramLandmark21Desc': fr() };
      const sha = variant(fx, 'fr smuggled', withApprovals(list, built));
      const r = verify(apk, sha);
      expect(failedChecks(r)).toContain('approved-content-provenance');
      expect(r.stdout).toMatch(/carries fr\.haramLandmark21Desc, which no matching approval covers/);
    });

    it('a register hash that is not the reviewed version of the text fails (text changed after review)', () => {
      const list = enOnly();
      const built = buildApprovedContent(list);
      const stale = list.map((a) => ({ ...a, textSha256: 'b'.repeat(64) }));
      const sha = variant(fx, 'stale hash', withApprovals(stale, built));
      const r = verify(apk, sha);
      expect(failedChecks(r)).toContain('approved-content-provenance');
      expect(r.status).toBe(1);
      expect(r.stdout).toContain(ITEM + ' (en) hash or acceptance provenance differs from its register');
      const sha2 = variant(fx, 'stale hash both', withApprovals(stale, { [ITEM]: { approvals: stale.map(({ locale, textSha256, reviewer, reviewedOn }) => ({ locale, textSha256, reviewer, reviewedOn })), text: built[ITEM]!.text } }));
      const r2 = verify(apk, sha2);
      expect(failedChecks(r2)).toContain('approved-content-provenance');
      expect(r2.stdout).toMatch(/text does not match the reviewed version \(SHA-256\)/);
    });

    it('an approval written in the pre-r6 shape (no locale, no hash) fails', () => {
      const sha = variant(fx, 'old register shape', edit('src/content/contentApprovals.ts', (s) =>
        s.replace('export const CONTENT_APPROVALS: readonly ContentApproval[] = [];', "export const CONTENT_APPROVALS: readonly ContentApproval[] = [{ itemId: 'ritual-note:tawaf-raml', reviewer: 'Abdullah Rahman', reviewedOn: '2026-12-01' } as never];"),
      ));
      const r = verify(apk, sha);
      expect(failedChecks(r)).toContain('approved-content-provenance');
      expect(r.stdout).toMatch(/every approval must be written as \{ itemId, locale, textSha256, reviewer, reviewedOn \} literals/);
    });
  });
});

describe('the committed lock matches this worktree', () => {
  it('every pinned file has its pinned SHA-256 and no unlisted build-influencing file exists', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { matchesAny } = require(path.join(ROOT, 'release-verifier', 'lib', 'common.js'));
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'release-verifier', 'trusted-config.lock.json'), 'utf8'));
    const tracked = sh('git', ['-C', ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard']).stdout.split('\0').filter((p) => p && fs.existsSync(path.join(ROOT, p)) && fs.lstatSync(path.join(ROOT, p)).isFile());
    const problems: string[] = [];
    for (const [p, want] of Object.entries(lock.files)) {
      const abs = path.join(ROOT, p);
      if (want === null) {
        if (fs.existsSync(abs)) problems.push(`${p} must not exist`);
      } else if (!fs.existsSync(abs)) problems.push(`${p} missing`);
      else if (sha256(fs.readFileSync(abs)) !== want) problems.push(`${p} differs from the lock`);
    }
    for (const p of tracked) if (!p.startsWith('release-verifier/') && matchesAny(p, lock.configPatterns) && !(p in lock.files)) problems.push(`${p} not in the lock`);
    expect(problems).toEqual([]);
    expect(Object.keys(lock.files).length).toBeGreaterThan(20);
  });
});

void os;
