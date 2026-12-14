import { insertFixtureContent } from './helpers/releaseVerifierFixture';
/**
 * ISL fix r8 (writer A): regressions for review r7 defects ISL-R7-1, ISL-R7-2 and ISL-R7-3 against the independent
 * release verifier (release-verifier/rv), plus the optional external build attestation (owner decision D-ATTEST pending)
 * and the OTA block.
 *
 * - R7-1: `rv eligible` must never trust an editable record field. A FAIL record hand-edited to PASS, a record whose
 *   checks were edited, whose artifact SHA-256 or source commit was edited, a record judged against a different (or
 *   changed) release source tree than the one verified, and a record copied from another artifact: all NOT eligible.
 * - R7-2: package-manager and upload-filter files (bun.lock, bun.lockb, nub.lock, bunfig.toml, .gitignore,
 *   .eas/workflows/*, nested package.json, ...) are part of the trusted configuration lock.
 * - R7-3: a renamed copy of an excluded recording anywhere in the commit (docs/, vendor/, any extension) is kept out of
 *   the release source tree.
 *
 * Every test runs the real wrapper against a throwaway copy of this repository (helpers/releaseVerifierFixture.ts).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { spawnSync } from 'child_process';
import { ROOT, Fixture, makeFixture, variant, rv, git, writeApk, apkEntries, excludedMp3, png, HERMES_MAGIC, sha256, approvedAsset, someFixtureStrings, FIXTURE_PLACEHOLDER } from './helpers/releaseVerifierFixture';

jest.setTimeout(900_000);

let fx: Fixture;
let out: string;
let n = 0;

beforeAll(() => {
  fx = makeFixture();
  out = path.join(fx.tmp, 'out-r8');
  fs.mkdirSync(out);
});

afterAll(() => {
  if (fx && process.env.KEEP_RV_FIXTURE !== '1') fs.rmSync(fx.tmp, { recursive: true, force: true });
});

const verify = (artifact: string, tree: string, commit = fx.base, record?: string, f: { rvPath: string } = fx) =>
  rv(f, ['verify', '--repo', fx.repo, '--commit', commit, '--source-tree', tree, '--artifact', artifact, ...(record ? ['--record', record] : [])]);
const eligible = (artifact: string, tree: string, commit = fx.base, extra: string[] = [], f: { rvPath: string } = fx) =>
  rv(f, ['eligible', '--repo', fx.repo, '--artifact', artifact, '--source-tree', tree, '--expect-commit', commit, ...extra]);
const recOf = (artifact: string) => `${artifact}.verification.json`;
const readRec = (artifact: string) => JSON.parse(fs.readFileSync(recOf(artifact), 'utf8'));
const writeRec = (artifact: string, rec: unknown) => fs.writeFileSync(recOf(artifact), `${JSON.stringify(rec, null, 2)}\n`);

/** A clean synthetic APK with a unique extra (approved-class) PNG, so every test has its own artifact and record. */
function cleanApk(name: string): string {
  n++;
  return writeApk(out, `${name}.apk`, [...apkEntries(fx.repo), { name: `res/drawable-hdpi-v4/r8_${n}.png`, data: png(3 + n, 3) }]);
}

/** A copy of the base release source tree. */
function treeCopy(name: string): string {
  const t = path.join(fx.tmp, `tree-r8-${name}`);
  fs.cpSync(fx.tree, t, { recursive: true });
  return t;
}

/** The r7 forgedRecord shape: a tree that fails provenance (an .env.production added after make-source). */
function poisonedTree(name: string): string {
  const t = treeCopy(name);
  fs.writeFileSync(path.join(t, '.env.production'), 'HAJJ_CONTENT_CHANNEL=internal-review\n');
  return t;
}

/**
 * A commit whose release-verifier/ is changed by `change` (a reviewed checker change, simulated), the matching trusted
 * checkout and the commit's release source tree.
 */
