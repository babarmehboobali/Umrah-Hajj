/**
 * ISL-OD-1 (owner decision 2026-12-08): build-level release-content gate, used by metro.config.js and app.config.ts.
 *
 * HAJJ_CONTENT_CHANNEL=internal-review builds the clearly labelled internal review build. Anything else (unset
 * included) is a public/distributable "release" build: the three Husary recitation MP3s (everyayah.com, no verified
 * redistribution licence) are resolved to an empty stub, so Metro never copies them into the bundle. The original
 * files stay in assets/audio/ in the repository; nothing is deleted.
 */
const fs = require('fs');
const path = require('path');

const EXCLUDED_RECITATION_FILES = Object.freeze(['quran_002125.mp3', 'quran_002158.mp3', 'quran_002201.mp3']);

function resolveContentChannel(env) {
  return env && env.HAJJ_CONTENT_CHANNEL === 'internal-review' ? 'internal-review' : 'release';
}

const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const MODULES_DIR = path.join(ROOT_DIR, 'modules');
const RECITATION_DIR = path.join(ROOT_DIR, 'assets', 'audio');

/**
 * ISL fix r2 (R2-4): one canonical form for every path the gates compare. Backslashes become '/', repeated slashes and
 * './' segments collapse, '..' is applied (path.resolve), symlinks are followed with fs.realpathSync (on the deepest
 * part of the path that exists, so a request without its extension works too), and the result is lower-cased, because
 * local release builds run on case-insensitive file systems (macOS APFS, Windows). Lower-casing can only make the gate
 * stub more, never less.
 */
function canonicalPath(p) {
  if (!p) return '';
  let abs = path.resolve(String(p).replace(/\\/g, '/').replace(/\/{2,}/g, '/'));
  const rest = [];
  for (;;) {
    try {
      abs = fs.realpathSync.native ? fs.realpathSync.native(abs) : fs.realpathSync(abs);
      break;
    } catch {
      const parent = path.dirname(abs);
      if (parent === abs) break;
      rest.unshift(path.basename(abs));
      abs = parent;
    }
  }
  return path.join(abs, ...rest).replace(/\\/g, '/').toLowerCase();
}

/** A module request string with backslashes, repeated slashes and './' segments normalised (no file-system access). */
function normalizeRequest(moduleName) {
  const n = String(moduleName).replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  return path.posix.normalize(n);
}

let excludedCanonicalCache = null;
function excludedRecitationCanonical() {
  if (!excludedCanonicalCache) {
    excludedCanonicalCache = new Set(EXCLUDED_RECITATION_FILES.map((f) => canonicalPath(path.join(RECITATION_DIR, f))));
  }
  return excludedCanonicalCache;
}

/** True when an absolute file path is one of the three excluded recordings (canonical, case-insensitive). */
function isExcludedRecitationPath(absPath) {
  if (!absPath) return false;
  return excludedRecitationCanonical().has(canonicalPath(absPath));
}

/**
 * True when this module request is one of the excluded recordings and the build is a release build. Checked on the
 * normalised request string (any 'assets/audio/<file>' in any letter case) and, when the requesting file is known, on
 * the canonical path the request points to. metro.config.js also checks the resolved file (isExcludedRecitationPath).
 */
function shouldStubForRelease(moduleName, channel, originModulePath) {
  if (channel !== 'release') return false;
  const normalized = normalizeRequest(moduleName).toLowerCase();
  const base = normalized.split('/').pop();
  if (/(^|\/)assets\/audio\//.test(normalized) && EXCLUDED_RECITATION_FILES.includes(base)) return true;
  const target = requestedPath(moduleName, originModulePath);
  return target ? isExcludedRecitationPath(target) : false;
}

const RECITATION_STUB = path.resolve(__dirname, '..', 'src', 'content', 'stubs', 'excludedRecitation.js');

/**
 * ISL fix r1 (D3): the internal review fixtures (unreviewed fiqh rulings, Common Mistakes, du'a text and meanings,
 * ritual notes; see src/content/internalReview/index.ts) live in src/content/internalReview. A release build resolves
 * any request into that directory to an empty stub, so the text is never compiled into a public bundle.
 */
const INTERNAL_REVIEW_DIR = path.join(SRC_DIR, 'content', 'internalReview');
const INTERNAL_REVIEW_STUB = path.join(SRC_DIR, 'content', 'stubs', 'internalReviewContent.js');

/**
 * True when an absolute path is the internal review directory or inside it. ISL fix r2: both sides are canonical
 * (realpath, case-insensitive, any separator), so a symlinked project root or a symlinked folder cannot route around it.
 */
function isInternalReviewPath(absPath) {
  if (!absPath) return false;
  const strip = (p) => p.replace(/\.(ts|tsx|js|jsx|json)$/i, '');
  const target = strip(canonicalPath(absPath));
  const dir = strip(canonicalPath(INTERNAL_REVIEW_DIR));
  return target === dir || target.startsWith(dir + '/');
}

/**
 * Where a module request points before resolution: '@/…' and '@modules/…' aliases, relative to the requesting file,
 * absolute, or a bare 'src/…' / 'assets/…' (babel module-resolver root '.'). Null for a package name.
 */
function requestedPath(moduleName, originModulePath) {
  const name = normalizeRequest(moduleName);
  if (name.startsWith('@/')) return path.join(SRC_DIR, name.slice(2));
  if (name.startsWith('@modules/')) return path.join(MODULES_DIR, name.slice('@modules/'.length));
  // ISL fix r6: relative-ness is read from the request BEFORE path.posix.normalize, which turns './internalReview' into
  // 'internalReview' (that request then matched nothing here, and only the post-resolution check caught it). A release
  // source tree made by release-verifier/rv make-source has no src/content/internalReview, so the stub must be chosen
  // before resolution.
  const raw = String(moduleName).replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (raw === '.' || raw === '..' || raw.startsWith('./') || raw.startsWith('../')) {
    if (!originModulePath) return null;
    // The requesting file's real directory: a symlinked project root gives the same answer as the real one.
    return path.resolve(path.dirname(String(originModulePath)), raw);
  }
  if (path.isAbsolute(name)) return name;
  if (/^(src|assets|app|modules)(\/|$)/i.test(name)) return path.join(ROOT_DIR, name);
  return null;
}

/** True when a release build must replace this request with the empty internal review stub. */
function shouldStubInternalReview(moduleName, originModulePath, channel) {
  if (channel !== 'release') return false;
  return isInternalReviewPath(requestedPath(moduleName, originModulePath));
}

/** The files a Metro resolution result points to (sourceFile and assetFiles). */
function resolvedFilePaths(resolved) {
  if (!resolved || typeof resolved !== 'object') return [];
  if (resolved.type === 'sourceFile' && resolved.filePath) return [resolved.filePath];
  if (resolved.type === 'assetFiles' && Array.isArray(resolved.filePaths)) return resolved.filePaths;
  return [];
}

module.exports = {
  EXCLUDED_RECITATION_FILES,
  resolveContentChannel,
  shouldStubForRelease,
  RECITATION_STUB,
  INTERNAL_REVIEW_DIR,
  INTERNAL_REVIEW_STUB,
  isInternalReviewPath,
  shouldStubInternalReview,
  isExcludedRecitationPath,
  canonicalPath,
  normalizeRequest,
  requestedPath,
  resolvedFilePaths,
};
