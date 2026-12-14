'use strict';
/**
 * Release verifier: opens a final artifact (APK, AAB, IPA, an iOS .app directory, or an `expo export` OTA directory),
 * lists EVERY file in it, puts each file in exactly one class, and runs the content checks on every file.
 *
 * Classes (anything else is UNKNOWN, and an UNKNOWN file fails verification):
 * - js-bundle        the app's JavaScript / Hermes bundle (exact location per artifact kind); fixture strings searched.
 * - approved-asset   a file whose SHA-256 is in release-verifier/approved-assets.json.
 * - code             dex, ELF shared objects, Mach-O executables / dylibs (magic bytes checked).
 * - compiled-resource Android compiled XML (binary-XML magic in an APK, protobuf in an AAB) and the resource table.
 * - image-resource   a structurally valid PNG / WebP / JPEG (PNG chunks and CRCs walked to IEND, WebP RIFF length exact,
 *                    JPEG SOI..EOI; trailing bytes refused) in Android res/, an iOS framework or resource bundle, or an
 *                    iOS app icon at the .app root. AAPT crunches PNGs, so their hashes cannot be pinned.
 * - platform-metadata signatures, licences, manifests, version files, Kotlin builtins and the other fixed-name files a
 *                    build tool or a Gradle dependency writes (lists below, taken from this app's real release APK).
 * Strict locations: Android assets/** and every res/ file that is not compiled XML or a valid image (release builds
 * shorten res/ paths, so raw resources cannot be told apart by folder), iOS .app assets/** and fonts, and every OTA
 * asset. There only approved-asset and a short list of named generated files are accepted.
 *
 * Content checks on every file (and inside nested ZIP / gzip / zlib data, as defence in depth): audio by magic bytes or
 * extension that is not approved; a copy of an excluded recording (whole-file hash, or 4 KiB samples); internal-review
 * fixture strings that are not approved (UTF-8 with JS escapes decoded; UTF-16LE in Hermes and non-UTF-8 files).
 * This is NOT a detector of arbitrarily encoded content (owner decision 2026-12-08, item 7): source provenance, the
 * trusted configuration lock and pinned dependencies are what keep such content out.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { fail, sha256, walk, matchesAny, AUDIO_EXTENSIONS, sniffAudio, canonicalJson } = require('./common');
const { zipEntries, isZip } = require('./zip');

const MAX_DEPTH = 4;
const MAX_INFLATE = 256 * 1024 * 1024;
const HERMES_MAGIC = Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f]);
const isHermes = (b) => b.length >= 8 && b.subarray(0, 8).equals(HERMES_MAGIC);
const isElf = (b) => b.length >= 4 && b.readUInt32BE(0) === 0x7f454c46;
const isDex = (b) => b.length >= 8 && b.subarray(0, 4).toString('latin1') === 'dex\n';
const MACHO = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca]);
const isMachO = (b) => b.length >= 4 && MACHO.has(b.readUInt32BE(0));
const isBinaryXml = (b) => b.length >= 8 && b.readUInt16LE(0) === 0x0003 && b.readUInt16LE(2) === 0x0008;
const isGzip = (b) => b.length >= 3 && b[0] === 0x1f && b[1] === 0x8b && b[2] === 0x08;
const isZlib = (b) => b.length >= 2 && b[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(b[1]);

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_CHUNKS = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCV', 'cLLI', 'iTXt', 'tEXt', 'zTXt', 'bKGD', 'hIST', 'pHYs', 'sPLT', 'tIME', 'eXIf', 'acTL', 'fcTL', 'fdAT', 'npTc', 'npLb', 'npOl', 'CgBI']);

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** A structurally valid image with no trailing bytes: 'png' | 'webp' | 'jpeg' | null. */
function imageKind(b) {
  if (b.length >= 8 && b.subarray(0, 8).equals(PNG_SIG)) {
    let p = 8;
    let first = true;
    while (p + 12 <= b.length) {
      const len = b.readUInt32BE(p);
      const type = b.subarray(p + 4, p + 8).toString('latin1');
      if (p + 12 + len > b.length) return null;
      if (first && type !== 'IHDR' && type !== 'CgBI') return null;
      first = false;
      if (!PNG_CHUNKS.has(type)) return null;
      if (type !== 'CgBI' && crc32(b.subarray(p + 4, p + 8 + len)) !== b.readUInt32BE(p + 8 + len)) return null;
      p += 12 + len;
      if (type === 'IEND') return p === b.length ? 'png' : null;
    }
    return null;
  }
  if (b.length >= 20 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') {
    if (b.readUInt32LE(4) + 8 !== b.length) return null;
    let p = 12;
    while (p + 8 <= b.length) {
      const t = b.subarray(p, p + 4).toString('latin1');
      if (!['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP', 'EXIF', 'XMP '].includes(t)) return null;
      const len = b.readUInt32LE(p + 4);
      p += 8 + len + (len & 1);
    }
    return p === b.length ? 'webp' : null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9) return 'jpeg';
  return null;
}

