'use strict';
/**
 * SmartPath Hajj/Umrah: the INDEPENDENT release verifier (ISL fix r6). This is the release gate.
 *
 * Run it ONLY through release-verifier/rv (which starts this file with an empty environment, a fixed PATH and an
 * absolute node path), from a trusted checkout of a reviewed commit, never from npm, EAS hooks or the app's build. It
 * uses Node built-ins only and loads nothing from the app, its Expo, EAS, npm, Babel, Metro or plugin configuration, or
 * node_modules. See release-verifier/README.md and docs/RELEASE_CONTENT_GATE_IMPACT.md.
 *
 *   rv make-source --repo <git repo> --commit <full sha> --out <new dir>
 *   rv verify      --repo <git repo> --commit <full sha> --source-tree <dir> --artifact <apk|aab|ipa|.app|export dir> [--record <file>]
 *   rv eligible    --repo <git repo> --artifact <file|dir> --source-tree <dir> --expect-commit <full sha> [--record <file>] [--attestation <file>]
 *   rv print-lock  --repo <git repo> --commit <full sha>
 *
 * Exit status: 0 = PASS / ELIGIBLE / done; 1 = FAIL / NOT ELIGIBLE; 2 = usage or environment error.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VerifyError, fail, sha256, walk, canonicalJson, readJson, matchesAny, AUDIO_EXTENSIONS, sniffAudio } = require('./lib/common');
const git = require('./lib/git');
const { extractStringLiterals } = require('./lib/strings');
const { inspectArtifact } = require('./lib/artifact');
const { sourceTreeDigest, readAuthorities, verifyAttestation } = require('./lib/attestation');

const VERIFIER_DIR = __dirname;
const VERIFIER_REL = 'release-verifier';
const RECORD_SCHEMA = 'smartpath-release-verification/1';
const SOURCE_MANIFEST = '.release-source.json';
const MIN_STRING_LENGTH = 10;
const SAMPLE_BYTES = 4096;
const ALLOWED_ENV = new Set(['PATH', 'HOME', 'LC_ALL', 'RV_SANITIZED', 'TMPDIR', '__CF_USER_TEXT_ENCODING']);

// ---------------------------------------------------------------------------------------------------------------------
// The trusted verifier itself

function assertFreshProcess() {
  const extra = process.execArgv.filter((a) => a !== '--no-warnings');
  if (extra.length) fail(`started with node options ${JSON.stringify(process.execArgv)}; run release-verifier/rv`);
  const unexpected = Object.keys(process.env).filter((k) => !ALLOWED_ENV.has(k));
  if (unexpected.length) fail(`started with a non-empty environment (${unexpected.slice(0, 8).join(', ')}); run release-verifier/rv, which starts the verifier with env -i`);
  if (process.env.RV_SANITIZED !== '1') fail('not started through release-verifier/rv');
  if (process.env.PATH !== '/usr/bin:/bin') fail(`PATH is ${JSON.stringify(process.env.PATH)}, expected /usr/bin:/bin; run release-verifier/rv`);
}

/** The running verifier's files: [{ path: 'release-verifier/...', sha256 }], sorted. */
function verifierListing() {
  return walk(VERIFIER_DIR, { skip: (rel) => rel === 'node_modules' }).map((f) => {
    if (f.symlink) fail(`the verifier directory contains a symbolic link (${f.rel}) (fail closed)`);
    return { path: `${VERIFIER_REL}/${f.rel}`, sha256: sha256(fs.readFileSync(f.abs)) };
  });
}

