#!/usr/bin/env node
/**
 * ISL fix r5 post-bundle content check. Since ISL fix r6 an EARLY WARNING only: the release gate is the independent
 * verifier release-verifier/rv (docs/RELEASE_CONTENT_GATE_IMPACT.md). It inspects the actual bundle output of a distributable build (the
 * JS bundle, plain or Hermes bytecode, and every asset file; APK / AAB / IPA archives are opened) and fails the build
 * when it finds:
 * - a file whose content hash (SHA-256) is the hash of an excluded Husary MP3 (owner decision 2026-12-08, item 1), or a
 *   file that contains a 4 KiB run of one of them (raw or base64): a renamed copy, a hard link or an embedded copy;
 * - any audio file (by extension or by its first bytes) that is not on scripts/releaseAudioAllowlist.json;
 * - any internal-review fixture string, gated note value or recitation-claim value (src/content/internalReview).
 * The hashes and the strings are computed from the repository at check time.
 *
 * It must run in a FRESH node process: callers start it as `env -u NODE_OPTIONS node --no-warnings <this file>` (no
 * NODE_OPTIONS, no preload). It requires only Node built-ins and the TypeScript parser, and nothing from the app config,
 * the Metro config, the Babel config or the other guard scripts. It fails closed: an input it cannot find or read, no JS
 * bundle among the inputs, a missing excluded source file, an archive it cannot open or too few fixture strings is a
 * failure. The pre-bundle static scan (scripts/checkContentChannel.js) and the Metro resolver stub
 * (scripts/releaseContentResolver.js) are early, best-effort layers; this check is the one that decides.
 * See docs/RELEASE_CONTENT_GATE_IMPACT.md.
 *
 * Usage:
 *   env -u NODE_OPTIONS node --no-warnings scripts/postBundleContentGate.js [--root=<repo>] <file|dir|archive>...
 *   env -u NODE_OPTIONS node --no-warnings scripts/postBundleContentGate.js --eas [--root=<repo>]   (eas-build-on-success)
 * Exit 0 = passed (or an internal-review EAS profile that may carry the content); anything else = the build fails.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const EXCLUDED_RECITATION_FILES = Object.freeze(['quran_002125.mp3', 'quran_002158.mp3', 'quran_002201.mp3']);
const AUDIO_EXTENSIONS = /\.(mp3|m4a|aac|wav|wave|ogg|oga|opus|flac|caf|aif|aiff|amr|3gp|wma|mid|midi|weba)$/i;
/** Fixture strings shorter than this, or with no space and only ASCII, are identifiers, not text (not searched). */
const MIN_STRING_LENGTH = 10;
/** Fail closed when the fixture extraction finds fewer strings than this (it found 6289 at the end of ISL fix r5). */
const MIN_FIXTURE_STRINGS = 3000;
const SAMPLE_BYTES = 4096;
const MAX_ARCHIVE_DEPTH = 4;
const INTERNAL = 'internal-review';

class GateError extends Error {}

