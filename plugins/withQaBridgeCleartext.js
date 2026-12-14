const { withAppBuildGradle } = require('@expo/config-plugins');

/**
 * QA bridge builds only (EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa, see src/config/bridge.ts): lets the release APK reach
 * a LOCAL bridge over cleartext HTTP (an emulator's http://10.0.2.2:8787, or localhost / 127.0.0.1 through adb reverse).
 *
 * The Gradle block below is inert unless BOTH QA variables are set when Gradle runs: EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa
 * and an origin-only http(s) EXPO_PUBLIC_SMARTPATH_BRIDGE_URL (scheme://host[:port], the same rule as
 * src/config/bridge.ts). Then, and only then, it writes a network security config (cleartext to 10.0.2.2, localhost
 * and 127.0.0.1 only; everything else stays HTTPS-only) into a generated res dir and a one-line manifest overlay for the
 * release source set. Without them no file is generated, the release source set is untouched, and the merged manifest
 * and resources are exactly as before (scripts/check-smartpath-off.sh checks this on the APK with aapt2).
 * Stage 1 review: device-qa with a missing or non-origin URL, or together with the upload-key properties, fails the
 * build (a QA bridge build is debug-signed; it is never a store build).
 */
const MARKER = '// @smartpath-qa-bridge-cleartext';
const END_MARKER = '// @smartpath-qa-bridge-cleartext-end';

const GRADLE_BLOCK = `
${MARKER} (plugins/withQaBridgeCleartext.js). Inert unless device-qa AND an origin-only URL.
def smartpathQaBridgeDir = layout.buildDirectory.dir('generated/smartpath-qa-bridge').get().asFile
def smartpathQaBridgeMode = System.getenv('EXPO_PUBLIC_SMARTPATH_BRIDGE') == 'device-qa'
def smartpathQaBridgeUrl = (System.getenv('EXPO_PUBLIC_SMARTPATH_BRIDGE_URL') ?: '').trim()
def smartpathQaBridgeOn = smartpathQaBridgeMode && (smartpathQaBridgeUrl ==~ /(?i)https?:\\/\\/[^\\s\\/?#@]+\\/?/)
if (smartpathQaBridgeMode && !smartpathQaBridgeOn) {
    throw new GradleException('EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa needs an origin-only http(s) EXPO_PUBLIC_SMARTPATH_BRIDGE_URL (scheme://host[:port]).')
}
if (smartpathQaBridgeOn && project.hasProperty('UMRAH_UPLOAD_STORE_FILE')) {
    throw new GradleException('A SmartPath QA bridge build (device-qa) is debug-signed only: remove the UMRAH_UPLOAD_* Gradle properties.')
}
if (smartpathQaBridgeOn) {
    def nsc = new File(smartpathQaBridgeDir, 'res/xml/smartpath_qa_bridge_network_security.xml')
    nsc.parentFile.mkdirs()
    nsc.text = '''<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">10.0.2.2</domain>
        <domain includeSubdomains="false">localhost</domain>
        <domain includeSubdomains="false">127.0.0.1</domain>
    </domain-config>
</network-security-config>
'''
    def overlay = new File(smartpathQaBridgeDir, 'AndroidManifest.xml')
    overlay.text = '''<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:networkSecurityConfig="@xml/smartpath_qa_bridge_network_security" />
</manifest>
'''
    android.sourceSets.release.manifest.srcFile overlay
    android.sourceSets.release.res.srcDirs += new File(smartpathQaBridgeDir, 'res')
    println 'SmartPath QA bridge: release cleartext permitted to 10.0.2.2, localhost, 127.0.0.1 only'
} else if (smartpathQaBridgeDir.exists()) {
    smartpathQaBridgeDir.deleteDir()
}
${END_MARKER}
`;

/** The block as written by this or an older version of the plugin (older blocks had no end marker). */
const END_LINE_RE = new RegExp(`\\n?${END_MARKER}[^\\n]*`, 'g');
const BLOCK_RE = new RegExp(`\\n*${MARKER} [^\\n]*\\n[\\s\\S]*?smartpathQaBridgeDir\\.deleteDir\\(\\)\\n\\}\\n?`);

function applyQaBridgeCleartext(contents) {
  // Idempotent, and an android/ made by an older plugin version gets the current block (prebuild keeps the file).
  const base = contents.includes(MARKER) ? contents.replace(END_LINE_RE, '').replace(BLOCK_RE, '\n') : contents;
  return `${base.replace(/\s*$/, '')}\n${GRADLE_BLOCK}`;
}

function withQaBridgeCleartext(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = applyQaBridgeCleartext(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withQaBridgeCleartext;
module.exports.applyQaBridgeCleartext = applyQaBridgeCleartext;
module.exports.QA_BRIDGE_CLEARTEXT_MARKER = MARKER;