function withVerifierChange(name: string, change: (root: string) => void): { sha: string; f: { rvPath: string }; tree: string } {
  const sha = variant(fx, `r8 verifier change ${name}`, change);
  const trusted = path.join(fx.tmp, `trusted-r8-${name}`);
  fs.cpSync(path.join(fx.trusted, 'release-verifier'), path.join(trusted, 'release-verifier'), { recursive: true });
  change(trusted);
  const f = { rvPath: path.join(trusted, 'release-verifier', 'rv') };
  const tree = path.join(fx.tmp, `tree-r8-vc-${name}`);
  const ms = rv(f, ['make-source', '--repo', fx.repo, '--commit', sha, '--out', tree]);
  if (ms.status !== 0) throw new Error(`make-source failed: ${ms.stderr}`);
  return { sha, f, tree };
}

/** Hand edit that turns a FAIL record into a PASS-looking one (every editable "result" field). */
function forgePass(rec: any): any {
  rec.result = 'PASS';
  rec.eligibleForDistribution = true;
  for (const c of rec.checks) c.ok = true;
  return rec;
}

describe('R7-1: eligibility never trusts an editable verification record', () => {
  it('a verify PASS record does not itself mark the artifact eligible (eligibleForDistribution stays false)', () => {
    const apk = cleanApk('r71-pass-flag');
    const r = verify(apk, fx.tree);
    expect(r.stdout).toMatch(/RELEASE_VERIFY_PASS/);
    const rec = readRec(apk);
    expect(rec.result).toBe('PASS');
    expect(rec.eligibleForDistribution).toBe(false);
    expect(rec.source.sourceTreeSha256).toMatch(/^tree-sha256:[0-9a-f]{64}$/);
  });

  it('positive control: an honest PASS record with the verified tree and the expected commit is eligible', () => {
    const apk = cleanApk('r71-control');
    expect(verify(apk, fx.tree).status).toBe(0);
    const r = eligible(apk, fx.tree);
    expect(r.stdout).toMatch(/ELIGIBLE_FOR_DISTRIBUTION/);
    expect(r.status).toBe(0);
  });

  it('eligible without an independent --source-tree or --expect-commit is NOT eligible', () => {
    const apk = cleanApk('r71-noargs');
    expect(verify(apk, fx.tree).status).toBe(0);
    const a = rv(fx, ['eligible', '--repo', fx.repo, '--artifact', apk]);
    expect(a.status).not.toBe(0);
    expect(a.stdout).not.toMatch(/^ELIGIBLE_FOR_DISTRIBUTION/m);
    const b = rv(fx, ['eligible', '--repo', fx.repo, '--artifact', apk, '--expect-commit', fx.base]);
    expect(b.status).not.toBe(0);
    expect(b.stdout).not.toMatch(/^ELIGIBLE_FOR_DISTRIBUTION/m);
    const c = rv(fx, ['eligible', '--repo', fx.repo, '--artifact', apk, '--source-tree', fx.tree]);
    expect(c.status).not.toBe(0);
    expect(c.stdout).not.toMatch(/^ELIGIBLE_FOR_DISTRIBUTION/m);
  });

  it('a FAIL record (tree fails provenance) hand-edited to PASS is NOT eligible', () => {
    const t = poisonedTree('forged');
    const apk = cleanApk('r71-forged');
    const v = verify(apk, t);
    expect(v.status).toBe(1);
    expect(v.stdout).toMatch(/FAIL release-source-provenance/);
    writeRec(apk, forgePass(readRec(apk)));
    for (const tree of [t, fx.tree]) {
      const r = eligible(apk, tree);
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/NOT_ELIGIBLE/);
      expect(r.stdout).not.toMatch(/^ELIGIBLE_FOR_DISTRIBUTION/m);
    }
  });

  it('an honest PASS record whose checks were edited (a check removed, details rewritten) is NOT eligible', () => {
    const apk = cleanApk('r71-checks');
    expect(verify(apk, fx.tree).status).toBe(0);
    const rec = readRec(apk);
    rec.checks = rec.checks.filter((c: { id: string }) => c.id !== 'artifact-audio');
    for (const c of rec.checks) c.detail = 'reviewed by hand';
    writeRec(apk, rec);
    const r = eligible(apk, fx.tree);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/NOT_ELIGIBLE/);
  });

  it('a FAIL record forged to PASS with its artifact SHA-256 edited to another clean build is NOT eligible', () => {
    const t = poisonedTree('sha');
    const apk = cleanApk('r71-sha-a');
    expect(verify(apk, t).status).toBe(1);
    const other = cleanApk('r71-sha-b');
    const rec = forgePass(readRec(apk));
    rec.artifact.sha256 = sha256(fs.readFileSync(other));
    rec.artifact.path = other;
    writeRec(other, rec);
    for (const tree of [t, fx.tree]) {
      const r = eligible(other, tree);
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/NOT_ELIGIBLE/);
    }
  });

  it('an honest PASS record with source.commit edited to another commit is NOT eligible for that commit', () => {
    const other = variant(fx, 'r8 harmless doc commit', (repo) => fs.writeFileSync(path.join(repo, 'docs', 'r8-note.md'), '# note\n'));
    const apk = cleanApk('r71-commit');
    expect(verify(apk, fx.tree).status).toBe(0);
    const rec = readRec(apk);
    rec.source.commit = other;
    writeRec(apk, rec);
    const r = eligible(apk, fx.tree, other);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/NOT_ELIGIBLE/);
    // ...and the unedited record is not eligible for the other commit either.
    const apk2 = cleanApk('r71-commit2');
    expect(verify(apk2, fx.tree).status).toBe(0);
    const r2 = eligible(apk2, fx.tree, other);
    expect(r2.status).toBe(1);
    expect(r2.stdout).toMatch(/NOT_ELIGIBLE/);
  });

  it('an honest PASS record judged against a different release source tree than the one verified is NOT eligible', () => {
    const apk = cleanApk('r71-othertree');
    expect(verify(apk, fx.tree).status).toBe(0);
    const r = eligible(apk, poisonedTree('other'));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/NOT_ELIGIBLE/);
  });

  it('a release source tree changed after verify (same path) is NOT eligible', () => {
    const t = treeCopy('changed-after');
    const apk = cleanApk('r71-changed-after');
    expect(verify(apk, t).status).toBe(0);
    fs.writeFileSync(path.join(t, '.env.production'), 'HAJJ_CONTENT_CHANNEL=internal-review\n');
    const r = eligible(apk, t);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/NOT_ELIGIBLE/);
    // A change in a generated path (not a provenance failure) still changes the bound tree digest.
    const t2 = treeCopy('changed-after-gen');
    const apk2 = cleanApk('r71-changed-after-gen');
    expect(verify(apk2, t2).status).toBe(0);
    fs.mkdirSync(path.join(t2, 'android', 'app'), { recursive: true });
    fs.writeFileSync(path.join(t2, 'android', 'app', 'build.gradle'), '// injected after verify\n');
    const r2 = eligible(apk2, t2);
    expect(r2.status).toBe(1);
    expect(r2.stdout).toMatch(/NOT_ELIGIBLE/);
  });

  it('a record copied from another artifact is NOT eligible (control: already refused at r7 by the SHA-256)', () => {
    const apk = cleanApk('r71-copy-src');
    expect(verify(apk, fx.tree).status).toBe(0);
    const bad = writeApk(out, 'r71-copy-dst.apk', [...apkEntries(fx.repo), { name: 'res/raw/x.png', data: excludedMp3(), store: true }]);
    fs.copyFileSync(recOf(apk), recOf(bad));
    const r = eligible(bad, fx.tree);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/NOT_ELIGIBLE/);
  });
});