function verifierIdentity() {
  const listing = verifierListing();
  const lockPath = path.join(VERIFIER_DIR, 'trusted-config.lock.json');
  const assetsPath = path.join(VERIFIER_DIR, 'approved-assets.json');
  return {
    digest: sha256(canonicalJson(listing)),
    listing,
    lockSha256: sha256(fs.readFileSync(lockPath)),
    approvedAssetsSha256: sha256(fs.readFileSync(assetsPath)),
    lock: readJson(lockPath, 'release-verifier/trusted-config.lock.json'),
    approvedAssets: readJson(assetsPath, 'release-verifier/approved-assets.json'),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The commit

function loadCommit(repo, commit) {
  const sha = git.resolveCommit(repo, commit);
  const entries = git.lsTree(repo, sha);
  const byPath = new Map();
  for (const e of entries) {
    if (e.type !== 'blob' || (e.mode !== '100644' && e.mode !== '100755')) {
      fail(`${e.path}: ${e.type} with mode ${e.mode} in the commit; only regular files are accepted in release source (no symbolic links, no submodules) (fail closed)`);
    }
    if (e.path.startsWith('/') || e.path.split('/').some((s) => s === '..' || s === '.git' || s === '')) fail(`${JSON.stringify(e.path)}: unsafe path in the commit (fail closed)`);
    byPath.set(e.path, e);
  }
  const cache = new Map();
  const read = (paths) => {
    const missing = paths.filter((p) => !cache.has(p));
    const blobs = git.readBlobs(repo, missing.map((p) => byPath.get(p).oid));
    for (const p of missing) cache.set(p, blobs.get(byPath.get(p).oid));
    return paths.map((p) => cache.get(p));
  };
  // ISL fix r8: bulk content scans (audio sniffing over every committed file) read in batches without caching.
  const readUncached = (paths) => {
    const blobs = git.readBlobs(repo, paths.map((p) => byPath.get(p).oid));
    return paths.map((p) => blobs.get(byPath.get(p).oid));
  };
  return { sha, entries, byPath, read, readUncached, algo: git.objectFormat(sha) };
}

/** Paths kept out of the release source tree: review-only content, and every audio file that is not approved. */
function exclusionFor(c, id) {
  if (c.exclusion) return c.exclusion;
  const lock = id.lock;
  const audioHashes = approvedAudioHashes(id);
  const excluded = new Map(); // path -> reason
  const audioCandidates = [];
  for (const e of c.entries) {
    if (matchesAny(e.path, lock.excludeFromReleaseSource)) excluded.set(e.path, 'review-only content (not in the distributable content graph)');
    else if (AUDIO_EXTENSIONS.test(e.path) || e.path.startsWith('assets/audio/')) audioCandidates.push(e.path);
  }
  // Audio by content too (ISL fix r8, R7-3): EVERY committed file, whatever its folder or extension (docs/, vendor/,
  // store/, the repository root, ...), is sniffed; a recognizable audio file that is not approved is excluded. Read in
  // bounded batches without caching. Arbitrarily encoded audio is not detected (owner point 7).
  const candidateSet = new Set(audioCandidates);
  const sniffPaths = c.entries.filter((e) => !excluded.has(e.path) && !candidateSet.has(e.path)).map((e) => e.path);
  for (let at = 0; at < sniffPaths.length; at += 64) {
    const batch = sniffPaths.slice(at, at + 64);
    const bufs = c.readUncached(batch);
    batch.forEach((p, i) => {
      if (sniffAudio(bufs[i])) audioCandidates.push(p);
    });
  }
  const audioBufs = c.read(audioCandidates);
  const excludedAudio = [];
  audioCandidates.forEach((p, i) => {
    const h = sha256(audioBufs[i]);
    if (!audioHashes.has(h)) {
      excluded.set(p, 'audio that is not approved (no verified licence)');
      excludedAudio.push({ name: p, sha256: h, buf: audioBufs[i] });
    }
  });
  c.exclusion = { excluded, excludedAudio };
  return c.exclusion;
}

function approvedAudioHashes(id) {
  return new Set((id.approvedAssets.assets || []).filter((a) => a.kind === 'audio').map((a) => a.sha256));
}

function approvedAssetHashes(id) {
  const assets = id.approvedAssets.assets;
  if (!Array.isArray(assets)) fail('release-verifier/approved-assets.json has no "assets" array (fail closed)');
  for (const a of assets) {
    if (!a || !/^[0-9a-f]{64}$/.test(a.sha256 || '') || !a.path || !a.kind || !a.licence) fail(`release-verifier/approved-assets.json: entry ${JSON.stringify(a)} needs path, sha256, kind and licence (fail closed)`);
  }
  return new Set(assets.map((a) => a.sha256));
}

// ---------------------------------------------------------------------------------------------------------------------
// Checks on the commit

function checkVerifierInCommit(c, id) {
  const inCommit = c.entries
    .filter((e) => e.path.startsWith(`${VERIFIER_REL}/`))
    .map((e) => e.path)
    .sort();
  const bufs = c.read(inCommit);
  const listing = inCommit.map((p, i) => ({ path: p, sha256: sha256(bufs[i]) }));
  const digest = sha256(canonicalJson(listing));
  if (digest !== id.digest) {
    const running = new Map(id.listing.map((f) => [f.path, f.sha256]));
    const committed = new Map(listing.map((f) => [f.path, f.sha256]));
    const diff = [...new Set([...running.keys(), ...committed.keys()])].filter((p) => running.get(p) !== committed.get(p));
    return { ok: false, detail: `the commit's release-verifier/ differs from the running trusted verifier (${diff.slice(0, 6).join(', ')}); a changed verifier, lock or allowlist must be reviewed and the trusted checkout updated first` };
  }
  return { ok: true, detail: `release-verifier/ in the commit equals the running verifier (digest ${digest})` };
}

/** Trusted configuration lock: every build-influencing file must match its pinned SHA-256; no unlisted one may exist. */
function lockProblems(lock, files /* Map path -> () => Buffer */) {
  const problems = [];
  if (!lock || lock.schema !== 1 || typeof lock.files !== 'object' || !Array.isArray(lock.configPatterns)) fail('trusted-config.lock.json is malformed (fail closed)');
  for (const [p, want] of Object.entries(lock.files)) {
    const get = files.get(p);
    if (want === null) {
      if (get) problems.push(`${p}: must not exist (pinned absent)`);
      continue;
    }
    if (!get) {
      problems.push(`${p}: pinned file is missing`);
      continue;
    }
    const got = sha256(get());
    if (got !== want) problems.push(`${p}: SHA-256 ${got} differs from the pinned ${want}`);
  }
  for (const p of files.keys()) {
    if (p.startsWith(`${VERIFIER_REL}/`)) continue;
    if (matchesAny(p, lock.configPatterns) && !(p in lock.files)) problems.push(`${p}: build-influencing file that the lock does not list`);
  }
  return problems;
}

function checkLockOnCommit(c, id) {
  const files = new Map(c.entries.map((e) => [e.path, () => c.read([e.path])[0]]));
  const problems = lockProblems(id.lock, files);
  return problems.length ? { ok: false, detail: problems.join('; ') } : { ok: true, detail: `${Object.keys(id.lock.files).length} pinned files match; no unlisted build-influencing file` };
}

function checkNoOta(c, id) {
  const problems = [];
  const forbidden = id.lock.forbiddenDependencies || [];
  const [pkgBuf] = c.read(['package.json']);
  const pkg = JSON.parse(pkgBuf.toString('utf8'));
  for (const d of forbidden) {
    for (const k of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) if (pkg[k] && pkg[k][d]) problems.push(`package.json ${k} has ${d}`);
  }
  if (c.byPath.has('package-lock.json')) {
    const lockJson = JSON.parse(c.read(['package-lock.json'])[0].toString('utf8'));
    for (const d of forbidden) if (lockJson.packages && Object.keys(lockJson.packages).some((k) => k === `node_modules/${d}` || k.endsWith(`/node_modules/${d}`))) problems.push(`package-lock.json installs ${d}`);
  }
  for (const p of ['app.config.ts', 'app.config.js', 'app.json']) {
    if (!c.byPath.has(p)) continue;
    const t = c.read([p])[0].toString('utf8');
    if (/(^|[\s{,"'])updates["']?\s*:/m.test(t) || /runtimeVersion/.test(t)) problems.push(`${p} configures OTA updates (updates / runtimeVersion)`);
  }
  return problems.length ? { ok: false, detail: `${problems.join('; ')}: an OTA update channel needs its own reviewed release process (each export verified with rv verify)` } : { ok: true, detail: `no ${forbidden.join(', ')} dependency and no updates / runtimeVersion config: the app has no OTA channel` };
}

/**
 * ISL fix r6: the part of an approved item's text that an approval in `locale` covers (same rule as localeSlice in
 * src/content/reviewText.ts, reimplemented here so the verifier loads nothing from the app).
 */
function localeSlice(itemId, payload, locale) {
  const parts = String(itemId).split(':');
  const out = {};
  if (parts[0] === 'dua-arabic') {
    if (locale !== 'ar') return null;
    for (const f of ['arabic', 'transliteration']) if (typeof payload[f] === 'string') out[f] = payload[f];
  } else if (parts[0] === 'dua-meaning') {
    if (locale !== parts[2] || typeof payload.meaning !== 'string') return null;
    out.meaning = payload.meaning;
  } else {
    for (const [k, v] of Object.entries(payload)) if (k.startsWith(`${locale}.`) && typeof v === 'string') out[k] = v;
    if (!Object.keys(out).length) return null;
    // ISL fix r8 (R7-5): the shared ruling / keys fields are English text. Only an English approval covers them; an
    // approval in another language never publishes them.
    if (parts[0] === 'fiqh' && locale === 'en') for (const f of ['ruling', 'keys']) if (typeof payload[f] === 'string') out[f] = payload[f];
  }
  return Object.keys(out).length ? out : null;
}

function jsonStringLeaves(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) jsonStringLeaves(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) jsonStringLeaves(x, out);
  return out;
}

/** Review-only fixture strings and the approved subset, from the commit. */
/**
 * Owner 2026-12-13 source quotation policy. Disabled unless the separately trusted lock explicitly pins this
 * exact policy JSON. This is not human scholarly approval and admits no fiqh, audio or new quotation IDs.
 */
function sourceVerifiedQuoteAcceptances(c, lock, problems) {
  const descriptor = lock.sourceVerifiedQuotationPolicy;
  if (descriptor === undefined) return [];
  const file = 'src/content/sourceVerifiedDuas.json';
  const decision = '2026-12-13-source-verified-core-duas';
  if (!descriptor || canonicalJson(descriptor) !== canonicalJson({ file, ownerDecision: decision }) ||
      !lock.configPatterns.includes(file) || !/^[0-9a-f]{64}$/.test(lock.files[file] || '')) {
    problems.push('source quotation policy is not explicitly pinned by the trusted lock');
    return [];
  }
  let policy;
  try {
    const bytes = c.read([file])[0];
    if (sha256(bytes) !== lock.files[file]) throw new Error('SHA-256 differs from the trusted policy pin');
    policy = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    problems.push(`source quotation policy cannot be trusted: ${error.message}`);
    return [];
  }
  const ids = ['tawaf-yemeni', 'maqam-ibrahim-ayah', 'sai-safa', 'talbiyah', 'kaaba-accept', 'muzdalifah-dhikr',
    'jamarat-takbir', 'sacrifice', 'travel', 'hasbunallah', 'yunus', 'steadfast-heart', 'parents'];
  const fields = ['itemId', 'locale', 'textSha256', 'basis', 'ownerDecision', 'verifiedBy', 'verifiedOn', 'status', 'sourceRefs', 'textRelation'].sort();
  if (!policy || policy.schema !== 'hajj-source-verified-core13-policy-v1' || policy.ownerDecision !== decision ||
      policy.verifiedBy !== 'OpenAI ChatGPT research' || policy.verifiedOn !== '2026-12-13' ||
      policy.verifiedOn > new Date().toISOString().slice(0, 10) || policy.humanScholarlyReview !== false ||
      !policy.items || canonicalJson(Object.keys(policy.items).sort()) !== canonicalJson(ids.slice().sort()) ||
      !Array.isArray(policy.acceptances) || policy.acceptances.length !== 39) {
    problems.push('source quotation policy has an invalid scope or provenance');
    return [];
  }
  const seen = new Set();
  for (const a of policy.acceptances) {
    const parts = a && typeof a.itemId === 'string' ? a.itemId.split(':') : [];
    const quote = parts[1];
    const shape = (parts.length === 2 && parts[0] === 'dua-arabic' && a.locale === 'ar') ||
      (parts.length === 3 && parts[0] === 'dua-meaning' && ['en', 'ur'].includes(a.locale) && parts[2] === a.locale);
    const item = policy.items[quote];
    const key = a && `${a.itemId}|${a.locale}`;
    if (!shape || !ids.includes(quote) || !item || seen.has(key) || canonicalJson(Object.keys(a).sort()) !== canonicalJson(fields) ||
        a.basis !== 'source_verified_quotation' || a.ownerDecision !== decision || a.verifiedBy !== policy.verifiedBy ||
        a.verifiedOn !== policy.verifiedOn || a.status !== 'source_verified' || !/^[0-9a-f]{64}$/.test(a.textSha256) ||
        !Array.isArray(item.sourceRefs) || item.sourceRefs.length < 1 ||
        item.sourceRefs.some((reference) => !reference || !/^https:\/\/(quran\.com|sunnah\.com)\//.test(reference.url)) ||
        canonicalJson(a.sourceRefs) !== canonicalJson(item.sourceRefs.map((reference) => reference.url)) || a.textRelation !== item.textRelation) {
      problems.push('source quotation policy contains an invalid item, locale, hash, reference or provenance record');
      return [];
    }
    seen.add(key);
  }
  return policy.acceptances;
}

function contentFromCommit(c, id) {
  const lock = id.lock;
  const fixturePaths = c.entries.map((e) => e.path).filter((p) => matchesAny(p, lock.excludeFromReleaseSource));
  const tsLike = fixturePaths.filter((p) => /\.(ts|js|mjs|cjs)$/.test(p));
  const odd = fixturePaths.filter((p) => !/\.(ts|js|mjs|cjs|json|md)$/.test(p));
  if (odd.length) fail(`review-only content in a form the verifier cannot read: ${odd.slice(0, 5).join(', ')} (fail closed)`);
  const all = new Set();
  const bufs = c.read(tsLike);
  tsLike.forEach((p, i) => {
    let r;
    try {
      r = extractStringLiterals(bufs[i].toString('utf8'));
    } catch (e) {
      fail(`${p}: ${e.message}`);
    }
    for (const s of r.values) all.add(s);
  });
  const strings = [...all].filter((s) => s.length >= MIN_STRING_LENGTH && /\s|[^\x00-\x7f]/.test(s));
  if (strings.length < (lock.minFixtureStrings || 1)) fail(`only ${strings.length} review-only strings found (expected at least ${lock.minFixtureStrings}) (fail closed)`);

  // Approved content provenance: src/content/approvedContent.ts must be the generated module (JSON body) and agree with
  // the approvals register; every approved text must be unchanged fixture text.
  const problems = [];
  const approvedFile = lock.approvedContentModule;
  const registerFile = lock.approvalsRegister;
  const [approvedBuf, registerBuf] = c.read([approvedFile, registerFile]);
  const src = approvedBuf.toString('utf8');
  const marker = 'export const APPROVED_CONTENT: Readonly<Record<string, ApprovedContentEntry>> = ';
  const at = src.indexOf(marker);
  let approved = null;
  if (at < 0 || src.indexOf(marker, at + 1) >= 0 || !src.endsWith(';\n')) problems.push(`${approvedFile} is not the generated module (one APPROVED_CONTENT declaration with a JSON body)`);
  else {
    try {
      approved = JSON.parse(src.slice(at + marker.length, src.length - 2));
    } catch (e) {
      problems.push(`${approvedFile}: APPROVED_CONTENT body is not JSON (${e.message})`);
    }
    const header = src.slice(0, at);
    const headerCode = header
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace(/export interface ApprovedLocale \{[^}]*\}/, '')
      .replace(/export interface ApprovedContentEntry \{[^}]*\}/, '')
      .trim();
    if (headerCode) problems.push(`${approvedFile}: unexpected code before APPROVED_CONTENT`);
  }
  // ISL fix r6 (owner decision 2026-12-08): approvals are per item, per language and per reviewed version. Each register
  // entry is { itemId, locale, textSha256, reviewer, reviewedOn } (string literals, in this order).
  const reg = registerBuf.toString('utf8');
  const regAt = reg.indexOf('export const CONTENT_APPROVALS');
  const regEnd = regAt >= 0 ? reg.indexOf('];', regAt) : -1;
  if (regAt < 0 || regEnd < 0) problems.push(`${registerFile}: CONTENT_APPROVALS not found`);
  const register = new Map(); // `${itemId}|${locale}` -> { textSha256, reviewer, reviewedOn }
  if (regAt >= 0 && regEnd >= 0) {
    const body = reg.slice(reg.indexOf('[', reg.indexOf('=', regAt)), regEnd + 1);
    try {
      extractStringLiterals(body);
    } catch (e) {
      problems.push(`${registerFile}: ${e.message}`);
    }
    const lit = (n) => `(['"\`])((?:\\\\.|(?!\\${n}).)*)\\${n}`;
    const re = new RegExp(`itemId\\s*:\\s*${lit(1)}\\s*,\\s*locale\\s*:\\s*${lit(3)}\\s*,\\s*textSha256\\s*:\\s*${lit(5)}\\s*,\\s*reviewer\\s*:\\s*${lit(7)}\\s*,\\s*reviewedOn\\s*:\\s*${lit(9)}`, 'g');
    let m;
    let count = 0;
    while ((m = re.exec(body))) {
      const key = `${m[2]}|${m[4]}`;
      if (register.has(key)) problems.push(`${registerFile}: ${m[2]} (${m[4]}) approved twice`);
      if (!/^[0-9a-f]{64}$/.test(m[6])) problems.push(`${registerFile}: ${m[2]} (${m[4]}) textSha256 is not a SHA-256`);
      register.set(key, { textSha256: m[6], reviewer: m[8], reviewedOn: m[10] });
      count++;
    }
    if ((body.match(/itemId\s*:/g) || []).length !== count) problems.push(`${registerFile}: every approval must be written as { itemId, locale, textSha256, reviewer, reviewedOn } literals`);
  }
  for (const acceptance of sourceVerifiedQuoteAcceptances(c, lock, problems)) {
    const { itemId, locale, ...metadata } = acceptance;
    const key = `${itemId}|${locale}`;
    if (register.has(key)) problems.push(`${registerFile}: ${itemId} (${locale}) has both human and source acceptances`);
    else register.set(key, metadata);
  }
  const allowed = new Set();
  const quarantined = Array.isArray(lock.quarantinedApprovalPrefixes) ? lock.quarantinedApprovalPrefixes : null;
  if (!quarantined) problems.push('release-verifier/trusted-config.lock.json has no quarantinedApprovalPrefixes list (fail closed)');
  if (approved && typeof approved === 'object') {
    for (const [itemId, entry] of Object.entries(approved)) {
      // ISL fix r8 (R7-5): fiqh approvals stay quarantined until the app's per-language fiqh views are fixed and
      // independently qualified (the r7 runtime shows the shared English ruling in every language, unlabelled).
      // Lifting the quarantine is a reviewed lock change.
      const q = (quarantined || []).find((pre) => itemId.startsWith(pre));
      if (q) {
        problems.push(`${approvedFile}: ${itemId} is quarantined (${q}*: the per-language runtime view is not yet qualified)`);
        continue;
      }
      const text = entry && entry.text && typeof entry.text === 'object' ? entry.text : null;
      const list = entry && Array.isArray(entry.approvals) ? entry.approvals : null;
      if (!text || !Object.keys(text).length) {
        problems.push(`${approvedFile}: ${itemId} has no text`);
        continue;
      }
      if (!list || !list.length) {
        problems.push(`${approvedFile}: ${itemId} has no per-language approvals`);
        continue;
      }
      const covered = new Set();
      const seenLocales = new Set();
      for (const a of list) {
        if (!a || typeof a.locale !== 'string' || seenLocales.has(a.locale)) {
          problems.push(`${approvedFile}: ${itemId} has a missing or duplicate acceptance locale`);
          continue;
        }
        seenLocales.add(a.locale);
        const r = a && register.get(`${itemId}|${a.locale}`);
        if (!r) {
          problems.push(`${approvedFile}: ${itemId} (${a && a.locale}) is not in the approvals register`);
          continue;
        }
        if (canonicalJson(a) !== canonicalJson({ locale: a.locale, ...r })) {
          problems.push(`${approvedFile}: ${itemId} (${a.locale}) hash or acceptance provenance differs from its register`);
          continue;
        }
        const slice = localeSlice(itemId, text, a.locale);
        if (!slice || sha256(JSON.stringify(Object.keys(slice).sort().map((k) => [k, slice[k]]))) !== a.textSha256) {
          problems.push(`${approvedFile}: ${itemId} (${a.locale}) text does not match the reviewed version (SHA-256)`);
          continue;
        }
        for (const k of Object.keys(slice)) covered.add(k);
      }
      for (const [k, t] of Object.entries(text)) {
        if (!covered.has(k)) {
          problems.push(`${approvedFile}: ${itemId} carries ${k}, which no matching approval covers (another language's text is never published)`);
          continue;
        }
        if (typeof t !== 'string') problems.push(`${approvedFile}: ${itemId} text is not unchanged review fixture text`);
        else if (k === 'ruling' || k === 'keys') {
          let leaves = [];
          try {
            leaves = jsonStringLeaves(JSON.parse(t));
          } catch {
            problems.push(`${approvedFile}: ${itemId} ${k} is not JSON`);
          }
          for (const leaf of leaves) {
            if (leaf.length >= MIN_STRING_LENGTH && /\s|[^\x00-\x7f]/.test(leaf)) {
              if (!all.has(leaf)) problems.push(`${approvedFile}: ${itemId} ${k} holds text that is not unchanged review fixture text`);
              else allowed.add(leaf);
            }
          }
        } else if (!all.has(t)) problems.push(`${approvedFile}: ${itemId} text is not unchanged review fixture text`);
        else allowed.add(t);
      }
    }
  }
  const forbidden = strings.filter((s) => !allowed.has(s));
  return { forbidden, total: strings.length, approvedItems: approved ? Object.keys(approved).length : 0, approvedStrings: allowed.size, problems };
}

// ---------------------------------------------------------------------------------------------------------------------
// The release source tree

function makeSource(repo, commit, out, id) {
  const c = loadCommit(repo, commit);
  const v = checkVerifierInCommit(c, id);
  if (!v.ok) fail(v.detail);
  const l = checkLockOnCommit(c, id);
  if (!l.ok) fail(`trusted configuration lock: ${l.detail}`);
  if (fs.existsSync(out) && fs.readdirSync(out).length) fail(`${out} exists and is not empty`);
  const { excluded } = exclusionFor(c, id);
  const keep = c.entries.filter((e) => !excluded.has(e.path));
  const bufs = c.read(keep.map((e) => e.path));
  fs.mkdirSync(out, { recursive: true });
  keep.forEach((e, i) => {
    const dest = path.join(out, ...e.path.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bufs[i], { mode: e.mode === '100755' ? 0o755 : 0o644 });
  });
  const manifest = {
    schema: 'smartpath-release-source/1',
    commit: c.sha,
    verifierDigest: id.digest,
    lockSha256: id.lockSha256,
    files: keep.length,
    excluded: [...excluded.entries()].map(([p, reason]) => ({ path: p, reason })).sort((a, b) => (a.path < b.path ? -1 : 1)),
  };
  fs.writeFileSync(path.join(out, SOURCE_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function checkSourceTree(c, id, tree) {
  const problems = [];
  if (!fs.existsSync(tree) || !fs.statSync(tree).isDirectory()) fail(`--source-tree ${tree} is not a directory`);
  const gen = id.lock.generatedPaths || [];
  const { excluded } = exclusionFor(c, id);
  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(tree, SOURCE_MANIFEST), 'utf8'));
  } catch {
    problems.push(`${SOURCE_MANIFEST} missing: the tree was not made by rv make-source`);
  }
  if (manifest && manifest.commit !== c.sha) problems.push(`${SOURCE_MANIFEST} names commit ${manifest.commit}, not ${c.sha}`);
  const files = walk(tree, { skip: (rel) => matchesAny(rel, gen) || matchesAny(`${rel}/`, gen) });
  const seen = new Set();
  for (const f of files) {
    if (f.rel === SOURCE_MANIFEST) continue;
    seen.add(f.rel);
    if (f.symlink) {
      problems.push(`${f.rel}: symbolic link in the release source`);
      continue;
    }
    const e = c.byPath.get(f.rel);
    if (excluded.has(f.rel)) {
      problems.push(`${f.rel}: excluded (${excluded.get(f.rel)}) but present in the release source`);
      continue;
    }
    if (!e) {
      problems.push(`${f.rel}: not in commit ${c.sha.slice(0, 12)} (added to the release source)`);
      continue;
    }
    const buf = fs.readFileSync(f.abs);
    if (git.blobOid(buf, c.algo) !== e.oid) problems.push(`${f.rel}: differs from commit ${c.sha.slice(0, 12)}`);
  }
  for (const e of c.entries) {
    if (excluded.has(e.path) || seen.has(e.path)) continue;
    if (matchesAny(e.path, gen)) continue;
    problems.push(`${e.path}: in the commit but missing from the release source`);
  }
  // The lock on the tree as built (the same files, read from disk).
  const lockFiles = new Map(files.filter((f) => !f.symlink && f.rel !== SOURCE_MANIFEST).map((f) => [f.rel, () => fs.readFileSync(f.abs)]));
  for (const p of lockProblems(id.lock, lockFiles)) problems.push(`lock: ${p}`);
  // Controlled dependencies: node_modules (when present) holds exactly the package-lock.json versions.
  const nm = path.join(tree, 'node_modules');
  let depDetail = 'node_modules not present';
  if (fs.existsSync(nm)) {
    const lockJson = JSON.parse(fs.readFileSync(path.join(tree, 'package-lock.json'), 'utf8'));
    const pkgs = lockJson.packages || {};
    let checked = 0;
    for (const [k, v] of Object.entries(pkgs)) {
      if (!k.startsWith('node_modules/') || v.link) continue;
      const pj = path.join(tree, k, 'package.json');
      let got;
      try {
        got = JSON.parse(fs.readFileSync(pj, 'utf8')).version;
      } catch {
        if (!v.optional && !v.peer) problems.push(`${k}: in package-lock.json but not installed`);
        continue;
      }
      checked++;
      if (got !== v.version) problems.push(`${k}: installed ${got}, package-lock.json pins ${v.version}`);
    }
    // Packages installed at the top level that the lock does not list.
    for (const name of fs.readdirSync(nm)) {
      if (name.startsWith('.')) continue;
      const scoped = name.startsWith('@') ? fs.readdirSync(path.join(nm, name)).map((s) => `${name}/${s}`) : [name];
      for (const s of scoped) if (!pkgs[`node_modules/${s}`]) problems.push(`node_modules/${s}: installed but not in package-lock.json`);
    }
    depDetail = `${checked} installed packages match package-lock.json versions`;
  }
  return { ok: problems.length === 0, detail: problems.length ? problems.slice(0, 40).join('; ') + (problems.length > 40 ? `; ... ${problems.length - 40} more` : '') : `release source equals commit ${c.sha.slice(0, 12)} minus ${excluded.size} excluded paths; ${depDetail}`, problemCount: problems.length };
}

// ---------------------------------------------------------------------------------------------------------------------
// Verification

function excludedSamples(excludedAudio) {
  return excludedAudio.map(({ name, sha256: h, buf }) => {
    const samples = [];
    if (buf.length >= SAMPLE_BYTES * 4) for (const at of [0.25, 0.5, 0.75]) samples.push(buf.subarray(Math.floor(buf.length * at), Math.floor(buf.length * at) + SAMPLE_BYTES));
    return { name, sha256: h, samples };
  });
}

/**
 * ISL fix r8 (R7-6, R7-7): legacy locale text that review r7 found ungated in release (the Day 10 order of rites and its
 * step titles, and a tool subtitle promising saved du'as) is quarantined by the SHA-256 of its exact current values in
 * every locale (trusted-config.lock.json quarantinedLocaleText; hashes only, no text in the lock). Any distributable
 * src/i18n source that still holds one of these values fails. This is a release quarantine, not a religious review:
 * the app must move the wording (unchanged) to review-only content or replace non-religious copy, and gate the screens.
 */
function checkQuarantinedLocaleText(c, id) {
  const q = id.lock.quarantinedLocaleText;
  if (!q || !Array.isArray(q.sha256) || !q.sha256.length || !q.sha256.every((h) => /^[0-9a-f]{64}$/.test(h)) || !Array.isArray(q.paths) || !q.paths.length) {
    return { ok: false, detail: 'trusted-config.lock.json quarantinedLocaleText (paths, sha256) is missing or malformed (fail closed)' };
  }
  const want = new Set(q.sha256);
  const files = c.entries.map((e) => e.path).filter((p) => matchesAny(p, q.paths) && !matchesAny(p, id.lock.excludeFromReleaseSource));
  const problems = [];
  for (let at = 0; at < files.length; at += 64) {
    const batch = files.slice(at, at + 64);
    const bufs = c.readUncached(batch);
    batch.forEach((p, i) => {
      let values;
      try {
        values = extractStringLiterals(bufs[i].toString('utf8')).values;
      } catch (e) {
        problems.push(`${p}: cannot be read (${e.message})`);
        return;
      }
      const hits = values.filter((v) => want.has(sha256(Buffer.from(v, 'utf8'))));
      if (hits.length) problems.push(`${p}: holds ${hits.length} quarantined legacy value(s) (${(q.keys || []).join(', ')})`);
    });
  }
  return problems.length ? { ok: false, detail: problems.slice(0, 30).join('; ') + (problems.length > 30 ? `; ... ${problems.length - 30} more` : '') } : { ok: true, detail: `${files.length} distributable locale sources hold none of the ${want.size} quarantined legacy values` };
}

/** Commit-level and artifact-level checks (shared by verify and eligible). The release source tree is mandatory. */
function runChecks(repo, commit, artifact, id, sourceTree) {
  if (typeof sourceTree !== 'string' || !sourceTree) fail('the release source tree (--source-tree) is mandatory; release-source-provenance is never skipped (fail closed)');
  const checks = [];
  const add = (cid, r) => checks.push({ id: cid, ok: !!r.ok, detail: r.detail });
  const c = loadCommit(repo, commit);
  add('verifier-matches-commit', checkVerifierInCommit(c, id));
  add('trusted-config-lock', checkLockOnCommit(c, id));
  add('no-ota-channel', checkNoOta(c, id));
  add('release-source-provenance', checkSourceTree(c, id, sourceTree));
  add('source-quarantined-legacy-text', checkQuarantinedLocaleText(c, id));
  const content = contentFromCommit(c, id);
  add('approved-content-provenance', content.problems.length ? { ok: false, detail: content.problems.join('; ') } : { ok: true, detail: `${content.approvedItems} approved item(s), ${content.approvedStrings} approved string(s); ${content.forbidden.length} of ${content.total} review-only strings must be absent` });
  const { excludedAudio } = exclusionFor(c, id);
  const ctx = {
    approvedHashes: approvedAssetHashes(id),
    audioHashes: approvedAudioHashes(id),
    excluded: excludedSamples(excludedAudio),
    forbiddenStrings: content.forbidden,
  };
  const art = inspectArtifact(artifact, ctx);
  const unknown = art.problems.filter((p) => p.includes('UNKNOWN'));
  const audio = art.problems.filter((p) => /audio|excluded recording/.test(p));
  const strings = art.problems.filter((p) => p.includes('review-only'));
  const other = art.problems.filter((p) => !unknown.includes(p) && !audio.includes(p) && !strings.includes(p));
  const summarize = (list, okText) => (list.length ? { ok: false, detail: list.slice(0, 25).join('; ') + (list.length > 25 ? `; ... ${list.length - 25} more` : '') } : { ok: true, detail: okText });
  add('artifact-inventory', summarize([...unknown, ...other], `${art.files} files classified: ${JSON.stringify(art.inventory)}`));
  add('artifact-audio', summarize(audio, `no unapproved audio and no copy of the ${excludedAudio.length} excluded recording(s)`));
  add('artifact-review-only-strings', summarize(strings, `none of the ${content.forbidden.length} review-only strings found`));
  return { checks, commit: c.sha, art };
}

function recordFor(artifact, repo, id, result) {
  const ok = result.checks.every((ch) => ch.ok);
  return {
    schema: RECORD_SCHEMA,
    result: ok ? 'PASS' : 'FAIL',
    // ISL fix r8 (R7-1): a record is a report, never an authorization. Only `rv eligible`, which recomputes everything
    // from independently supplied inputs, decides eligibility; nothing in this file can grant it.
    eligibleForDistribution: false,
    createdAt: new Date().toISOString(),
    artifact: { path: path.resolve(artifact), kind: result.art.kind, sha256: result.art.sha256, bytes: result.art.bytes, files: result.art.files, inventory: result.art.inventory },
    source: { repo: path.resolve(repo), commit: result.commit },
    verifier: { digest: id.digest, lockSha256: id.lockSha256, approvedAssetsSha256: id.approvedAssetsSha256, node: process.version, nodePath: process.execPath, host: os.hostname() },
    checks: result.checks,
  };
}

function defaultRecordPath(artifact) {
  return `${path.resolve(artifact).replace(/\/+$/, '')}.verification.json`;
}

/** The content digest of the release source tree (the record file itself skipped); null + reason if it cannot be bound. */
function treeDigestOrReason(tree, recordPath) {
  try {
    return { digest: sourceTreeDigest(tree, [recordPath]), reason: null };
  } catch (e) {
    if (e instanceof VerifyError) return { digest: null, reason: e.message };
    throw e;
  }
}

function cmdVerify(o, id) {
  for (const k of ['repo', 'commit', 'source-tree', 'artifact']) if (!o[k]) usage(`verify needs --${k}`);
  const out = path.resolve(o.record || defaultRecordPath(o.artifact));
  const result = runChecks(o.repo, o.commit, o.artifact, id, o['source-tree']);
  const rec = recordFor(o.artifact, o.repo, id, result);
  rec.source.sourceTree = path.resolve(o['source-tree']);
  // ISL fix r8 (R7-1): bind the exact contents of the release source tree, so eligible can refuse another or a changed tree.
  const td = treeDigestOrReason(o['source-tree'], out);
  rec.source.sourceTreeSha256 = td.digest;
  if (td.reason) rec.source.sourceTreeDigestProblem = td.reason;
  fs.writeFileSync(out, `${JSON.stringify(rec, null, 2)}\n`);
  for (const ch of rec.checks) console.log(`${ch.ok ? 'ok  ' : 'FAIL'} ${ch.id}: ${ch.detail}`);
  console.log(`RELEASE_VERIFY_${rec.result} artifact=${rec.artifact.sha256} commit=${rec.source.commit} verifier=${id.digest} lock=${id.lockSha256} record=${out}`);
  return rec.result === 'PASS' ? 0 : 1;
}

/**
 * ISL fix r8 (R7-1): the distribution decision. The verification record is UNTRUSTED input: every field of it can be
 * edited, so nothing in it grants anything. The release operator supplies the expected commit and the release source
 * tree independently; eligible re-derives every check (release-source-provenance included) from those inputs, recomputes
 * the artifact SHA-256 and the tree content digest, and requires the record to equal that recomputation exactly. An
 * external signed build attestation is checked when given, and required only when the trusted verifier says so
 * (trusted-build-authorities.json requireAttestation; owner decision D-ATTEST). OTA exports are never eligible.
 */
function cmdEligible(o, id) {
  for (const k of ['repo', 'artifact']) if (!o[k]) usage(`eligible needs --${k}`);
  const no = (why) => {
    console.log(`NOT_ELIGIBLE: ${why}`);
    return 1;
  };
  if (!o['expect-commit'] || !o['source-tree']) return no('--expect-commit <full sha> and --source-tree <release source tree> are required: the record cannot name its own commit or tree');
  const recPath = path.resolve(o.record || defaultRecordPath(o.artifact));
  try {
    let rec;
    try {
      rec = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    } catch (e) {
      return no(`no readable verification record at ${recPath} (${e.code || e.message})`);
    }
    if (!rec || rec.schema !== RECORD_SCHEMA) return no(`record schema ${JSON.stringify(rec && rec.schema)} is not ${RECORD_SCHEMA}`);
    if (rec.result !== 'PASS') return no(`the record's result is ${JSON.stringify(rec.result)}, not PASS`);
    if (rec.eligibleForDistribution !== false) return no('the record claims eligibility itself; records never grant it (edited record)');
    if (rec.verifier?.digest !== id.digest) return no(`the record was made by verifier ${rec.verifier?.digest}, not this trusted verifier ${id.digest}`);
    if (rec.verifier?.lockSha256 !== id.lockSha256 || rec.verifier?.approvedAssetsSha256 !== id.approvedAssetsSha256) return no('the record was made with a different trusted-config lock or approved-assets list');
    if (rec.source?.commit !== o['expect-commit']) return no(`the record is for commit ${rec.source?.commit}, not the expected ${o['expect-commit']}`);
    if (rec.source?.sourceTree !== path.resolve(o['source-tree'])) return no(`the record was made for release source tree ${rec.source?.sourceTree}, not ${path.resolve(o['source-tree'])}`);
    if (typeof rec.source?.sourceTreeSha256 !== 'string') return no(`the record binds no release source tree digest${rec.source?.sourceTreeDigestProblem ? ` (${rec.source.sourceTreeDigestProblem})` : ''}`);
    const treeDigest = sourceTreeDigest(o['source-tree'], [recPath]);
    if (treeDigest !== rec.source.sourceTreeSha256) return no(`the release source tree now has digest ${treeDigest}; the record was made for ${rec.source.sourceTreeSha256} (another or a changed tree)`);
    if (!Array.isArray(rec.checks)) return no('the record has no checks');

    // Re-derive EVERY check from the independently supplied commit and tree.
    const result = runChecks(o.repo, o['expect-commit'], o.artifact, id, o['source-tree']);
    if (result.commit !== o['expect-commit']) return no(`commit resolves to ${result.commit}, not ${o['expect-commit']}`);
    if (result.art.sha256 !== rec.artifact?.sha256) return no(`artifact SHA-256 is ${result.art.sha256}; the record is for ${rec.artifact?.sha256}`);
    const failed = result.checks.filter((c) => !c.ok);
    if (failed.length) return no(`re-check failed: ${failed.map((c) => `${c.id}: ${c.detail}`).join(' | ').slice(0, 2000)}`);
    const want = canonicalJson(result.checks.map((c) => ({ id: c.id, ok: c.ok, detail: c.detail })));
    const got = canonicalJson(rec.checks.map((c) => ({ id: c && c.id, ok: c && c.ok, detail: c && c.detail })));
    if (want !== got) return no('the record\'s checks differ from the independent re-check (edited record); run rv verify again');
    if (result.art.kind === 'ota-export') return no('OTA is BLOCKED: the app has no reviewed OTA channel (no expo-updates, no update signing); an expo export is never eligible');

    const authorities = readAuthorities(path.join(VERIFIER_DIR, 'trusted-build-authorities.json'));
    let attested = 'none';
    if (o.attestation) {
      const a = verifyAttestation(o.attestation, authorities, {
        artifactSha256: result.art.sha256,
        sourceCommit: result.commit,
        sourceTreeSha256: treeDigest,
        verifierDigest: id.digest,
        lockSha256: id.lockSha256,
        approvedAssetsSha256: id.approvedAssetsSha256,
        artifactKind: result.art.kind,
      });
      attested = `${a.keyId} build=${a.buildId}`;
    } else if (authorities.requireAttestation) {
      return no('an external signed build attestation is required by the trusted verifier (--attestation)');
    }
    console.log(`ELIGIBLE_FOR_DISTRIBUTION artifact=${result.art.sha256} commit=${result.commit} tree=${treeDigest} verifier=${id.digest} attestation=${attested} record=${recPath}`);
    return 0;
  } catch (e) {
    if (e instanceof VerifyError) return no(e.message);
    throw e;
  }
}

function cmdMakeSource(o, id) {
  for (const k of ['repo', 'commit', 'out']) if (!o[k]) usage(`make-source needs --${k}`);
  const m = makeSource(o.repo, o.commit, path.resolve(o.out), id);
  console.log(`RELEASE_SOURCE_OK commit=${m.commit} files=${m.files} excluded=${m.excluded.length} out=${path.resolve(o.out)}`);
  for (const e of m.excluded) console.log(`  excluded ${e.path} (${e.reason})`);
  return 0;
}

/** For reviewers: the lock as the commit's files would make it (prints JSON; never writes the lock). */
function cmdPrintLock(o, id) {
  for (const k of ['repo', 'commit']) if (!o[k]) usage(`print-lock needs --${k}`);
  const c = loadCommit(o.repo, o.commit);
  const files = {};
  const paths = c.entries.map((e) => e.path).filter((p) => !p.startsWith(`${VERIFIER_REL}/`) && matchesAny(p, id.lock.configPatterns)).sort();
  const bufs = c.read(paths);
  paths.forEach((p, i) => {
    files[p] = sha256(bufs[i]);
  });
  for (const [p, v] of Object.entries(id.lock.files)) if (v === null && !(p in files)) files[p] = null;
  console.log(JSON.stringify({ ...id.lock, files }, null, 2));
  return 0;
}

function usage(msg) {
  const e = new VerifyError(`${msg}\nusage: rv make-source|verify|eligible|print-lock --repo <dir> [--commit <sha>] [--source-tree <dir>] [--artifact <path>] [--record <file>] [--out <dir>] [--expect-commit <sha>] [--attestation <file>]`);
  e.usage = true;
  throw e;
}

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) o[a.slice(2, eq)] = a.slice(eq + 1);
      else o[a.slice(2)] = argv[++i];
    } else o._.push(a);
  }
  return o;
}

function main(argv) {
  assertFreshProcess();
  const o = parseArgs(argv);
  const id = verifierIdentity();
  switch (o._[0]) {
    case 'make-source':
      return cmdMakeSource(o, id);
    case 'verify':
      return cmdVerify(o, id);
    case 'eligible':
      return cmdEligible(o, id);
    case 'print-lock':
      return cmdPrintLock(o, id);
    default:
      return usage(`unknown command ${JSON.stringify(o._[0] || '')}`);
  }
}

if (require.main === module) {
  let code = 2;
  try {
    code = main(process.argv.slice(2));
  } catch (e) {
    if (e instanceof VerifyError) {
      console.error(`RELEASE_VERIFY_ERROR: ${e.message}`);
      code = e.usage ? 2 : 1;
    } else {
      console.error(`RELEASE_VERIFY_ERROR: unexpected error (fail closed): ${e && e.stack ? e.stack : e}`);
      code = 1;
    }
  }
  process.exitCode = code;
}