function fail(msg) {
  throw new GateError(msg);
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** Called before anything else: the caller must have started this process without NODE_OPTIONS or preloads. */
function assertFreshProcess() {
  const extra = process.execArgv.filter((a) => a !== '--no-warnings');
  if ((process.env.NODE_OPTIONS || '').trim() !== '' || extra.length) {
    fail(`not started as a fresh process (NODE_OPTIONS=${JSON.stringify(process.env.NODE_OPTIONS || '')}, execArgv=${JSON.stringify(process.execArgv)}); run: env -u NODE_OPTIONS node --no-warnings scripts/postBundleContentGate.js`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// What is excluded (computed from the repository at check time)

function walkFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out);
    else if (e.isFile() || e.isSymbolicLink()) out.push(p);
  }
  return out;
}

function base64Variants(chunk) {
  // The base64 text of `chunk` at each of the three byte alignments, without the edge characters that depend on the
  // neighbouring bytes.
  const out = [];
  for (let shift = 0; shift < 3; shift++) {
    const b64 = chunk.subarray(shift).toString('base64');
    out.push(Buffer.from(b64.slice(4, b64.length - 8), 'latin1'));
  }
  return out;
}

/** The excluded recordings: SHA-256 and 4 KiB samples of the three Husary MP3s and of every other unlisted repo audio. */
function excludedAudio(root, allowlist) {
  const dir = path.join(root, 'assets', 'audio');
  const list = [];
  for (const f of EXCLUDED_RECITATION_FILES) {
    const p = path.join(dir, f);
    let buf;
    try {
      buf = fs.readFileSync(p);
    } catch (e) {
      fail(`excluded source file ${path.relative(root, p)} cannot be read (${e.code || e.message}); its hash is needed (fail closed)`);
    }
    if (buf.length < SAMPLE_BYTES * 4) fail(`excluded source file ${f} is too small to be the recording (fail closed)`);
    list.push({ name: f, buf });
  }
  // Every other audio file in the repository's assets that is not allowlisted is excluded the same way.
  let assetFiles = [];
  try {
    assetFiles = walkFiles(path.join(root, 'assets'));
  } catch (e) {
    fail(`assets/ cannot be read (${e.code || e.message}) (fail closed)`);
  }
  for (const p of assetFiles) {
    if (!AUDIO_EXTENSIONS.test(p) || EXCLUDED_RECITATION_FILES.includes(path.basename(p))) continue;
    const buf = fs.readFileSync(p);
    if (allowlist.has(sha256(buf))) continue;
    if (buf.length >= SAMPLE_BYTES * 4) list.push({ name: path.relative(root, p), buf });
    else list.push({ name: path.relative(root, p), buf, noSample: true });
  }
  return list.map(({ name, buf, noSample }) => {
    const mid = Math.floor(buf.length / 2);
    const raw = buf.subarray(mid, mid + SAMPLE_BYTES);
    return { name, sha256: sha256(buf), samples: noSample ? [] : [raw, ...base64Variants(raw)] };
  });
}

function readAllowlist(root) {
  const p = path.join(root, 'scripts', 'releaseAudioAllowlist.json');
  let data;
  try {
    data = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    fail(`scripts/releaseAudioAllowlist.json cannot be read as JSON (${e.code || e.message}) (fail closed)`);
  }
  if (!data || !Array.isArray(data.audio)) fail('scripts/releaseAudioAllowlist.json has no "audio" array (fail closed)');
  const set = new Set();
  for (const a of data.audio) {
    if (!a || typeof a.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(a.sha256)) fail('scripts/releaseAudioAllowlist.json has an entry without a sha256 (fail closed)');
    set.add(a.sha256);
  }
  return set;
}

/** The string values written in src/content/internalReview (TypeScript parser; property names and specifiers skipped). */
function fixtureStrings(root) {
  let ts;
  try {
    ts = require(require.resolve('typescript', { paths: [root] }));
  } catch (e) {
    fail(`the TypeScript parser cannot be loaded (${e.message}) (fail closed)`);
  }
  const dir = path.join(root, 'src', 'content', 'internalReview');
  let files;
  try {
    files = walkFiles(dir).filter((f) => /\.(ts|tsx|js)$/.test(f));
  } catch (e) {
    fail(`src/content/internalReview cannot be read (${e.code || e.message}) (fail closed)`);
  }
  for (const need of ['noteStrings', 'recitationClaims.ts']) {
    if (!fs.existsSync(path.join(dir, need))) fail(`src/content/internalReview/${need} is missing (fail closed)`);
  }
  const out = new Set();
  for (const f of files) {
    const sf = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    if (sf.parseDiagnostics && sf.parseDiagnostics.length) fail(`${path.relative(root, f)} cannot be parsed (fail closed)`);
    const visit = (n) => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
        const p = n.parent;
        const isName = p && (ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p)) && p.name === n;
        const isSpecifier = p && (ts.isImportDeclaration(p) || ts.isExportDeclaration(p)) && p.moduleSpecifier === n;
        const isType = p && ts.isLiteralTypeNode(p);
        if (!isName && !isSpecifier && !isType) out.add(n.text);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  const strings = [...out].filter((s) => s.length >= MIN_STRING_LENGTH && /\s|[^\x00-\x7f]/.test(s));
  if (strings.length < MIN_FIXTURE_STRINGS) fail(`only ${strings.length} fixture strings found in src/content/internalReview (expected at least ${MIN_FIXTURE_STRINGS}) (fail closed)`);
  return strings;
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading the bundle output

/** The entries of a ZIP archive (APK, AAB, IPA); throws on anything it cannot read. */
function zipEntries(buf, label) {
  const EOCD = 0x06054b50;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail(`${label}: not a readable ZIP archive (no end of central directory) (fail closed)`);
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) fail(`${label}: ZIP64 archive is not supported (fail closed)`);
  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) fail(`${label}: damaged central directory (fail closed)`);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (flags & 1) fail(`${label}: entry ${name} is encrypted (fail closed)`);
    if (compSize === 0xffffffff || size === 0xffffffff || local === 0xffffffff) fail(`${label}: ZIP64 entry ${name} is not supported (fail closed)`);
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) fail(`${label}: entry ${name} has no local header (fail closed)`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + compSize);
    entries.push({
      name,
      read: () => {
        let data;
        if (method === 0) data = raw;
        else if (method === 8) {
          try {
            data = zlib.inflateRawSync(raw);
          } catch (e) {
            fail(`${label}: entry ${name} cannot be inflated (${e.message}) (fail closed)`);
          }
        } else fail(`${label}: entry ${name} uses compression method ${method} (fail closed)`);
        if (data.length !== size) fail(`${label}: entry ${name} has the wrong size (fail closed)`);
        return data;
      },
    });
  }
  return entries;
}

