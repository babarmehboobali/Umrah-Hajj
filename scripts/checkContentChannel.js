#!/usr/bin/env node
/**
 * ISL fix r1, owner policy (b): build check. Fails (exit 1) when a distributable build could be made with the
 * internal review content channel, which carries the unlicensed Husary recordings and the unreviewed rulings:
 *
 * - an EAS build profile named release, production or preview (or starting with one of them), or any profile with
 *   `distribution: "store"`, sets HAJJ_CONTENT_CHANNEL=internal-review, directly or through `extends`;
 * - app.config.ts / app.config.js / app.json mentions the variable anywhere but the guarded read, writes process.env in
 *   any syntax, or gives `contentChannel` any form but the exact guarded expression (ISL fix r2);
 * - a `.env*` file in the project root sets the variable to anything but `release` (Expo CLI loads these into both
 *   app.config and Metro; ISL fix r2).
 *
 * Only a profile named `development` or starting with `internal-review`, with `distribution: "internal"`, may set it; a
 * missing `distribution` is EAS's default, "store" (ISL fix r2). metro.config.js also refuses the channel at bundle
 * time for a distributable or unknown EAS profile (assertInternalReviewBuildAllowed), which covers EAS-hosted
 * environment variables that this file check cannot see. Reads files only; changes nothing
 * (no signing, no credentials).
 *
 * ISL fix r4 (B-R4-1): this file is the authoritative decision and is always run as a FRESH process:
 * `--bundle-decision` (spawned by metro.config.js with an empty environment; checks the parent's launch environment),
 * `--pre-bundle` (EAS pre-install hook, scripts/build-release.sh; checks its own). The app config and every local
 * plugin are scanned with the TypeScript parser and allowlists (scripts/contentChannelStaticScan.js). Usage:
 * node scripts/checkContentChannel.js [--pre-bundle | --bundle-decision --intended=<channel> --reported=<json>] [root]
 * What is and is not guaranteed is listed in docs/RELEASE_CONTENT_GATE_IMPACT.md (ISL fix r4).
 * Documented in docs/RELEASE_CONTENT_GATE_IMPACT.md; run in CI by __tests__/islFixR1ChannelGuard.test.ts.
 */
const fs = require('fs');
const path = require('path');

const VAR = 'HAJJ_CONTENT_CHANNEL';
const INTERNAL = 'internal-review';
const DISTRIBUTABLE_NAME = /^(release|production|preview|prod|store)([-_.].*)?$/i;
const ALLOWED_NAME = /^(development|internal-review)([-_.].*)?$/i;
/** The only form app.config may give `extra.contentChannel` (ISL fix r2, R2-5). */
const GUARDED_EXPRESSION = `process.env.${VAR} === '${INTERNAL}' ? '${INTERNAL}' : 'release'`;

/** The effective env and distribution of a profile, following `extends`. */
function effectiveProfile(build, name, seen = new Set()) {
  const p = build && build[name];
  if (!p || typeof p !== 'object' || seen.has(name)) return { env: {}, distribution: undefined, chain: [name], known: false };
  seen.add(name);
  const parent = typeof p.extends === 'string' ? effectiveProfile(build, p.extends, seen) : { env: {}, distribution: undefined, chain: [] };
  return {
    env: { ...parent.env, ...(p.env || {}) },
    distribution: p.distribution !== undefined ? p.distribution : parent.distribution,
    chain: [name, ...parent.chain],
    known: true,
  };
}

/**
 * ISL fix r2 (R2-5): may a build made with this EAS profile use the internal review channel? Only a profile named
 * `development` or `internal-review…` whose effective `distribution` is exactly "internal". A missing `distribution`
 * is EAS's default, "store". An unknown profile is refused.
 */
function profileMayUseInternalReview(easJson, name) {
  const build = (easJson && easJson.build) || {};
  if (!name) return false;
  const eff = effectiveProfile(build, name);
  if (!eff.known) return false;
  if (DISTRIBUTABLE_NAME.test(name) || !ALLOWED_NAME.test(name)) return false;
  return eff.distribution === 'internal';
}

/** Where a source line is a comment (a mention of the variable there is documentation). */
function isCommentLine(src, index) {
  const lineStart = src.lastIndexOf('\n', index - 1) + 1;
  const before = src.slice(lineStart, index).trim();
  return before.startsWith('//') || before.startsWith('*') || before.startsWith('/*');
}

