const { withAppBuildGradle } = require('@expo/config-plugins');

/**
 * 16 KB page-size support (Play requirement for targetSdk 35+ updates).
 * v9: native libs stay uncompressed + page-aligned in the APK/AAB (useLegacyPackaging = false).
 * The umrah-p2p-bridge module links its JNI lib with -z max-page-size=16384 (see its build.gradle).
 * v8 also forced org.gradle.jvmargs=-Xmx4096m here; removed so the shared build box's 1536 MB cap wins.
 * Verify with `npm run verify:16kb` after every release build.
 */
function withAndroid16KbAlignment(config) {
  return withAppBuildGradle(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes('useLegacyPackaging = false')) {
      contents = contents.replace(
        /android\s*\{/,
        `android {
    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
    }`
      );
    }
    cfg.modResults.contents = contents;
    return cfg;
  });
}

module.exports = withAndroid16KbAlignment;