const isZip = (buf) => buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50;
const HERMES_MAGIC = Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f]);
const isHermes = (buf) => buf.length >= 8 && buf.subarray(0, 8).equals(HERMES_MAGIC);
const isUtf8 = (buf) => {
  if (typeof require('buffer').isUtf8 === 'function') return require('buffer').isUtf8(buf);
  return !buf.toString('utf8').includes('�');
};
const isJsBundleName =(name) => /(^|\/)(index\.(android|ios)\.bundle|main\.jsbundle)$|\.(bundle|jsbundle|hbc)$/i.test(name);

/** Audio by its first bytes: ID3, an MPEG audio frame, RIFF/WAVE, Ogg, FLAC, an MP4/M4A/3GP 'ftyp', AIFF, AMR, CAF. */
function sniffAudio(buf) {
  if (buf.length < 12) return null;
  if (buf.subarray(0, 3).toString('latin1') === 'ID3') return 'ID3/MP3';
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0) return 'MPEG audio';
  const a = buf.subarray(0, 4).toString('latin1');
  if (a === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WAVE') return 'WAVE';
  if (a === 'OggS') return 'Ogg';
  if (a === 'fLaC') return 'FLAC';
  if (a === 'caff') return 'CAF';
  if (a === 'FORM' && /^AIF[FC]$/.test(buf.subarray(8, 12).toString('latin1'))) return 'AIFF';
  if (buf.subarray(0, 5).toString('latin1') === '#!AMR') return 'AMR';
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp' && /^(M4A |M4B |mp42|isom|3gp|dash)/.test(buf.subarray(8, 12).toString('latin1'))) return 'MP4 audio';
  return null;
}