describe('R7-2: package-manager, upload-filter and EAS workflow files are in the trusted configuration lock', () => {
  const put = (rel: string, body: string) => (repo: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), body);
  };
  const cases: [string, (repo: string) => void, RegExp][] = [
    ['bun.lock', put('bun.lock', '{ "lockfileVersion": 1, "workspaces": {} }\n'), /bun\.lock: build-influencing file that the lock does not list/],
    ['bun.lockb', put('bun.lockb', '#!/usr/bin/env bun\nbun-lockfile-format-v0\n'), /bun\.lockb: build-influencing file that the lock does not list/],
    ['nub.lock', put('nub.lock', 'lockfile v1\n'), /nub\.lock: build-influencing file that the lock does not list/],
    ['bunfig.toml', put('bunfig.toml', '[install]\nregistry = "https://registry.example.invalid/"\n'), /bunfig\.toml: build-influencing file that the lock does not list/],
    ['.gitignore edited', (repo) => fs.appendFileSync(path.join(repo, '.gitignore'), 'package-lock.json\n.npmrc\n'), /\.gitignore: SHA-256 .* differs from the pinned/],
    ['nested .gitignore', put('src/content/.gitignore', 'stubs/\n'), /src\/content\/\.gitignore: build-influencing file that the lock does not list/],
    ['.eas/workflows/release.yml', put('.eas/workflows/release.yml', 'jobs:\n  build:\n    type: build\n    env:\n      NODE_OPTIONS: --require ./x.js\n'), /\.eas\/workflows\/release\.yml: build-influencing file that the lock does not list/],
    ['nested package.json', put('src/content/package.json', '{ "name": "content", "react-native": "./stubs/x.js" }\n'), /src\/content\/package\.json: build-influencing file that the lock does not list/],
    ['nested bun.lock', put('modules/x/bun.lock', '{}\n'), /modules\/x\/bun\.lock: build-influencing file/],
    ['jsconfig.json', put('jsconfig.json', '{ "compilerOptions": { "baseUrl": "." } }\n'), /jsconfig\.json: build-influencing file that the lock does not list/],
    ['.config/metro.js', put('.config/metro.js', 'module.exports = {};\n'), /\.config\/metro\.js: build-influencing file that the lock does not list/],
    // .expo/ is git-ignored: force-add it, as a hostile commit (plumbing) would.
    ['committed .expo/settings.json', (repo) => (put('.expo/settings.json', '{}\n')(repo), git(repo, ['add', '-f', '.expo/settings.json'])), /\.expo\/settings\.json: build-influencing file that the lock does not list/],
  ];
  it.each(cases)('%s: make-source refuses', (name, change, why) => {
    const sha = variant(fx, `r8 lock ${name}`, change);
    const ms = rv(fx, ['make-source', '--repo', fx.repo, '--commit', sha, '--out', path.join(fx.tmp, `tree-r8-lock-${name.replace(/\W+/g, '-')}`)]);
    expect({ name, status: ms.status }).toEqual({ name, status: 1 });
    expect(ms.stderr).toMatch(why);
  });
});