/** The repository root (the default for resolving app config imports and plugins given as source). */
const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * ISL fix r4 (B-R4-1): the app config is parsed with the TypeScript compiler API and checked against identifier,
 * property and form ALLOWLISTS (scripts/contentChannelStaticScan.js); every local plugin it names is resolved like
 * Node and scanned recursively. This replaces the hand-written lexer and deny-list of fix r3.
 */
function appConfigViolations(src, root = REPO_ROOT, fileName) {
  const out = [];
  out.push(...require('./contentChannelStaticScan').scanAppConfig(src, { root, fileName: fileName || path.join(root, 'app.config.ts') }));
  // Every mention of the variable outside a comment must be the read inside the guarded expression.
  for (const m of src.matchAll(new RegExp(VAR, 'g'))) {
    if (isCommentLine(src, m.index)) continue;
    const exprStart = m.index - 'process.env.'.length;
    if (exprStart >= 0 && src.startsWith(GUARDED_EXPRESSION, exprStart)) continue;
    out.push(`app config mentions ${VAR} outside the guarded expression (any assignment or other use is refused)`);
    break;
  }
  // Writes to process.env in any syntax: bracket or computed keys, Object.assign / defineProperty / Reflect.set.
  if (/process\.env\s*\[[^\]]*\]\s*=(?!=)/.test(src)) out.push('app config writes process.env[...]');
  if (/process\.env\s*=(?!=)/.test(src)) out.push('app config replaces process.env');
  if (/(Object\.assign|Object\.defineProperty|Object\.defineProperties|Reflect\.set)\s*\(\s*process\.env\b/.test(src)) {
    out.push('app config writes process.env through Object.assign / defineProperty / Reflect.set');
  }
  // contentChannel must be exactly the guarded expression, every time it appears outside a comment.
  for (const m of src.matchAll(/contentChannel/g)) {
    if (isCommentLine(src, m.index)) continue;
    const rest = src.slice(m.index);
    const exact = new RegExp(`^contentChannel\\s*:\\s*${GUARDED_EXPRESSION.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[,}\\n]`);
    if (!exact.test(rest)) {
      out.push(`app config contentChannel is not exactly: ${GUARDED_EXPRESSION}`);
      break;
    }
  }
  return out;
}

/**
 * ISL fix r5 (B-R5-D3): true when a NODE_OPTIONS value loads code before the program: -r / --require, --import,
 * --loader, --experimental-loader (with a space or '=' before the value, or -r joined to it).
 */
function preloadIn(nodeOptions) {
  if (nodeOptions === undefined || nodeOptions === null) return false;
  return /(^|\s)(-r\S*|--require|--import|--loader|--experimental-loader)(?=[\s=]|$)/.test(String(nodeOptions));
}