function unescapeJs(text) {
  return text
    .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_m, h) => {
      const cp = parseInt(h, 16);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : _m;
    })
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(["'`\\nrt])/g, (_m, c) => ({ n: '\n', r: '\r', t: '\t' })[c] || c);
}

function scan(inputs, ctx) {
  const violations = [];
  const stats = { files: 0, bundles: 0, archives: 0 };
  // The first name wins for a hash (the three named recordings come first; a hard link or copy of one in assets/ has
  // the same hash and is reported under the recording's own name).
  const excludedByHash = new Map();
  for (const x of ctx.excluded) if (!excludedByHash.has(x.sha256)) excludedByHash.set(x.sha256, x.name);
  const asciiNeedles = ctx.strings.filter((s) => !/[^\x00-\x7f]/.test(s));
  const wideNeedles = ctx.strings.filter((s) => /[^\x00-\x7f]/.test(s));

  const checkFile = (label, name, buf, depth) => {
    stats.files++;
    if (isZip(buf)) {
      if (depth >= MAX_ARCHIVE_DEPTH) fail(`${label}: archives nested deeper than ${MAX_ARCHIVE_DEPTH} (fail closed)`);
      stats.archives++;
      for (const e of zipEntries(buf, label)) checkFile(`${label}!${e.name}`, e.name, e.read(), depth + 1);
      return;
    }
    const hash = sha256(buf);
    if (excludedByHash.has(hash)) violations.push(`${label}: content hash of the excluded recording ${excludedByHash.get(hash)}`);
    for (const x of ctx.excluded) {
      if (excludedByHash.has(hash) || x.sha256 === hash) continue;
      if (x.samples.some((s) => buf.indexOf(s) >= 0)) violations.push(`${label}: contains bytes of the excluded recording ${x.name} (embedded or encoded copy)`);
    }
    const kind = sniffAudio(buf) || (AUDIO_EXTENSIONS.test(name) ? 'audio file extension' : null);
    if (kind && !ctx.allowlist.has(hash)) violations.push(`${label}: audio (${kind}) not on scripts/releaseAudioAllowlist.json (sha256 ${hash})`);
    const bundle = isHermes(buf) || isJsBundleName(name);
    if (bundle) stats.bundles++;
    // Fixture text: UTF-8 (plain JS, Hermes one-byte strings) with JS escapes decoded, and UTF-16LE (Hermes wide strings).
    const utf8 = buf.toString('utf8');
    const text = utf8.includes('\\') ? unescapeJs(utf8) : utf8;
    const hits = [];
    for (const s of asciiNeedles) if (text.includes(s)) hits.push(s);
    // UTF-16LE is searched in Hermes bytecode and in any file that is not valid UTF-8 (a valid UTF-8 text file cannot
    // hold UTF-16 text of non-ASCII characters as raw bytes).
    const wide = isHermes(buf) || !isUtf8(buf) ? [buf.toString('utf16le'), buf.length > 1 ? buf.subarray(1).toString('utf16le') : ''] : [];
    for (const s of wideNeedles) if (text.includes(s) || wide.some((w) => w.includes(s))) hits.push(s);
    if (hits.length) {
      violations.push(`${label}: ${hits.length} internal-review fixture / gated note / recitation-claim string(s), e.g. ${hits.slice(0, 3).map((h) => JSON.stringify(h.slice(0, 80))).join(', ')}`);
    }
  };

  for (const input of inputs) {
    let st;
    try {
      st = fs.statSync(input);
    } catch (e) {
      fail(`bundle output ${input} cannot be found (${e.code || e.message}) (fail closed)`);
    }
    const files = st.isDirectory() ? walkFiles(input) : [input];
    for (const f of files) {
      let buf;
      try {
        buf = fs.readFileSync(f);
      } catch (e) {
        fail(`bundle output file ${f} cannot be read (${e.code || e.message}) (fail closed)`);
      }
      checkFile(f, f, buf, 0);
    }
  }
  if (stats.bundles === 0) fail(`no JS bundle found in ${inputs.join(', ')} (fail closed: the bundle output must be checked)`);
  return { violations, stats };
}

// ---------------------------------------------------------------------------------------------------------------------
// EAS (eas-build-on-success): the artifacts EAS would upload

const DISTRIBUTABLE_NAME = /^(release|production|preview|prod|store)([-_.].*)?$/i;
const ALLOWED_NAME = /^(development|internal-review)([-_.].*)?$/i;

function effectiveProfile(build, name, seen = new Set()) {
  const p = build && build[name];
  if (!p || typeof p !== 'object' || seen.has(name)) return null;
  seen.add(name);
  const parent = typeof p.extends === 'string' ? effectiveProfile(build, p.extends, seen) || {} : {};
  return {
    env: { ...(parent.env || {}), ...(p.env || {}) },
    distribution: p.distribution !== undefined ? p.distribution : parent.distribution,
    android: { ...(parent.android || {}), ...(p.android || {}) },
    ios: { ...(parent.ios || {}), ...(p.ios || {}) },
    buildArtifactPaths: p.buildArtifactPaths !== undefined ? p.buildArtifactPaths : parent.buildArtifactPaths,
  };
}

function easInputs(root, env) {
  let easJson;
  try {
    easJson = JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8'));
  } catch (e) {
    fail(`eas.json cannot be read (${e.code || e.message}) (fail closed)`);
  }
  const name = env.EAS_BUILD_PROFILE;
  const profile = name ? effectiveProfile((easJson && easJson.build) || {}, name) : null;
  if (!profile) fail(`EAS build profile ${JSON.stringify(name || '')} is not in eas.json (fail closed)`);
  const internalAllowed =
    String(env.HAJJ_CONTENT_CHANNEL || '').trim().toLowerCase() === INTERNAL &&
    env.UMRAH_ADS !== 'production' &&
    !DISTRIBUTABLE_NAME.test(name) &&
    ALLOWED_NAME.test(name) &&
    profile.distribution === 'internal';
  const platform = env.EAS_BUILD_PLATFORM;
  if (platform !== 'android' && platform !== 'ios') fail(`EAS_BUILD_PLATFORM ${JSON.stringify(platform || '')} is not android or ios (fail closed)`);
  if (profile[platform].applicationArchivePath || profile.buildArtifactPaths) {
    fail(`EAS profile ${name} sets applicationArchivePath / buildArtifactPaths, which this gate does not locate (fail closed)`);
  }
  if (internalAllowed) return { internalAllowed, name, inputs: [] };
  const dir = platform === 'android' ? path.join(root, 'android', 'app', 'build', 'outputs') : path.join(root, 'ios', 'build');
  let found = [];
  try {
    found = walkFiles(dir).filter((f) => (platform === 'android' ? /\.(apk|aab)$/i : /\.ipa$/i).test(f));
  } catch {
    found = [];
  }
  if (!found.length) fail(`no ${platform === 'android' ? 'APK/AAB' : 'IPA'} found under ${path.relative(root, dir)} (fail closed: the artifact EAS uploads must be checked)`);
  return { internalAllowed, name, inputs: found };
}

// ---------------------------------------------------------------------------------------------------------------------

function run(argv, env = process.env) {
  const flags = argv.filter((a) => a.startsWith('--'));
  const rootFlag = flags.find((f) => f.startsWith('--root='));
  const root = path.resolve(rootFlag ? rootFlag.slice('--root='.length) : path.join(__dirname, '..'));
  let inputs = argv.filter((a) => !a.startsWith('--')).map((a) => path.resolve(a));
  if (flags.includes('--eas')) {
    const r = easInputs(root, env);
    if (r.internalAllowed) {
      return { ok: true, lines: [`POST_BUNDLE_GATE_SKIPPED: EAS profile ${r.name} is an internal-distribution internal-review build (not distributable)`] };
    }
    inputs = r.inputs;
  }
  if (!inputs.length) fail('no bundle output given (fail closed)');
  const allowlist = readAllowlist(root);
  const ctx = { allowlist, excluded: excludedAudio(root, allowlist), strings: fixtureStrings(root) };
  const { violations, stats } = scan(inputs, ctx);
  const summary = `files=${stats.files} archives=${stats.archives} bundles=${stats.bundles} excluded-recordings=${ctx.excluded.length} fixture-strings=${ctx.strings.length}`;
  if (violations.length) {
    return {
      ok: false,
      lines: [`POST_BUNDLE_GATE_FAIL: ${violations.length} problem(s) in the bundle output; the build must not be distributed (${summary})`, ...violations.slice(0, 50).map((v) => `  ${v}`)],
    };
  }
  return { ok: true, lines: [`POST_BUNDLE_GATE_OK (${summary})`] };
}

if (require.main === module) {
  let code = 1;
  try {
    assertFreshProcess();
    const r = run(process.argv.slice(2));
    for (const l of r.lines) (r.ok ? console.log : console.error)(l);
    code = r.ok ? 0 : 1;
  } catch (e) {
    console.error(`POST_BUNDLE_GATE_FAIL: ${e instanceof GateError ? e.message : `unexpected error (fail closed): ${e && e.stack ? e.stack : e}`}`);
    code = 1;
  }
  process.exitCode = code;
}

module.exports = { run, zipEntries, sniffAudio, EXCLUDED_RECITATION_FILES };