function unescapeJs(text) {
  return text
    .replace(/\\u\{([0-9a-fA-F]+)\}/g, (m, h) => {
      const cp = parseInt(h, 16);
      return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    })
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(["'`\\nrt])/g, (_m, c) => ({ n: '\n', r: '\r', t: '\t' })[c] || c);
}

/** Multi-needle search: needles indexed by their first KEY characters (all needles are at least 10 characters). */
const KEY = 6;
function buildMatcher(needles) {
  const index = new Map();
  for (const s of needles) {
    const k = s.slice(0, KEY);
    const list = index.get(k);
    if (list) list.push(s);
    else index.set(k, [s]);
  }
  return (hay, found) => {
    const end = hay.length - KEY;
    for (let i = 0; i <= end; i++) {
      const list = index.get(hay.substr(i, KEY));
      if (!list) continue;
      for (const s of list) if (hay.startsWith(s, i)) found.add(s);
    }
  };
}

const isUtf8 = (b) => (typeof require('buffer').isUtf8 === 'function' ? require('buffer').isUtf8(b) : !b.toString('utf8').includes('�'));

// ---------------------------------------------------------------------------------------------------------------------
// Artifact kinds and their files

/** @returns {{ kind: string, files: Array<{ name: string, read: () => Buffer }>, sha256: string, bytes: number }} */
function openArtifact(p) {
  let st;
  try {
    st = fs.lstatSync(p);
  } catch (e) {
    fail(`artifact ${p} cannot be found (${e.code || e.message}) (fail closed)`);
  }
  if (st.isSymbolicLink()) fail(`artifact ${p} is a symbolic link (fail closed)`);
  if (st.isDirectory()) {
    const files = walk(p);
    const sym = files.find((f) => f.symlink);
    if (sym) fail(`artifact directory contains a symbolic link: ${sym.rel} (fail closed)`);
    const listing = files.map((f) => ({ path: f.rel, sha256: sha256(fs.readFileSync(f.abs)) }));
    const digest = `tree-sha256:${sha256(canonicalJson(listing))}`;
    const names = new Set(files.map((f) => f.rel));
    let kind;
    if (names.has('metadata.json') && files.some((f) => f.rel.startsWith('_expo/static/js/'))) kind = 'ota-export';
    else if (names.has('Info.plist') && /\.app$/i.test(path.basename(p))) kind = 'ios-app';
    else fail(`artifact directory ${p} is neither an iOS .app (Info.plist, name ending .app) nor an expo export (metadata.json and _expo/static/js/) (fail closed)`);
    return { kind, sha256: digest, bytes: files.reduce((n, f) => n + fs.statSync(f.abs).size, 0), files: files.map((f) => ({ name: f.rel, read: () => fs.readFileSync(f.abs) })) };
  }
  if (!st.isFile()) fail(`artifact ${p} is not a file or directory (fail closed)`);
  const buf = fs.readFileSync(p);
  if (!isZip(buf)) fail(`artifact ${p} is not a ZIP archive (APK, AAB or IPA expected) (fail closed)`);
  const entries = zipEntries(buf, path.basename(p));
  const names = new Set(entries.map((e) => e.name));
  let kind;
  let files = entries;
  if (names.has('AndroidManifest.xml')) kind = 'apk';
  else if (names.has('base/manifest/AndroidManifest.xml')) kind = 'aab';
  else {
    const apps = new Set(entries.map((e) => (e.name.match(/^Payload\/([^/]+\.app)\//) || [])[1]).filter(Boolean));
    if (apps.size !== 1) fail(`artifact ${p} is not an APK, AAB or IPA (fail closed)`);
    kind = 'ipa';
  }
  return { kind, sha256: sha256(buf), bytes: buf.length, files };
}

/**
 * Java resources and build metadata that Gradle dependencies put at the APK root (base/root/ in an AAB), as found in
 * the real release APK of this app (fix-r6 evidence): signatures and licences under META-INF, Kotlin builtins, library
 * version .properties and .proto descriptors, OkHttp's public-suffix list, commons-codec phonetic rule tables.
 */
const ANDROID_ROOT_RESOURCES = [
  'META-INF/**',
  'kotlin/**',
  'DebugProbesKt.bin',
  'kotlin-tooling-metadata.json',
  'okhttp3/internal/publicsuffix/NOTICE',
  'okhttp3/internal/publicsuffix/publicsuffixes.gz',
  '*.properties',
  '*.proto',
  'org/apache/commons/codec/language/**/*.txt',
  'org/apache/commons/codec/language/*.txt',
  'stamp-cert-sha256',
];
const AAB_METADATA = ['BundleConfig.pb', 'BUNDLE-METADATA/**', 'base/native.pb', 'base/assets.pb', 'base/resources.pb', 'META-INF/**'];
/** Named generated files allowed in the strict Android assets/ location. */
const ANDROID_ASSET_GENERATED = ['assets/dexopt/baseline.prof', 'assets/dexopt/baseline.profm', 'assets/app.config'];

function classifyAndroid(name, data, ctx, kind) {
  let n = name;
  if (kind === 'aab') {
    if (matchesAny(name, AAB_METADATA)) return 'platform-metadata';
    if (name === 'base/manifest/AndroidManifest.xml') return 'compiled-resource';
    if (!name.startsWith('base/')) return 'UNKNOWN';
    n = name.slice(5);
    if (n.startsWith('root/')) return matchesAny(n.slice(5), ANDROID_ROOT_RESOURCES) ? 'platform-metadata' : 'UNKNOWN';
  }
  if (n === 'assets/index.android.bundle') return 'js-bundle';
  const approved = ctx.approvedHashes.has(sha256(data));
  if (n.startsWith('assets/')) {
    if (approved) return 'approved-asset';
    if (ANDROID_ASSET_GENERATED.includes(n)) {
      if (n === 'assets/app.config') {
        try {
          JSON.parse(data.toString('utf8'));
        } catch {
          return 'UNKNOWN';
        }
      }
      return 'platform-metadata';
    }
    return 'UNKNOWN';
  }
  if (n.startsWith('res/')) {
    // Release builds shorten resource paths (res/zM.ttf), so raw resources cannot be told apart by folder: any res/
    // file that is not compiled XML or a valid image must be an approved asset by SHA-256.
    if (approved) return 'approved-asset';
    if (/\.xml$/i.test(n) && (kind === 'aab' ? !isGzip(data) && !isZlib(data) && !isZip(data) && !sniffAudio(data) : isBinaryXml(data))) return 'compiled-resource';
    if (/\.(png|webp|jpe?g)$/i.test(n) && imageKind(data)) return 'image-resource';
    return 'UNKNOWN';
  }
  if (kind === 'apk' && (n === 'AndroidManifest.xml' || n === 'resources.arsc')) return 'compiled-resource';
  if (kind === 'aab' && n === 'resources.pb') return 'compiled-resource';
  if (/^(dex\/)?classes\d*\.dex$/.test(n) && isDex(data)) return 'code';
  if (/^lib\/[^/]+\/[^/]+\.so$/.test(n) && isElf(data)) return 'code';
  if (kind === 'apk' && matchesAny(n, ANDROID_ROOT_RESOURCES)) return 'platform-metadata';
  return 'UNKNOWN';
}

const IOS_META_EXACT = ['Info.plist', 'PkgInfo', 'embedded.mobileprovision', 'PrivacyInfo.xcprivacy', 'Assets.car', 'archived-expanded-entitlements.xcent', 'SC_Info/**', '_CodeSignature/**'];

function classifyIosApp(rel, data, ctx, executable) {
  if (rel === 'main.jsbundle') return 'js-bundle';
  const hash = sha256(data);
  if (rel.startsWith('assets/') || /\.(ttf|otf)$/i.test(rel) && !rel.startsWith('Frameworks/')) return ctx.approvedHashes.has(hash) ? 'approved-asset' : 'UNKNOWN';
  if (ctx.approvedHashes.has(hash)) return 'approved-asset';
  if (executable && rel === executable) return isMachO(data) ? 'code' : 'UNKNOWN';
  if (matchesAny(rel, IOS_META_EXACT)) return 'platform-metadata';
  // Compiled interface files and localized strings.
  if (/^[^/]+\.(storyboardc|nib)(\/|$)/.test(rel) || /^[^/]+\.lproj\/[^/]+\.(strings|stringsdict|nib|plist)$/.test(rel)) return 'compiled-resource';
  // Root app icons and launch images.
  if (/^[^/]+\.png$/.test(rel) && imageKind(data)) return 'image-resource';
  // Embedded frameworks and resource bundles (pods): code, plists, privacy manifests, compiled resources, images.
  if (/^(Frameworks\/[^/]+\.framework|[^/]+\.bundle|Frameworks\/[^/]+\.framework\/[^/]+\.bundle)\//.test(rel) || /^Frameworks\/[^/]+\.dylib$/.test(rel)) {
    if (isMachO(data)) return 'code';
    if (/(^|\/)(Info\.plist|PrivacyInfo\.xcprivacy|_CodeSignature\/.*|[^/]+\.car|[^/]+\.strings|[^/]+\.stringsdict|[^/]+\.momd\/.*|[^/]+\.mom|[^/]+\.omo|[^/]+\.nib|[^/]+\.json|[^/]+\.modulemap|[^/]+\.h|app\.config)$/.test(rel)) return 'platform-metadata';
    if (imageKind(data)) return 'image-resource';
    return 'UNKNOWN';
  }
  return 'UNKNOWN';
}

function iosExecutableName(files) {
  const plist = files.find((f) => f.name === 'Info.plist');
  if (!plist) return null;
  const text = plist.read().toString('utf8');
  const m = text.match(/<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/);
  if (m) return m[1];
  // Binary plist: the executable name cannot be read without a parser; any Mach-O at the root is then accepted as code.
  return null;
}

function classifyOta(rel, data, ctx, meta) {
  if (rel === 'metadata.json') return 'platform-metadata';
  if (meta.bundles.has(rel)) return 'js-bundle';
  if (rel.startsWith('assets/')) return ctx.approvedHashes.has(sha256(data)) ? 'approved-asset' : 'UNKNOWN';
  if (rel === 'expoConfig.json' || rel === 'assetmap.json') return 'platform-metadata';
  return 'UNKNOWN';
}

// ---------------------------------------------------------------------------------------------------------------------

/**
 * @param ctx { approvedHashes:Set, audioHashes:Set, excluded:[{name,sha256,samples}], forbiddenStrings:string[] }
 * @returns { kind, sha256, bytes, inventory: {class: count}, problems: string[], files: number, bundles: number }
 */
function inspectArtifact(artifactPath, ctx) {
  const art = openArtifact(artifactPath);
  const problems = [];
  const inventory = Object.create(null);
  const asciiMatch = buildMatcher(ctx.forbiddenStrings.filter((s) => !/[^\x00-\x7f]/.test(s)));
  const wideMatch = buildMatcher(ctx.forbiddenStrings.filter((s) => /[^\x00-\x7f]/.test(s)));
  const excludedByHash = new Map(ctx.excluded.map((x) => [x.sha256, x.name]));
  let bundles = 0;
  let files = art.files;
  let prefix = '';
  let executable = null;
  let otaMeta = null;

  if (art.kind === 'ipa') {
    const app = files.map((e) => (e.name.match(/^Payload\/([^/]+\.app)\//) || [])[1]).find(Boolean);
    prefix = `Payload/${app}/`;
    for (const e of files) {
      if (!e.name.startsWith(prefix) && !matchesAny(e.name, ['iTunesMetadata.plist', 'iTunesArtwork', 'META-INF/**', 'SwiftSupport/**', 'Symbols/**', 'BCSymbolMaps/**'])) {
        problems.push(`${e.name}: UNKNOWN file outside the app bundle`);
      }
    }
  }
  if (art.kind === 'ipa' || art.kind === 'ios-app') {
    executable = iosExecutableName(files.filter((f) => f.name.startsWith(prefix)).map((f) => ({ name: f.name.slice(prefix.length), read: f.read })));
  }
  if (art.kind === 'ota-export') {
    const m = files.find((f) => f.name === 'metadata.json');
    let meta;
    try {
      meta = JSON.parse(m.read().toString('utf8'));
    } catch {
      fail('OTA export metadata.json is not JSON (fail closed)');
    }
    const fm = (meta && meta.fileMetadata) || {};
    otaMeta = { bundles: new Set(Object.values(fm).map((v) => v && v.bundle).filter((b) => typeof b === 'string')) };
    if (!otaMeta.bundles.size) fail('OTA export metadata.json names no bundle (fail closed)');
  }

  const contentChecks = (label, name, data, depth) => {
    const hash = sha256(data);
    if (excludedByHash.has(hash)) problems.push(`${label}: content hash of the excluded recording ${excludedByHash.get(hash)}`);
    else {
      for (const x of ctx.excluded) {
        if (x.samples.some((s) => data.indexOf(s) >= 0)) {
          problems.push(`${label}: contains bytes of the excluded recording ${x.name}`);
          break;
        }
      }
    }
    const audio = sniffAudio(data) || (AUDIO_EXTENSIONS.test(name) ? 'audio file extension' : null);
    if (audio && !ctx.audioHashes.has(hash)) problems.push(`${label}: audio (${audio}) that is not approved (sha256 ${hash})`);
    // Fixture strings.
    const found = new Set();
    const utf8 = data.toString('utf8');
    const text = utf8.includes('\\') ? unescapeJs(utf8) : utf8;
    asciiMatch(text, found);
    wideMatch(text, found);
    if (isHermes(data) || !isUtf8(data)) {
      for (const w of [data.toString('utf16le'), data.length > 1 ? data.subarray(1).toString('utf16le') : '']) {
        asciiMatch(w, found);
        wideMatch(w, found);
      }
    }
    if (found.size) problems.push(`${label}: ${found.size} review-only (internal-review, unapproved) string(s), e.g. ${[...found].slice(0, 3).map((s) => JSON.stringify(s.slice(0, 60))).join(', ')}`);
    // Nested data (defence in depth, not a detection claim).
    if (depth < MAX_DEPTH) {
      if (isZip(data)) {
        let inner;
        try {
          inner = zipEntries(data, label);
        } catch (e) {
          problems.push(`${label}: nested ZIP data that cannot be read (${e.message})`);
          inner = [];
        }
        for (const e of inner) contentChecks(`${label}!${e.name}`, e.name, e.read(), depth + 1);
      } else if (isGzip(data) || isZlib(data)) {
        let out = null;
        try {
          out = isGzip(data) ? zlib.gunzipSync(data, { maxOutputLength: MAX_INFLATE }) : zlib.inflateSync(data, { maxOutputLength: MAX_INFLATE });
        } catch {
          out = null; // not actually compressed data (a coincidental header): nothing more to check
        }
        if (out) contentChecks(`${label}(inflated)`, name.replace(/\.(gz|z|zz)$/i, ''), out, depth + 1);
      }
    }
  };

  for (const f of files) {
    let rel = f.name;
    if (art.kind === 'ipa') {
      if (!rel.startsWith(prefix)) {
        contentChecks(rel, rel, f.read(), 0);
        continue;
      }
      rel = rel.slice(prefix.length);
    }
    const data = f.read();
    let cls;
    if (art.kind === 'apk' || art.kind === 'aab') cls = classifyAndroid(rel, data, ctx, art.kind);
    else if (art.kind === 'ipa' || art.kind === 'ios-app') cls = classifyIosApp(rel, data, ctx, executable);
    else cls = classifyOta(rel, data, ctx, otaMeta);
    inventory[cls] = (inventory[cls] || 0) + 1;
    if (cls === 'js-bundle') bundles++;
    if (cls === 'UNKNOWN') problems.push(`${f.name}: UNKNOWN file (not an approved asset by SHA-256 and not in a documented build-generated class) sha256 ${sha256(data)}`);
    contentChecks(f.name, rel, data, 0);
  }
  if (bundles !== 1 && art.kind !== 'ota-export') problems.push(`expected exactly one JS bundle in the ${art.kind}, found ${bundles}`);
  if (art.kind === 'ota-export' && bundles < 1) problems.push('no JS bundle found in the OTA export');
  return { kind: art.kind, sha256: art.sha256, bytes: art.bytes, inventory, problems, files: files.length, bundles };
}

module.exports = { openArtifact, inspectArtifact, imageKind, buildMatcher };
