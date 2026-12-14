/** QA-only cleartext (plugins/withQaBridgeCleartext.js): inert Gradle block unless EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa. */
import * as fs from 'fs';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../plugins/withQaBridgeCleartext') as { applyQaBridgeCleartext: (s: string) => string; QA_BRIDGE_CLEARTEXT_MARKER: string };
const root = path.join(__dirname, '..');

describe('QA bridge cleartext Gradle block', () => {
  const base = 'android {\n}\n\ndependencies {\n}\n';
  const out = plugin.applyQaBridgeCleartext(base);

  it('is appended once (idempotent) and gated on the exact env value AND an origin-only URL', () => {
    expect(out.startsWith(base.trimEnd())).toBe(true);
    expect(plugin.applyQaBridgeCleartext(out)).toBe(out);
    expect(out.split(`${plugin.QA_BRIDGE_CLEARTEXT_MARKER} (`)).toHaveLength(2);
    expect(out).toContain("def smartpathQaBridgeMode = System.getenv('EXPO_PUBLIC_SMARTPATH_BRIDGE') == 'device-qa'");
    expect(out).toContain("def smartpathQaBridgeUrl = (System.getenv('EXPO_PUBLIC_SMARTPATH_BRIDGE_URL') ?: '').trim()");
    // Stage 1 review: the URL is required too, origin only (the same rule as src/config/bridge.ts).
    expect(out).toContain('def smartpathQaBridgeOn = smartpathQaBridgeMode && (smartpathQaBridgeUrl ==~ /(?i)https?:\\/\\/[^\\s\\/?#@]+\\/?/)');
    expect(out).toContain('if (smartpathQaBridgeOn) {');
    expect(out).not.toContain("if (System.getenv('EXPO_PUBLIC_SMARTPATH_BRIDGE') == 'device-qa') {");
  });

  it('fails the build for device-qa without an origin-only URL, or together with the upload key', () => {
    expect(out).toMatch(/if \(smartpathQaBridgeMode && !smartpathQaBridgeOn\) \{\n\s+throw new GradleException/);
    expect(out).toMatch(/if \(smartpathQaBridgeOn && project\.hasProperty\('UMRAH_UPLOAD_STORE_FILE'\)\) \{\n\s+throw new GradleException/);
  });

  it('the Groovy URL rule accepts and refuses exactly what the JS gate does', () => {
    const groovy = /==~ \/\(\?i\)(.*)\/\)$/m.exec(out)![1]!.replace(/\\\//g, '/');
    const re = new RegExp(`^${groovy}$`, 'i');
    for (const ok of ['http://10.0.2.2:8787', 'http://10.0.2.2:8787/', 'https://staging.bridge.test', 'HTTP://localhost:8787']) expect(re.test(ok)).toBe(true);
    for (const bad of ['http://10.0.2.2:8787/bridge', 'https://staging.example/bridge/', 'http://h?x=1', 'http://h#f', 'http://user@h', 'ftp://h', 'http://', '']) expect(re.test(bad)).toBe(false);
  });

  it('an android/ written by the older plugin gets the current block (prebuild keeps the file)', () => {
    const older = `${base}\n${plugin.QA_BRIDGE_CLEARTEXT_MARKER} (plugins/withQaBridgeCleartext.js). Inert unless EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa.\ndef smartpathQaBridgeDir = layout.buildDirectory.dir('generated/smartpath-qa-bridge').get().asFile\nif (System.getenv('EXPO_PUBLIC_SMARTPATH_BRIDGE') == 'device-qa') {\n    println 'old'\n} else if (smartpathQaBridgeDir.exists()) {\n    smartpathQaBridgeDir.deleteDir()\n}\n`;
    expect(plugin.applyQaBridgeCleartext(older)).toBe(out);
  });

  it('permits cleartext only to 10.0.2.2, localhost and 127.0.0.1, release source set only', () => {
    expect(out).toContain('<base-config cleartextTrafficPermitted="false" />');
    const domains = [...out.matchAll(/<domain includeSubdomains="false">([^<]+)<\/domain>/g)].map((m) => m[1]);
    expect(domains).toEqual(['10.0.2.2', 'localhost', '127.0.0.1']);
    expect(out).not.toMatch(/usesCleartextTraffic/);
    expect(out).toContain('android.sourceSets.release.manifest.srcFile overlay');
    expect(out).not.toMatch(/sourceSets\.(main|debug)/);
  });

  it('is registered in app.config.ts', () => {
    expect(fs.readFileSync(path.join(root, 'app.config.ts'), 'utf8')).toContain("'./plugins/withQaBridgeCleartext'");
  });

  it('the release checks look for the bridge mark and the cleartext permission', () => {
    const off = fs.readFileSync(path.join(root, 'scripts/check-smartpath-off.sh'), 'utf8');
    expect(off).toContain("smartpath-bridge:(off|device-qa)");
    expect(off).toContain("expected only smartpath-bridge:off");
    expect(off).toContain('dump xmltree --file AndroidManifest.xml');
    expect(off).toContain('networkSecurityConfig');
    const qa = fs.readFileSync(path.join(root, 'scripts/build-smartpath-qa.sh'), 'utf8');
    expect(qa).toContain('EXPO_PUBLIC_SMARTPATH_BRIDGE_URL');
    expect(qa).toContain("expected_bridge='smartpath-bridge:device-qa'");
  });
});