describe('R7-3: a renamed excluded recording anywhere in the commit is kept out of the release source tree', () => {
  const places = ['docs/r8-figure.bin', 'vendor/r8/notes.dat', 'tools/r8/readme.txt', 'r8-root.json', 'store/r8.png'];
  it.each(places)('%s: excluded by content (make-source) and refused when restored into the tree (verify)', (rel) => {
    const sha = variant(fx, `r8 renamed mp3 ${rel}`, (repo) => {
      fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
      fs.writeFileSync(path.join(repo, rel), excludedMp3());
    });
    const t = path.join(fx.tmp, `tree-r8-mp3-${rel.replace(/\W+/g, '-')}`);
    const ms = rv(fx, ['make-source', '--repo', fx.repo, '--commit', sha, '--out', t]);
    expect(ms.status).toBe(0);
    expect(fs.existsSync(path.join(t, rel))).toBe(false);
    expect(ms.stdout).toContain(`excluded ${rel} (audio that is not approved`);
    // Restored into the tree the build used: provenance fails.
    fs.mkdirSync(path.dirname(path.join(t, rel)), { recursive: true });
    fs.writeFileSync(path.join(t, rel), excludedMp3());
    const apk = cleanApk(`r73-${rel.replace(/\W+/g, '-')}`);
    const r = verify(apk, t, sha);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL release-source-provenance/);
  });
});