/** `.env*` files (Expo CLI loads them into app.config and Metro): no file may set the variable to anything but release. */
function envFileViolations(envFiles) {
  const out = [];
  for (const { name, content } of envFiles || []) {
    for (const line of String(content).split(/\r?\n/)) {
      const no = /^\s*(?:export\s+)?NODE_OPTIONS\s*[=:]\s*(.*)$/.exec(line);
      if (no && preloadIn(no[1].replace(/^(['"`])(.*)\1$/, '$2'))) out.push(`${name} sets NODE_OPTIONS with a preload (refused)`);
      const m = new RegExp(`^\\s*(?:export\\s+)?${VAR}\\s*[=:]\\s*(.*)$`).exec(line);
      if (!m) continue;
      const value = m[1].replace(/\s+#.*$/, '').trim().replace(/^(['"`])(.*)\1$/, '$2').trim();
      if (value.toLowerCase() !== 'release' && value !== '') out.push(`${name} sets ${VAR}=${value} (set it only in an internal EAS profile)`);
    }
  }
  return out;
}

/**
 * Local config plugins given as source (`./plugins/...`): ISL fix r4 scans them with the full module rules of
 * scripts/contentChannelStaticScan.js (identifier and property allowlists, CommonJS only in the accepted forms, local
 * requires resolved and scanned recursively).
 */
function pluginViolations(pluginSources, root = REPO_ROOT) {
  const scan = require('./contentChannelStaticScan');
  const out = [];
  for (const { name, content } of pluginSources || []) out.push(...scan.scanPluginSource(String(content), { root, name }));
  return out;
}

function findChannelViolations({ easJson, appConfigSource, envFiles, pluginSources, root = REPO_ROOT, appConfigFile }) {
  const out = [];
  const build = (easJson && easJson.build) || {};
  for (const name of Object.keys(build)) {
    const eff = effectiveProfile(build, name);
    // ISL fix r5 (B-R5-D3): a preload in NODE_OPTIONS runs in every node process of the EAS build (Metro, the hooks).
    if (preloadIn(eff.env.NODE_OPTIONS)) {
      out.push(`eas.json build profile "${name}" sets NODE_OPTIONS with a preload (${String(eff.env.NODE_OPTIONS).slice(0, 120)}; via ${eff.chain.join(' -> ')}) (refused)`);
    }
    if (String(eff.env[VAR] || '').trim().toLowerCase() !== INTERNAL) continue;
    if (!profileMayUseInternalReview(easJson, name)) {
      out.push(
        `eas.json build profile "${name}" sets ${VAR}=${INTERNAL} (via ${eff.chain.join(' -> ')}; distribution ${
          eff.distribution === undefined ? 'missing = store' : eff.distribution
        })`,
      );
    }
  }
  out.push(...appConfigViolations(String(appConfigSource || ''), root, appConfigFile));
  out.push(...envFileViolations(envFiles));
  out.push(...pluginViolations(pluginSources, root));
  return out;
}

/** The keys whose values decide whether a bundle may use the internal review channel (plus every EAS_BUILD* key). */
const DECIDING_KEYS = [VAR, 'EAS_BUILD', 'EAS_BUILD_PROFILE', 'UMRAH_ADS'];
/** Variables EAS sets on its build workers: any key starting with EAS_BUILD marks an EAS build (ISL fix r4: prefix). */
const EAS_MARKERS = ['EAS_BUILD', 'EAS_BUILD_ID', 'EAS_BUILD_RUNNER', 'EAS_BUILD_PLATFORM', 'EAS_BUILD_WORKINGDIR', 'EAS_BUILD_PROFILE'];
const isWantedKey = (k) => DECIDING_KEYS.includes(k) || /^EAS_BUILD/.test(k) || k === 'NODE_OPTIONS';
const isMarkerKey = (k) => /^EAS_BUILD/.test(k);

function hasEasMarker(env) {
  return Object.keys(env || {}).some((k) => isMarkerKey(k) && env[k] !== undefined && env[k] !== '' && !(k === 'EAS_BUILD' && env[k] === 'false'));
}

/**
 * The environment process `pid` was STARTED with, read from outside that process's JavaScript: /proc/<pid>/environ on
 * Linux (EAS Android workers, the build box), `ps -E` on macOS (EAS iOS workers, a Mac). Only the deciding keys and the
 * EAS_BUILD* keys are kept. ISL fix r4: returns null (unknown) when the platform offers neither, when the read fails or
 * is empty, and on macOS when a wanted key appears more than once (a value with spaces could forge one).
 */
function launchEnv(pid = process.pid) {
  const pick = (pairs) => {
    const out = {};
    for (const [k, v] of pairs) if (isWantedKey(k)) out[k] = v;
    return out;
  };
  try {
    if (process.platform === 'linux') {
      const raw = fs.readFileSync(`/proc/${pid}/environ`, 'utf8');
      if (!raw) return null;
      return pick(
        raw
          .split('\0')
          .filter(Boolean)
          .map((e) => [e.slice(0, e.indexOf('=')), e.slice(e.indexOf('=') + 1)]),
      );
    }
    if (process.platform === 'darwin') {
      const { execFileSync } = require('child_process');
      const opts = { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] };
      const args = execFileSync('/bin/ps', ['-ww', '-o', 'command=', '-p', String(pid)], opts).replace(/\n+$/, '');
      const all = execFileSync('/bin/ps', ['-E', '-ww', '-o', 'command=', '-p', String(pid)], opts).replace(/\n+$/, '');
      if (!args || !all.startsWith(args)) return null;
      const envPart = all.slice(args.length);
      if (!envPart.trim()) return null;
      const pairs = [...envPart.matchAll(/(?:^|\s)([A-Za-z_][A-Za-z0-9_]*)=(\S*)/g)].map((m) => [m[1], m[2]]);
      const seen = new Set();
      for (const [k] of pairs) {
        if (!isWantedKey(k)) continue;
        if (seen.has(k)) return null;
        seen.add(k);
      }
      return pick(pairs);
    }
  } catch {
    return null;
  }
  return null;
}

/** The parent process id of `pid` (Linux /proc, macOS ps), or null. */
function parentPid(pid) {
  try {
    if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      return Number.isInteger(ppid) && ppid > 0 ? ppid : null;
    }
    if (process.platform === 'darwin') {
      const { execFileSync } = require('child_process');
      const out = execFileSync('/bin/ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] });
      const ppid = Number(out.trim());
      return Number.isInteger(ppid) && ppid > 0 ? ppid : null;
    }
  } catch {
    return null;
  }
  return null;
}

function refusalReason(env, root) {
  const profile = env.EAS_BUILD_PROFILE;
  if (env.UMRAH_ADS === 'production') return 'this is a store build (UMRAH_ADS=production)';
  if (hasEasMarker(env)) {
    let easJson = {};
    try {
      easJson = JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8'));
    } catch {
      easJson = {};
    }
    if (!profileMayUseInternalReview(easJson, profile)) {
      return `EAS build profile "${profile === undefined ? '(unknown)' : profile}" is distributable or unknown`;
    }
  }
  return null;
}

/**
 * ISL fix r2 (R2-5), r3 (B-R2-5) and r4 (B-R4-1): may a bundle use the internal review channel? Throws when:
 * - `env` (what the bundling process reports) or `launch` (the environment it was started with) is the store build
 *   (UMRAH_ADS=production) or an EAS build (any EAS_BUILD* key) without an internal-distribution development or
 *   internal-review profile;
 * - ISL fix r4: `launch` is null, i.e. the launch environment cannot be determined (fail closed: no internal review
 *   bundle on a platform where it cannot be read);
 * - the launch environment does not itself set the channel, or any deciding variable (the channel, UMRAH_ADS, every
 *   EAS_BUILD* key) differs between `env` and `launch`, i.e. was changed inside the bundling process.
 */
function assertInternalReviewBuildAllowed(env, root, launch = launchEnv()) {
  let reason = refusalReason(env, root);
  if (!reason && !launch) reason = 'the environment the build was started with cannot be determined (fail closed)';
  if (!reason) {
    const r = refusalReason(launch, root);
    if (r) reason = `${r} (in the environment the build was started with)`;
  }
  if (!reason) {
    const keys = new Set([...DECIDING_KEYS, ...Object.keys(env).filter(isMarkerKey), ...Object.keys(launch).filter(isMarkerKey)]);
    const changed = [...keys].filter((k) => (env[k] ?? '') !== (launch[k] ?? ''));
    if (changed.length) reason = `${changed.join(', ')} changed inside the build process (not set by the build environment)`;
  }
  if (!reason && String(launch[VAR] || '').trim().toLowerCase() !== INTERNAL) {
    reason = 'the build environment did not set the channel';
  }
  if (reason) {
    throw new Error(
      `${VAR}=${INTERNAL} refused: ${reason}. The internal review channel carries unreviewed religious text and ` +
        'unlicensed recordings; only an internal-distribution development or internal-review profile may use it.',
    );
  }
}

function readIf(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return '';
  }
}

/** Every guard violation of the project at `root` (eas.json, app config and its plugins, app.json, .env files). */
function projectViolations(root) {
  const easRaw = readIf(path.join(root, 'eas.json'));
  let easJson = {};
  if (easRaw) {
    try {
      easJson = JSON.parse(easRaw);
    } catch (e) {
      return [`eas.json is not valid JSON: ${e.message}`];
    }
  }
  const out = [];
  let names = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    names = [];
  }
  // ISL fix r4: only app.config.ts is understood; any other dynamic app config file is refused (fail closed).
  for (const f of names) {
    if (/^app\.config\./i.test(f) && f !== 'app.config.ts') out.push(`${f} is not understood by the content-channel scan (only app.config.ts; refused)`);
  }
  const appConfigSource = readIf(path.join(root, 'app.config.ts'));
  const envFiles = names.filter((f) => /^\.env(\..*)?$/i.test(f)).map((name) => ({ name, content: readIf(path.join(root, name)) }));
  out.push(...findChannelViolations({ easJson, appConfigSource, envFiles, root, appConfigFile: path.join(root, 'app.config.ts') }));
  const appJson = readIf(path.join(root, 'app.json'));
  if (appJson) out.push(...require('./contentChannelStaticScan').scanAppJson(appJson, root, new Set()));
  out.push(...babelViolations(root, names));
  // ISL fix r5 (B-R5-D3): npm passes .npmrc node-options to the scripts it runs (the EAS hooks) as NODE_OPTIONS.
  const npmrc = readIf(path.join(root, '.npmrc'));
  for (const line of npmrc.split(/\r?\n/)) {
    const m = /^\s*node[-_]options\s*=\s*(.*)$/i.exec(line);
    if (m && preloadIn(m[1].replace(/^(['"])(.*)\1$/, '$2'))) out.push('.npmrc sets node-options with a preload (refused)');
  }
  return out;
}

/**
 * ISL fix r5 (B-R5-D4): Babel config runs inside the Metro process. Only babel.config.js in the project root is
 * understood, and it must have the literal form accepted by scanBabelConfig; any other Babel config file (.babelrc*,
 * babel.config.{cjs,mjs,json,ts,...}, in the root or under app/, src/, modules/) or a "babel" key in package.json is
 * refused.
 */
function babelViolations(root, names) {
  const out = [];
  for (const f of names) {
    if (/^(\.babelrc(\..*)?|babel\.config\..*)$/i.test(f) && f !== 'babel.config.js') out.push(`${f} is a Babel config the content-channel scan does not accept (only babel.config.js; refused)`);
  }
  if (names.includes('babel.config.js')) {
    out.push(...require('./contentChannelStaticScan').scanBabelConfig(readIf(path.join(root, 'babel.config.js'))));
  }
  try {
    const pkg = JSON.parse(readIf(path.join(root, 'package.json')) || '{}');
    if (pkg && Object.prototype.hasOwnProperty.call(pkg, 'babel')) out.push('package.json has a "babel" key (Babel config outside babel.config.js; refused)');
  } catch {
    out.push('package.json is not valid JSON (refused)');
  }
  const walk = (dir, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === 'node_modules' || depth > 12) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/^(\.babelrc(\..*)?|babel\.config\..*)$/i.test(e.name)) out.push(`${path.relative(root, p)} is a nested Babel config (refused)`);
    }
  };
  for (const d of ['app', 'src', 'modules']) walk(path.join(root, d), 0);
  return out;
}

/**
 * ISL fix r4 (B-R4-1): the authoritative decision. Run it in a FRESH process (metro.config.js spawns this file with an
 * empty environment and trusts only the exit code; the EAS pre-install hook and scripts/build-release.sh run it as
 * their own process). `pid` is the bundling process whose launch environment is checked (the parent for metro, this
 * process for the hook). The launch-environment decision is made first, before the static scan loads TypeScript.
 * Returns the list of reasons to refuse (empty = allowed).
 */
function decide({ root, intended, reported, pid }) {
  const reasons = [];
  // ISL fix r5 (B-R5-D3): a NODE_OPTIONS preload in the bundling process's launch environment (or in the reported one)
  // is refused for every build this check sees. An unreadable launch environment is refused only for internal review.
  const own = launchEnv(pid);
  if (preloadIn(own && own.NODE_OPTIONS) || preloadIn(reported && reported.NODE_OPTIONS)) {
    reasons.push(`NODE_OPTIONS with a preload (-r, --require, --import, --loader) is set for the build process (refused: it runs code inside the bundler)`);
  }
  if (intended === INTERNAL) {
    const launch = launchEnv(pid);
    try {
      assertInternalReviewBuildAllowed(reported || {}, root, launch);
    } catch (e) {
      reasons.push(String(e.message || e));
    }
    // Every readable ancestor: none may be a store build or a distributable EAS build.
    if (!reasons.length) {
      let p = parentPid(pid);
      for (let depth = 0; p && p > 1 && depth < 32; depth++) {
        const l = launchEnv(p);
        const r = l && refusalReason(l, root);
        if (r) {
          reasons.push(`${VAR}=${INTERNAL} refused: ${r} (in the environment of an ancestor process, pid ${p}).`);
          break;
        }
        p = parentPid(p);
      }
    }
  }
  const v = projectViolations(root);
  if (v.length) reasons.push(`CONTENT_CHANNEL_GUARD_FAIL: ${v.join(' | ')}`);
  return reasons;
}

/**
 * The blocking pre-bundle check of this process (EAS pre-install hook `eas-build-pre-install`, scripts/build-release.sh
 * before prebuild): throws on any project violation and, when the channel is internal review in this process's or its
 * launch environment, on a build that may not use it.
 */
function assertPreBundle(root, env = process.env, launch = launchEnv()) {
  const v = projectViolations(root);
  if (v.length) throw new Error(`CONTENT_CHANNEL_GUARD_FAIL: ${v.join(' | ')}`);
  const internal = (e) => String((e && e[VAR]) || '').trim().toLowerCase() === INTERNAL;
  if (internal(env) || internal(launch)) assertInternalReviewBuildAllowed(env, root, launch);
}

/** Whether this environment is an EAS build or the store build (then metro.config.js runs the decision). */
function isBuildEnvironment(env) {
  return env.UMRAH_ADS === 'production' || hasEasMarker(env);
}

function main(root, flags = []) {
  if (flags.includes('--bundle-decision')) {
    // Spawned by metro.config.js with an empty environment: the parent is the bundling process.
    const intended = (flags.find((f) => f.startsWith('--intended=')) || '').slice('--intended='.length);
    let reported = {};
    try {
      reported = JSON.parse((flags.find((f) => f.startsWith('--reported=')) || '--reported={}').slice('--reported='.length));
    } catch {
      console.error('CONTENT_CHANNEL_DECISION_FAIL: unreadable --reported');
      return 1;
    }
    const reasons = decide({ root, intended: intended === INTERNAL ? INTERNAL : 'release', reported, pid: process.ppid });
    if (reasons.length) {
      console.error(reasons.join('\n'));
      return 1;
    }
    console.log('CONTENT_CHANNEL_DECISION_OK');
    return 0;
  }
  if (flags.includes('--pre-bundle')) {
    try {
      const launch = launchEnv();
      const internal = (e) => String((e && e[VAR]) || '').trim().toLowerCase() === INTERNAL;
      const reasons = decide({ root, intended: internal(process.env) || internal(launch) ? INTERNAL : 'release', reported: process.env, pid: process.pid });
      // ISL fix r5 (B-R5-D3): every readable ancestor too (an npm or EAS process started with a preload).
      for (let p = parentPid(process.pid), depth = 0; p && p > 1 && depth < 32; depth++, p = parentPid(p)) {
        const l = launchEnv(p);
        if (l && preloadIn(l.NODE_OPTIONS)) {
          reasons.push(`NODE_OPTIONS with a preload is set in the environment of an ancestor process (pid ${p}) (refused)`);
          break;
        }
      }
      if (reasons.length) throw new Error(reasons.join('\n'));
    } catch (e) {
      console.error(String(e && e.message ? e.message : e));
      return 1;
    }
    console.log('CONTENT_CHANNEL_PRE_BUNDLE_OK');
    return 0;
  }
  const v = projectViolations(root);
  if (v.length) {
    for (const line of v) console.error(`CONTENT_CHANNEL_GUARD_FAIL: ${line}`);
    return 1;
  }
  console.log('CONTENT_CHANNEL_GUARD_OK');
  return 0;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const flags = args.filter((a) => a.startsWith('--'));
  const rootArg = args.find((a) => !a.startsWith('--'));
  process.exitCode = main(path.resolve(rootArg || path.join(__dirname, '..')), flags);
}

module.exports = {
  findChannelViolations,
  projectViolations,
  effectiveProfile,
  profileMayUseInternalReview,
  assertInternalReviewBuildAllowed,
  assertPreBundle,
  isBuildEnvironment,
  launchEnv,
  parentPid,
  decide,
  GUARDED_EXPRESSION,
  EAS_MARKERS,
  preloadIn,
  babelViolations,
  main,
};
