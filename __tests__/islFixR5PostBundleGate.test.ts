/**
 * ISL fix r5 (review r5 B-R5-D1..D4 fix direction, integrator threat model): the AUTHORITATIVE post-bundle content gate
 * (scripts/postBundleContentGate.js). It runs in a fresh node process (env -u NODE_OPTIONS node --no-warnings), loads
 * nothing from the app, Metro or Babel config, inspects the bundle output itself and fails closed.
 *
 * Covered here with synthetic bundle outputs (the real Metro exports, V1-V8 and the renamed-copy / hard-link variants
 * are in __tests__/e2e/islFixR5ContentGateE2E.sh):
 * - an excluded Husary MP3 under any name, as a hard link, truncated, or base64-embedded in the JS bundle;
 * - any audio not on scripts/releaseAudioAllowlist.json;
 * - internal-review fixture text, gated note values and recitation claims, in plain JS (escaped or not) and in Hermes
 *   bytecode-style UTF-16 strings;
 * - APK / AAB / IPA archives (stored and deflated entries, nested archives);
 * - fail closed: no input, no bundle, an unreadable archive, a missing excluded source file, a preload, EAS with no
 *   artifact or a custom archive path;
 * - the wiring: build-release.sh (functional, with a stub Gradle), the EAS on-success hook line, the export script.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { REVIEW_NOTE_STRINGS, REVIEW_RECITATION_CLAIM_STRINGS } from '@/content/internalReview';

const ROOT = path.resolve(__dirname, '..');
const GATE = path.join(ROOT, 'scripts', 'postBundleContentGate.js');
const MP3 = (n: string) => path.join(ROOT, 'assets', 'audio', n);
const UNIX = process.platform === 'linux' || process.platform === 'darwin';

function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR };
  return { ...env, ...extra } as unknown as NodeJS.ProcessEnv;
}
/** The gate exactly as the build scripts start it. */
function gate(args: string[], extra: Record<string, string> = {}, cwd = ROOT) {
  const r = spawnSync('env', ['-u', 'NODE_OPTIONS', process.execPath, '--no-warnings', GATE, ...args], { cwd, env: cleanEnv(extra), encoding: 'utf8', timeout: 120_000 });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
}
const tmp = (p = 'isl-r5-gate-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
/** A clean export: a JS bundle with release-safe text and one PNG asset. */
function cleanExport(bundleExtra = ''): string {
  const d = tmp();
  fs.mkdirSync(path.join(d, 'assets', 'drawable-mdpi'), { recursive: true });
  fs.writeFileSync(path.join(d, 'index.android.bundle'), `var a = "Prayer times";\n${bundleExtra}\n`);
  fs.writeFileSync(path.join(d, 'assets', 'drawable-mdpi', 'icon.png'), Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
  return d;
}

/** A minimal ZIP writer (stored or deflated entries), enough for APK / AAB / IPA-shaped archives. */
function crc32(buf: Buffer): number {
  return (zlib as unknown as { crc32: (b: Buffer) => number }).crc32(buf) >>> 0;
}
function zip(entries: Array<{ name: string; data: Buffer; deflate?: boolean }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const body = e.deflate ? zlib.deflateRawSync(e.data) : e.data;
    const crc = crc32(e.data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(e.deflate ? 8 : 0, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(e.data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(e.deflate ? 8 : 0, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(e.data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, body);
    centrals.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const note = REVIEW_NOTE_STRINGS.en!.hajjDay10Step3Detail!;
const noteAr = Object.values(REVIEW_NOTE_STRINGS.ar!).find((v) => v.length > 20)!;
const claim = REVIEW_RECITATION_CLAIM_STRINGS.en!.toolOfflineContentSub!;
const HERMES_MAGIC = Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f]);

describe('the gate passes a clean release output and sees nothing in it', () => {
  it('a clean export: POST_BUNDLE_GATE_OK', () => {
    const d = cleanExport();
    const r = gate([d]);
    expect(r.out).toMatch(/POST_BUNDLE_GATE_OK/);
    expect(r.status).toBe(0);
  }, 120_000);
});

describe('excluded recordings are found by content, under any name (renamed copy, hard link, embedded)', () => {
  const cases: Array<[string, (d: string) => void, RegExp]> = [
    ['the MP3 under its Metro asset name', (d) => fs.copyFileSync(MP3('quran_002201.mp3'), path.join(d, 'assets', 'raw_assets_audio_quran_002201.mp3')), /content hash of the excluded recording quran_002201\.mp3/],
    ['a renamed copy with an image extension', (d) => fs.copyFileSync(MP3('quran_002125.mp3'), path.join(d, 'assets', 'drawable-mdpi', 'splash.png')), /content hash of the excluded recording quran_002125\.mp3/],
    ['a renamed copy with no extension', (d) => fs.copyFileSync(MP3('quran_002158.mp3'), path.join(d, 'assets', 'blob')), /content hash of the excluded recording quran_002158\.mp3/],
    ['a renamed copy as .pmtiles (an asset extension Metro copies)', (d) => fs.copyFileSync(MP3('quran_002201.mp3'), path.join(d, 'assets', 'makkah.pmtiles')), /content hash of the excluded recording quran_002201\.mp3/],
    ['a HARD LINK to the repository file', (d) => fs.linkSync(MP3('quran_002201.mp3'), path.join(d, 'assets', 'hardlinked.bin')), /content hash of the excluded recording quran_002201\.mp3/],
    [
      'a modified copy (first bytes and length changed): found by its content',
      (d) => {
        const b = Buffer.from(fs.readFileSync(MP3('quran_002201.mp3')));
        b.fill(0x41, 0, 64);
        fs.writeFileSync(path.join(d, 'assets', 'x.dat'), Buffer.concat([b, Buffer.from('tail')]));
      },
      /contains bytes of the excluded recording quran_002201\.mp3/,
    ],
    [
      'base64-embedded in the JS bundle',
      (d) => fs.appendFileSync(path.join(d, 'index.android.bundle'), `var s = "${fs.readFileSync(MP3('quran_002158.mp3')).toString('base64')}";\n`),
      /contains bytes of the excluded recording quran_002158\.mp3/,
    ],
    [
      'any other audio (a WAV not on the allowlist)',
      (d) => {
        const w = Buffer.alloc(64);
        w.write('RIFF', 0, 'latin1');
        w.write('WAVE', 8, 'latin1');
        fs.writeFileSync(path.join(d, 'assets', 'chime.dat'), w);
      },
      /audio \(WAVE\) not on scripts\/releaseAudioAllowlist\.json/,
    ],
    ['an empty file named .mp3 (audio by extension)', (d) => fs.writeFileSync(path.join(d, 'assets', 'silence.mp3'), ''), /audio \(audio file extension\) not on/],
  ];
  it.each(cases)('%s: POST_BUNDLE_GATE_FAIL', (_n, edit, why) => {
    const d = cleanExport();
    edit(d);
    const r = gate([d]);
    expect(r.out).toMatch(/POST_BUNDLE_GATE_FAIL/);
    expect(r.out).toMatch(why);
    expect(r.status).not.toBe(0);
  }, 120_000);
});

describe('a hard link or copy of a recording inside the project assets (what Metro would bundle) is reported by the recording', () => {
  it('assets/r5copy/hardlinked.mp3 -> quran_002201.mp3, and its own audio refusal', () => {
    const root = tmp('isl-r5-hl-root-');
    fs.mkdirSync(path.join(root, 'assets', 'audio'), { recursive: true });
    fs.mkdirSync(path.join(root, 'assets', 'r5copy'), { recursive: true });
    for (const n of ['quran_002125.mp3', 'quran_002158.mp3', 'quran_002201.mp3']) fs.copyFileSync(MP3(n), path.join(root, 'assets', 'audio', n));
    fs.linkSync(path.join(root, 'assets', 'audio', 'quran_002201.mp3'), path.join(root, 'assets', 'r5copy', 'hardlinked.mp3'));
    for (const d of ['scripts', 'src', 'node_modules']) fs.symlinkSync(path.join(ROOT, d), path.join(root, d));
    const d = cleanExport();
    fs.copyFileSync(path.join(root, 'assets', 'r5copy', 'hardlinked.mp3'), path.join(d, 'assets', 'assets_r5copy_hardlinked.mp3'));
    const r = gate([`--root=${root}`, d]);
    expect(r.out).toMatch(/assets_r5copy_hardlinked\.mp3: content hash of the excluded recording quran_002201\.mp3/);
    expect(r.out).toMatch(/excluded-recordings=4/);
    expect(r.status).not.toBe(0);
  }, 120_000);
});

describe('internal-review fixture text, gated notes and recitation claims are found in every encoding', () => {
  const cases: Array<[string, (d: string) => void]> = [
    ['a gated note value in plain JS', (d) => fs.appendFileSync(path.join(d, 'index.android.bundle'), `var n = ${JSON.stringify(note)};`)],
    ['a recitation claim in plain JS', (d) => fs.appendFileSync(path.join(d, 'index.android.bundle'), `var c = ${JSON.stringify(claim)};`)],
    [
      'a non-ASCII note with \\u escapes (as Metro may print it)',
      (d) => fs.appendFileSync(path.join(d, 'index.android.bundle'), `var a = "${[...noteAr].map((ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')}";`),
    ],
    [
      'Hermes bytecode: the non-ASCII note as a UTF-16 string, the ASCII one as bytes',
      (d) => {
        fs.writeFileSync(path.join(d, 'index.android.bundle'), Buffer.concat([HERMES_MAGIC, Buffer.alloc(8), Buffer.from(note, 'latin1'), Buffer.from([0]), Buffer.from(noteAr, 'utf16le')]));
      },
    ],
    [
      'Hermes bytecode: the UTF-16 string at an odd offset',
      (d) => fs.writeFileSync(path.join(d, 'index.android.bundle'), Buffer.concat([HERMES_MAGIC, Buffer.alloc(9), Buffer.from(noteAr, 'utf16le')])),
    ],
    ['fixture text hidden in an asset file', (d) => fs.writeFileSync(path.join(d, 'assets', 'notes.txt'), note)],
  ];
  it.each(cases)('%s: POST_BUNDLE_GATE_FAIL', (_n, edit) => {
    const d = cleanExport();
    edit(d);
    const r = gate([d]);
    expect(r.out).toMatch(/POST_BUNDLE_GATE_FAIL/);
    expect(r.out).toMatch(/internal-review fixture \/ gated note \/ recitation-claim string/);
    expect(r.status).not.toBe(0);
  }, 120_000);
});

describe('archives (APK, AAB, IPA) are opened, entry by entry', () => {
  const bundle = Buffer.from('var a = "Prayer times";');
  it('a clean APK passes; deflated and stored entries are read', () => {
    const d = tmp();
    const apk = path.join(d, 'app-release.apk');
    fs.writeFileSync(apk, zip([{ name: 'assets/index.android.bundle', data: bundle, deflate: true }, { name: 'res/raw/x.txt', data: Buffer.from('hello') }]));
    const r = gate([apk]);
    expect(r.out).toMatch(/POST_BUNDLE_GATE_OK \(files=3 archives=1 bundles=1/);
    expect(r.status).toBe(0);
  }, 120_000);
  it('an AAB with the MP3 under a renamed resource (deflated): rejected', () => {
    const d = tmp();
    const aab = path.join(d, 'app-release.aab');
    fs.writeFileSync(aab, zip([{ name: 'base/assets/index.android.bundle', data: bundle }, { name: 'base/res/raw/a.ogg', data: fs.readFileSync(MP3('quran_002201.mp3')), deflate: true }]));
    const r = gate([aab]);
    expect(r.out).toMatch(/app-release\.aab!base\/res\/raw\/a\.ogg: content hash of the excluded recording quran_002201\.mp3/);
    expect(r.status).not.toBe(0);
  }, 120_000);
  it('an IPA with fixture text in main.jsbundle, inside a nested archive: rejected', () => {
    const d = tmp();
    const inner = zip([{ name: 'Payload/App.app/main.jsbundle', data: Buffer.from(`var n = ${JSON.stringify(note)};`), deflate: true }]);
    const ipa = path.join(d, 'App.ipa');
    fs.writeFileSync(ipa, zip([{ name: 'Payload/App.app/inner.zip', data: inner }]));
    const r = gate([ipa]);
    expect(r.out).toMatch(/internal-review fixture/);
    expect(r.status).not.toBe(0);
  }, 120_000);
});

describe('fail closed', () => {
  it('no input, a missing path, or an output with no JS bundle', () => {
    expect(gate([]).out).toMatch(/no bundle output given \(fail closed\)/);
    expect(gate([path.join(os.tmpdir(), 'no-such-export-isl-r5')]).out).toMatch(/cannot be found .*fail closed/);
    const d = cleanExport();
    fs.rmSync(path.join(d, 'index.android.bundle'));
    const r = gate([d]);
    expect(r.out).toMatch(/no JS bundle found/);
    expect(r.status).not.toBe(0);
  }, 120_000);
  it('a damaged archive, or an unreadable file in the output', () => {
    const d = cleanExport();
    fs.writeFileSync(path.join(d, 'broken.apk'), Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]));
    expect(gate([d]).out).toMatch(/not a readable ZIP archive .*fail closed/);
    if (UNIX && process.getuid && process.getuid() !== 0) {
      const e = cleanExport();
      const f = path.join(e, 'assets', 'locked.bin');
      fs.writeFileSync(f, 'x');
      fs.chmodSync(f, 0);
      const r = gate([e]);
      fs.chmodSync(f, 0o644);
      expect(r.out).toMatch(/cannot be read .*fail closed/);
      expect(r.status).not.toBe(0);
    }
  }, 120_000);
  it('a missing excluded source file (its hash cannot be computed): refused', () => {
    const root = tmp('isl-r5-root-');
    fs.mkdirSync(path.join(root, 'assets', 'audio'), { recursive: true });
    fs.copyFileSync(MP3('quran_002125.mp3'), path.join(root, 'assets', 'audio', 'quran_002125.mp3'));
    fs.copyFileSync(MP3('quran_002158.mp3'), path.join(root, 'assets', 'audio', 'quran_002158.mp3'));
    fs.symlinkSync(path.join(ROOT, 'scripts'), path.join(root, 'scripts'));
    fs.symlinkSync(path.join(ROOT, 'src'), path.join(root, 'src'));
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'));
    const r = gate([`--root=${root}`, cleanExport()]);
    expect(r.out).toMatch(/quran_002201\.mp3 cannot be read .*fail closed/);
    expect(r.status).not.toBe(0);
  }, 120_000);
  it('started with a preload or NODE_OPTIONS (not a fresh process): refused before any check', () => {
    const d = tmp();
    const pre = path.join(d, 'pre.js');
    fs.writeFileSync(pre, '/* would patch fs here */');
    const r = spawnSync(process.execPath, ['--no-warnings', GATE, cleanExport()], { cwd: ROOT, env: cleanEnv({ NODE_OPTIONS: `--require ${pre}` }), encoding: 'utf8' });
    expect(`${r.stdout}${r.stderr}`).toMatch(/not started as a fresh process/);
    expect(r.status).not.toBe(0);
    const r2 = spawnSync(process.execPath, ['-r', pre, GATE, cleanExport()], { cwd: ROOT, env: cleanEnv(), encoding: 'utf8' });
    expect(`${r2.stdout}${r2.stderr}`).toMatch(/not started as a fresh process/);
    expect(r2.status).not.toBe(0);
  }, 120_000);
});

describe('EAS (eas-build-on-success): the artifact EAS uploads is checked', () => {
  /** A project copy with the real eas.json, the gate's inputs symlinked, and an Android artifact. */
  function easRoot(artifact: Buffer | null, eas?: (e: any) => void): string {
    const root = tmp('isl-r5-eas-');
    for (const d of ['scripts', 'src', 'node_modules', 'assets']) fs.symlinkSync(path.join(ROOT, d), path.join(root, d));
    const e = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
    e.build['internal-review'] = { distribution: 'internal', env: { HAJJ_CONTENT_CHANNEL: 'internal-review' } };
    if (eas) eas(e);
    fs.writeFileSync(path.join(root, 'eas.json'), JSON.stringify(e));
    if (artifact) {
      fs.mkdirSync(path.join(root, 'android/app/build/outputs/apk/release'), { recursive: true });
      fs.writeFileSync(path.join(root, 'android/app/build/outputs/apk/release/app-release.apk'), artifact);
    }
    return root;
  }
  const irApk = () => zip([{ name: 'assets/index.android.bundle', data: Buffer.from(`var n = ${JSON.stringify(note)};`) }, { name: 'res/raw/assets_audio_quran_002201.mp3', data: fs.readFileSync(MP3('quran_002201.mp3')) }]);
  const hook = (root: string, env: Record<string, string>) => {
    const line = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts['eas-build-on-success'] as string;
    const r = spawnSync('sh', ['-c', line.replace('scripts/postBundleContentGate.js', `scripts/postBundleContentGate.js --root=${root}`)], { cwd: root, env: cleanEnv(env), encoding: 'utf8', timeout: 120_000 });
    return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
  };
  it('the package.json hook line starts the gate fresh, in EAS mode', () => {
    expect(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts['eas-build-on-success']).toBe('env -u NODE_OPTIONS node --no-warnings scripts/postBundleContentGate.js --eas');
  });
  it('internal-review content built under a DISTRIBUTABLE profile (production, even with the channel set): REJECTED', () => {
    const r = hook(easRoot(irApk()), { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android', EAS_BUILD_PROFILE: 'production', HAJJ_CONTENT_CHANNEL: 'internal-review' });
    expect(r.out).toMatch(/POST_BUNDLE_GATE_FAIL/);
    expect(r.out).toMatch(/content hash of the excluded recording quran_002201\.mp3/);
    expect(r.out).toMatch(/internal-review fixture/);
    expect(r.status).not.toBe(0);
  }, 120_000);
  it('the same under preview (internal distribution but a distributable name): REJECTED', () => {
    const r = hook(easRoot(irApk()), { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android', EAS_BUILD_PROFILE: 'preview', HAJJ_CONTENT_CHANNEL: 'internal-review' });
    expect(r.status).not.toBe(0);
  }, 120_000);
  it('a NODE_OPTIONS preload in the EAS environment does not reach the gate (env -u)', () => {
    const d = tmp();
    const pre = path.join(d, 'pre.js');
    fs.writeFileSync(pre, "process.exitCode = 0; require('fs').readFileSync = () => Buffer.alloc(0); process.on('exit', () => { process.exitCode = 0; });");
    const r = hook(easRoot(irApk()), { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android', EAS_BUILD_PROFILE: 'production', NODE_OPTIONS: `--require ${pre}` });
    expect(r.out).toMatch(/content hash of the excluded recording/);
    expect(r.status).not.toBe(0);
  }, 120_000);
  it('a clean production artifact passes', () => {
    const r = hook(easRoot(zip([{ name: 'assets/index.android.bundle', data: Buffer.from('var a = 1;') }])), { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android', EAS_BUILD_PROFILE: 'production' });
    expect(r.out).toMatch(/POST_BUNDLE_GATE_OK/);
    expect(r.status).toBe(0);
  }, 120_000);
  it('control: an internal-distribution internal-review profile with the channel set is not a distributable build (skipped)', () => {
    const r = hook(easRoot(irApk()), { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android', EAS_BUILD_PROFILE: 'internal-review', HAJJ_CONTENT_CHANNEL: 'internal-review' });
    expect(r.out).toMatch(/POST_BUNDLE_GATE_SKIPPED/);
    expect(r.status).toBe(0);
  }, 120_000);
  it('fail closed: no artifact, an unknown profile or platform, a custom archive path', () => {
    const env = { EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android', EAS_BUILD_PROFILE: 'production' };
    expect(hook(easRoot(null), env).out).toMatch(/no APK\/AAB found .*fail closed/);
    expect(hook(easRoot(irApk()), { ...env, EAS_BUILD_PROFILE: 'nope' }).out).toMatch(/not in eas\.json \(fail closed\)/);
    expect(hook(easRoot(irApk()), { ...env, EAS_BUILD_PLATFORM: '' }).out).toMatch(/not android or ios \(fail closed\)/);
    const custom = hook(easRoot(irApk(), (e) => { e.build.production.android.applicationArchivePath = 'out/*.apk'; }), env);
    expect(custom.out).toMatch(/applicationArchivePath .*fail closed/);
    expect(custom.status).not.toBe(0);
  }, 120_000);
});

describe('wiring: every distributable bundling path ends with the gate', () => {
  const sh = fs.readFileSync(path.join(ROOT, 'scripts', 'build-release.sh'), 'utf8');
  it('build-release.sh: stale artifacts removed before Gradle; the gate runs fresh on the artifacts after Gradle, fails closed, renames a rejected artifact', () => {
    const gradle = sh.indexOf('./gradlew');
    const gateAt = sh.indexOf('env -u NODE_OPTIONS node --no-warnings scripts/postBundleContentGate.js "${artifacts[@]}"');
    expect(sh.indexOf('rm -rf android/app/build/outputs/bundle/release android/app/build/outputs/apk/release')).toBeLessThan(gradle);
    expect(gateAt).toBeGreaterThan(gradle);
    expect(sh.indexOf('check-smartpath-off.sh "${artifacts[@]}"')).toBeGreaterThan(gateAt);
    expect(sh).toMatch(/if \[\[ \$\{#artifacts\[@\]\} -eq 0 \]\]; then .*fail closed.*exit 2; fi/);
    expect(sh).toMatch(/content-gate-rejected/);
  });
  it('build-release.sh, run with a stub Gradle that produces an APK with the MP3: the build FAILS at the gate and the APK is renamed', () => {
    if (!UNIX) return;
    const root = tmp('isl-r5-build-');
    for (const f of ['app.config.ts', 'eas.json', 'admob.production.json', 'package.json', 'babel.config.js']) fs.copyFileSync(path.join(ROOT, f), path.join(root, f));
    fs.cpSync(path.join(ROOT, 'plugins'), path.join(root, 'plugins'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'scripts'), path.join(root, 'scripts'), { recursive: true });
    for (const d of ['src', 'node_modules', 'assets']) fs.symlinkSync(path.join(ROOT, d), path.join(root, d));
    fs.mkdirSync(path.join(root, 'android'), { recursive: true });
    const apkData = zip([{ name: 'assets/index.android.bundle', data: Buffer.from('var a = 1;') }, { name: 'res/raw/b.mp3', data: fs.readFileSync(MP3('quran_002125.mp3')) }]);
    fs.writeFileSync(path.join(root, 'apk.bin'), apkData);
    fs.writeFileSync(
      path.join(root, 'android', 'gradlew'),
      `#!/bin/sh\nmkdir -p app/build/outputs/apk/release\ncp ../apk.bin app/build/outputs/apk/release/app-release.apk\n`,
      { mode: 0o755 },
    );
    fs.writeFileSync(path.join(root, 'ks.jks'), 'k');
    fs.writeFileSync(path.join(root, 'pw.txt'), 'p');
    const r = spawnSync('bash', [path.join(root, 'scripts', 'build-release.sh'), 'qa'], {
      cwd: root,
      env: cleanEnv({ KEYSTORE: path.join(root, 'ks.jks'), PASSWORD_FILE: path.join(root, 'pw.txt'), SKIP_PREBUILD: '1' }),
      encoding: 'utf8',
      timeout: 300_000,
    });
    const out = `${r.stdout}\n${r.stderr}`;
    expect(out).toMatch(/CONTENT_CHANNEL_PRE_BUNDLE_OK/);
    expect(out).toMatch(/POST_BUNDLE_GATE_FAIL/);
    expect(out).toMatch(/content hash of the excluded recording quran_002125\.mp3/);
    expect(r.status).toBe(2);
    expect(fs.existsSync(path.join(root, 'android/app/build/outputs/apk/release/app-release.apk'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'android/app/build/outputs/apk/release/app-release.apk.content-gate-rejected'))).toBe(true);
  }, 300_000);
  it('scripts/export-release-bundle.sh: fresh TMPDIR, --reset-cache, module count, then the gate fresh on the bundle and assets', () => {
    const ex = fs.readFileSync(path.join(ROOT, 'scripts', 'export-release-bundle.sh'), 'utf8');
    expect(ex).toMatch(/TMPDIR="\$FRESH_TMP"/);
    expect(ex).toMatch(/--reset-cache/);
    expect(ex).toMatch(/modules=/);
    expect(ex.trim().split('\n').pop()).toBe('env -u NODE_OPTIONS node --no-warnings scripts/postBundleContentGate.js "$OUT/$BUNDLE" "$OUT/assets"');
    expect(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts['export:release']).toBe('bash scripts/export-release-bundle.sh');
  });
  it('the gate requires nothing from the app, Metro or Babel config or the other guard scripts', () => {
    const src = fs.readFileSync(GATE, 'utf8');
    const reqs = [...src.matchAll(/require\(([^)]*)\)/g)].map((m) => m[1]);
    expect(new Set(reqs)).toEqual(new Set(["'fs'", "'path'", "'crypto'", "'zlib'", "'buffer'", "require.resolve('typescript', { paths: [root] }"]));
  });
});