describe('OTA stays BLOCKED: an expo export directory is never eligible', () => {
  it('a clean synthetic export may pass verify (inventory) but is NOT eligible', () => {
    const dir = path.join(out, 'ota-r8');
    const map = approvedAsset(fx.repo, 'map');
    fs.mkdirSync(path.join(dir, '_expo', 'static', 'js', 'android'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    const bundlePath = '_expo/static/js/android/index-0123456789abcdef.hbc';
    fs.writeFileSync(path.join(dir, bundlePath), Buffer.concat([HERMES_MAGIC, Buffer.from('Prayer times, Qibla', 'utf16le')]));
    const name = crypto.createHash('md5').update(map.data).digest('hex');
    fs.writeFileSync(path.join(dir, 'assets', name), map.data);
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ version: 0, bundler: 'metro', fileMetadata: { android: { bundle: bundlePath, assets: [{ path: `assets/${name}`, ext: 'pmtiles' }] } } }));
    const rec = path.join(out, 'ota-r8.verification.json');
    expect(verify(dir, fx.tree, fx.base, rec).status).toBe(0);
    const r = eligible(dir, fx.tree, fx.base, ['--record', rec]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/NOT_ELIGIBLE: .*OTA/);
  });
});

describe('optional external build attestation (D-ATTEST: not mandatory for the local release path)', () => {
  // Ephemeral Ed25519 test key: generated here, kept only in this test's temp fixture, never committed or packaged.
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const otherKey = crypto.generateKeyPairSync('ed25519').privateKey;
  const DOMAIN = 'smartpath-trusted-build-attestation-v1\0';
  const canonical = (v: any): string =>
    Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);
  const sign = (payload: any, key = privateKey) => ({
    schema: 'smartpath-trusted-build-attestation/1',
    keyId: 'r8-test-builder',
    payload,
    signature: crypto.sign(null, Buffer.from(DOMAIN + canonical(payload), 'utf8'), key).toString('base64'),
  });

  /** A commit whose release-verifier/trusted-build-authorities.json is `auth`, its trusted checkout and release tree. */
  const withAuthorities = (name: string, auth: any) =>
    withVerifierChange(`auth-${name}`, (root) => fs.writeFileSync(path.join(root, 'release-verifier', 'trusted-build-authorities.json'), `${JSON.stringify(auth, null, 2)}\n`));

  const payloadFor = (rec: any, over: Record<string, unknown> = {}) => ({
    artifactSha256: rec.artifact.sha256,
    sourceCommit: rec.source.commit,
    sourceTreeSha256: rec.source.sourceTreeSha256,
    verifierDigest: rec.verifier.digest,
    lockSha256: rec.verifier.lockSha256,
    approvedAssetsSha256: rec.verifier.approvedAssetsSha256,
    artifactKind: rec.artifact.kind,
    buildSystem: 'hermetic-ci',
    buildId: 'r8-test-build-1',
    buildEnvironmentDigest: 'a'.repeat(64),
    ...over,
  });

  it('the shipped trusted-build-authorities.json pins no key and does not require an attestation', () => {
    const auth = JSON.parse(fs.readFileSync(path.join(fx.trusted, 'release-verifier', 'trusted-build-authorities.json'), 'utf8'));
    expect(auth.keys).toEqual([]);
    expect(auth.requireAttestation).toBe(false);
  });

  it('without a pinned key, a supplied attestation is refused (fail closed); without one, the local path reports attestation=none', () => {
    const apk = cleanApk('att-nokey');
    expect(verify(apk, fx.tree).status).toBe(0);
    const att = path.join(out, 'att-nokey.json');
    fs.writeFileSync(att, JSON.stringify(sign(payloadFor(readRec(apk)))));
    const r = eligible(apk, fx.tree, fx.base, ['--attestation', att]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/NOT_ELIGIBLE: .*untrusted build-attestation key/);
    const r2 = eligible(apk, fx.tree);
    expect(r2.status).toBe(0);
    expect(r2.stdout).toMatch(/ELIGIBLE_FOR_DISTRIBUTION .*attestation=none/);
  });

  it('with a pinned test key: a valid attestation passes; a forged signature, a wrong artifact or an EAS/cloud build does not', () => {
    const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const { sha, f, tree } = withAuthorities('pinned', { schema: 1, requireAttestation: false, keys: [{ id: 'r8-test-builder', type: 'ed25519', publicKeyPem: pem }] });
    const apk = cleanApk('att-pinned');
    expect(verify(apk, tree, sha, undefined, f).status).toBe(0);
    const rec = readRec(apk);
    const write = (nm: string, body: unknown) => {
      const p = path.join(out, `${nm}.json`);
      fs.writeFileSync(p, JSON.stringify(body));
      return p;
    };
    const ok = eligible(apk, tree, sha, ['--attestation', write('att-ok', sign(payloadFor(rec)))], f);
    expect(ok.stdout).toMatch(/ELIGIBLE_FOR_DISTRIBUTION .*attestation=r8-test-builder/);
    expect(ok.status).toBe(0);
    const forged = eligible(apk, tree, sha, ['--attestation', write('att-forged', sign(payloadFor(rec), otherKey))], f);
    expect(forged.status).toBe(1);
    expect(forged.stdout).toMatch(/NOT_ELIGIBLE: .*signature rejected/);
    const wrongArt = eligible(apk, tree, sha, ['--attestation', write('att-wrongart', sign(payloadFor(rec, { artifactSha256: 'f'.repeat(64) })))], f);
    expect(wrongArt.status).toBe(1);
    expect(wrongArt.stdout).toMatch(/NOT_ELIGIBLE: .*artifactSha256/);
    const eas = eligible(apk, tree, sha, ['--attestation', write('att-eas', sign(payloadFor(rec, { buildSystem: 'eas-cloud' })))], f);
    expect(eas.status).toBe(1);
    expect(eas.stdout).toMatch(/NOT_ELIGIBLE: .*hermetic-ci/);
  });

  it('when an owner-reviewed verifier sets requireAttestation, eligibility without one is refused', () => {
    const { sha, f, tree } = withAuthorities('required', { schema: 1, requireAttestation: true, keys: [] });
    const apk = cleanApk('att-required');
    expect(verify(apk, tree, sha, undefined, f).status).toBe(0);
    const r = eligible(apk, tree, sha, [], f);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/NOT_ELIGIBLE: .*attestation is required/);
  });
});

