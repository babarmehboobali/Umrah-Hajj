// Learn more https://docs.expo.dev/guides/customizing-metro
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Bundled offline assets: Makkah/Madinah .pmtiles maps and Quran recitation mp3 (mp3 is default).
config.resolver.assetExts.push('pmtiles');

// Store builds: swap the ads library's TestIds module for an empty stub so Google's sample
// ad-unit IDs are not in the production bundle (QA/test builds keep the real TestIds).
if (process.env.UMRAH_ADS === 'production') {
  const stub = path.resolve(__dirname, 'src/ads/stubs/TestIds.production.js');
  const upstream = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (
      /[\\/]TestIds(\.(ts|js))?$/.test(moduleName) &&
      context.originModulePath.includes(`${path.sep}react-native-google-mobile-ads${path.sep}`)
    ) {
      return { type: 'sourceFile', filePath: stub };
    }
    return (upstream ?? context.resolveRequest)(context, moduleName, platform);
  };
}

// ISL-OD-1 (owner decision 2026-12-08): public/distributable builds never bundle the three Husary recitation MP3s
// (no verified redistribution licence). Only HAJJ_CONTENT_CHANNEL=internal-review keeps them, for the labelled
// internal review build. The files stay in assets/audio/ in the repository.
// ISL fix r1 (D3): the same release build also replaces the internal review fixtures (src/content/internalReview:
// unreviewed fiqh rulings and their translations) with an empty stub.
{
  // ISL fix r4 (B-R4-1): the decision is made in a FRESH child process. app.config.ts and config plugins run in this
  // process before this file, so nothing here that they could reach is trusted: no guard module is required (only
  // Node's child_process and path), the child gets an empty environment (no NODE_OPTIONS, no preloads), reads the
  // environment THIS process was started with from outside it (/proc/<ppid>/environ on Linux, ps -E on macOS) and
  // runs the TypeScript-parser allowlist scan of the app config and every local plugin. Only its exit code is used.
  const { spawnSync } = require('child_process');
  const KEYS = ['HAJJ_CONTENT_CHANNEL', 'UMRAH_ADS', 'NODE_OPTIONS'];
  const env = process.env;
  const channel = env.HAJJ_CONTENT_CHANNEL === 'internal-review' ? 'internal-review' : 'release';
  const easKeys = Object.keys(env).filter((k) => /^EAS_BUILD/.test(k));
  const buildEnvironment = env.UMRAH_ADS === 'production' || easKeys.some((k) => env[k] !== '' && !(k === 'EAS_BUILD' && env[k] === 'false'));
  if (channel === 'internal-review' || buildEnvironment) {
    const reported = Object.create(null);
    for (const k of [...KEYS, ...easKeys]) if (env[k] !== undefined) reported[k] = String(env[k]);
    const r = spawnSync(
      process.execPath,
      [path.join(__dirname, 'scripts', 'checkContentChannel.js'), '--bundle-decision', `--intended=${channel}`, `--reported=${JSON.stringify(reported)}`, __dirname],
      { __proto__: null, env: Object.create(null), cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000, windowsHide: true },
    );
    if (r.status !== 0) {
      throw new Error(`CONTENT_CHANNEL_GUARD: bundle refused (decision process exit ${r.status}${r.signal ? `, ${r.signal}` : ''}).\n${r.stderr || ''}`);
    }
  }
  // The release-content resolver is loaded fresh (not from the require cache) for the stubbing below. ISL fix r5
  // (B-R5-D4): its functions are captured here in a frozen copy and the module is taken out of the require cache again,
  // so code that runs later in this process (babel.config.js, a plugin) cannot reach and replace them through
  // require.cache. This is an early, best-effort layer: the authoritative check is scripts/postBundleContentGate.js on
  // the bundle output, in a fresh process.
  const releaseContent = (() => {
    const resolverPath = require.resolve('./scripts/releaseContentResolver');
    delete require.cache[resolverPath];
    const m = require(resolverPath);
    delete require.cache[resolverPath];
    return Object.freeze({
      shouldStubForRelease: m.shouldStubForRelease,
      shouldStubInternalReview: m.shouldStubInternalReview,
      resolvedFilePaths: m.resolvedFilePaths,
      isExcludedRecitationPath: m.isExcludedRecitationPath,
      isInternalReviewPath: m.isInternalReviewPath,
      RECITATION_STUB: m.RECITATION_STUB,
      INTERNAL_REVIEW_STUB: m.INTERNAL_REVIEW_STUB,
    });
  })();
  if (channel === 'release') {
    const upstream = config.resolver.resolveRequest;
    config.resolver.resolveRequest = (context, moduleName, platform) => {
      if (releaseContent.shouldStubForRelease(moduleName, channel, context.originModulePath)) {
        return { type: 'sourceFile', filePath: releaseContent.RECITATION_STUB };
      }
      // ISL fix r1 (D3): unreviewed fiqh rulings (fiqhDatabase's data) and the fiqh_* / mistake_* ruling strings are
      // in src/content/internalReview; a release build gets the empty stub instead, checked before and after
      // resolution so an alias or a re-export cannot route around it.
      if (releaseContent.shouldStubInternalReview(moduleName, context.originModulePath, channel)) {
        return { type: 'sourceFile', filePath: releaseContent.INTERNAL_REVIEW_STUB };
      }
      const resolved = (upstream ?? context.resolveRequest)(context, moduleName, platform);
      // ISL fix r2 (R2-4): check the resolved files too (canonical real path, case-insensitive), for both gates, so
      // './', '//', a different letter case or a symlink cannot route around the request-string checks above.
      const files = releaseContent.resolvedFilePaths(resolved);
      if (files.some((f) => releaseContent.isExcludedRecitationPath(f))) {
        return { type: 'sourceFile', filePath: releaseContent.RECITATION_STUB };
      }
      if (files.some((f) => releaseContent.isInternalReviewPath(f))) {
        return { type: 'sourceFile', filePath: releaseContent.INTERNAL_REVIEW_STUB };
      }
      return resolved;
    };
  }
}

module.exports = config;
