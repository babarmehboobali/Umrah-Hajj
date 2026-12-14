/**
 * Release signing from Gradle properties (never committed):
 *   UMRAH_UPLOAD_STORE_FILE, UMRAH_UPLOAD_STORE_PASSWORD, UMRAH_UPLOAD_KEY_ALIAS, UMRAH_UPLOAD_KEY_PASSWORD
 *   passed as ORG_GRADLE_PROJECT_<name> environment variables by scripts/build-release.sh (never on the command line).
 * Without them the release build falls back to the debug key (local testing only).
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// [umrah-release-signing]';

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let s = cfg.modResults.contents;
    if (s.includes(MARK)) return cfg;
    s = s.replace(
      /signingConfigs\s*\{\s*debug\s*\{/,
      `signingConfigs {
        ${MARK}
        release {
            if (project.hasProperty('UMRAH_UPLOAD_STORE_FILE')) {
                storeFile file(UMRAH_UPLOAD_STORE_FILE)
                storePassword UMRAH_UPLOAD_STORE_PASSWORD
                keyAlias UMRAH_UPLOAD_KEY_ALIAS
                keyPassword UMRAH_UPLOAD_KEY_PASSWORD
            }
        }
        debug {`,
    );
    s = s.replace(
      /(release\s*\{[^{}]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig project.hasProperty('UMRAH_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug`,
    );
    cfg.modResults.contents = s;
    return cfg;
  });
};