describe('R7-5/R7-6/R7-7 release quarantine in the verifier (not a religious review; the app fix is separate)', () => {
  const lockOf = (root: string) => path.join(root, 'release-verifier', 'trusted-config.lock.json');
  const enApk = () => cleanApk('quarantine');

  it('the unmodified locale files of 3954e37 (Day 10 order of rites, toolJournalSub) FAIL source-quarantined-legacy-text', () => {
    const base = spawnSync('git', ['-C', ROOT, 'show', '3954e37c4fef6e93a185be8a16d01b2c95432a75:src/i18n/locales/en.ts'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    expect(base.status).toBe(0);
    const sha = variant(fx, 'r8 original en.ts', (repo) => fs.writeFileSync(path.join(repo, 'src', 'i18n', 'locales', 'en.ts'), base.stdout));
    const t = path.join(fx.tmp, 'tree-r8-original-en');
    expect(rv(fx, ['make-source', '--repo', fx.repo, '--commit', sha, '--out', t]).status).toBe(0);
    const r = verify(enApk(), t, sha);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/FAIL source-quarantined-legacy-text: src\/i18n\/locales\/en\.ts: holds [1-9]\d* quarantined legacy value/);
  });

  it('the quarantine is by exact value: renaming the key does not help; the fixture stand-in (placeholder) passes', () => {
    const base = spawnSync('git', ['-C', ROOT, 'show', '3954e37c4fef6e93a185be8a16d01b2c95432a75:src/i18n/locales/en.ts'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const renamed = base.stdout.replace('"toolJournalSub":', '"toolJournalSubtitle2":').replace('"hajjDay10OrderTitle":', '"day10Heading":');
    const sha = variant(fx, 'r8 renamed keys', (repo) => fs.writeFileSync(path.join(repo, 'src', 'i18n', 'locales', 'en.ts'), renamed));
    const t = path.join(fx.tmp, 'tree-r8-renamed-keys');
    expect(rv(fx, ['make-source', '--repo', fx.repo, '--commit', sha, '--out', t]).status).toBe(0);
    expect(verify(enApk(), t, sha).stdout).toMatch(/FAIL source-quarantined-legacy-text/);
    // The base fixture passes this check: either its values were replaced by the content-fix stand-in, or (ISL fix r8
    // part B) the app itself moved the wording and the stand-in found nothing to replace.
    const enSrc = fs.readFileSync(path.join(fx.repo, 'src', 'i18n', 'locales', 'en.ts'), 'utf8');
    expect(fx.neutralized.length === 0 ? !enSrc.includes(FIXTURE_PLACEHOLDER) : enSrc.includes(FIXTURE_PLACEHOLDER)).toBe(true);
    expect(verify(enApk(), fx.tree).stdout).toMatch(/ok   source-quarantined-legacy-text/);
  });

  it('a fiqh approval is quarantined (lock quarantinedApprovalPrefixes) even when register and text agree', () => {
    const text = someFixtureStrings(1)[0] ?? '';
    const h = sha256(Buffer.from(JSON.stringify([['en.q', text]]), 'utf8'));
    const sha = variant(fx, 'r8 fiqh approval', (repo) => {
      const reg = path.join(repo, 'src', 'content', 'contentApprovals.ts');
      fs.writeFileSync(reg, fs.readFileSync(reg, 'utf8').replace('export const CONTENT_APPROVALS: readonly ContentApproval[] = [];', `export const CONTENT_APPROVALS: readonly ContentApproval[] = [\n  { itemId: 'fiqh:r8', locale: 'en', textSha256: '${h}', reviewer: 'A B', reviewedOn: '2026-12-01' },\n];`));
      const ac = path.join(repo, 'src', 'content', 'approvedContent.ts');
      fs.writeFileSync(ac, insertFixtureContent(fs.readFileSync(ac, 'utf8'), { 'fiqh:r8': { approvals: [{ locale: 'en', textSha256: h, reviewer: 'A B', reviewedOn: '2026-12-01' }], text: { 'en.q': text } } }));
    });
    const r = verify(enApk(), fx.tree, sha);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/fiqh:r8 is quarantined/);
  });

  it('with the fiqh quarantine lifted (reviewed lock change), a French-only approval never publishes the shared English ruling', () => {
    const { sha, f, tree } = withVerifierChange('fiqh-unquarantined', (root) => {
      const l = JSON.parse(fs.readFileSync(lockOf(root), 'utf8'));
      l.quarantinedApprovalPrefixes = [];
      fs.writeFileSync(lockOf(root), `${JSON.stringify(l, null, 2)}\n`);
    });
    const [frText = '', rulingText = ''] = someFixtureStrings(2);
    const h = sha256(Buffer.from(JSON.stringify([['fr.q', frText]]), 'utf8'));
    const withFr = variant(
      fx,
      'r8 fr-only fiqh approval',
      (repo) => {
        const reg = path.join(repo, 'src', 'content', 'contentApprovals.ts');
        fs.writeFileSync(reg, fs.readFileSync(reg, 'utf8').replace('export const CONTENT_APPROVALS: readonly ContentApproval[] = [];', `export const CONTENT_APPROVALS: readonly ContentApproval[] = [\n  { itemId: 'fiqh:r8fr', locale: 'fr', textSha256: '${h}', reviewer: 'A B', reviewedOn: '2026-12-01' },\n];`));
        const ac = path.join(repo, 'src', 'content', 'approvedContent.ts');
        fs.writeFileSync(ac, insertFixtureContent(fs.readFileSync(ac, 'utf8'), { 'fiqh:r8fr': { approvals: [{ locale: 'fr', textSha256: h, reviewer: 'A B', reviewedOn: '2026-12-01' }], text: { 'fr.q': frText, ruling: JSON.stringify({ en: rulingText }) } } }));
      },
      sha,
    );
    const t = path.join(fx.tmp, 'tree-r8-fr-fiqh');
    expect(rv(f, ['make-source', '--repo', fx.repo, '--commit', withFr, '--out', t]).status).toBe(0);
    const r = verify(enApk(), t, withFr, undefined, f);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/fiqh:r8fr carries ruling, which no matching approval covers/);
    void tree;
  });
});
