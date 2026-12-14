/**
 * Stage 1 review findings on the QA-bridge build gates:
 *  - build-release.sh refused only the ENGINE variables early; EXPO_PUBLIC_SMARTPATH_BRIDGE / _URL went into a
 *    store-signed Gradle run and were caught only by the check afterwards (signed artifacts already in outputs/);
 *  - build-smartpath-qa.sh accepted a URL with a path, which can never authenticate (the client signs /v1/...);
 *  - its network-security check only grepped for 'base-config' and 'cleartextTrafficPermitted=false' anywhere in the
 *    dump and never looked at includeSubdomains. It is now structural (scripts/check-qa-network-security.mjs).
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const cleanEnv = () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith('EXPO_PUBLIC_SMARTPATH_')) env[k] = v;
  return env;
};
const bash = (script: string, args: string[], extra: Record<string, string>) =>
  spawnSync('bash', [path.join(root, script), ...args], { cwd: root, env: { ...cleanEnv(), ...extra, KEYSTORE: '', PASSWORD_FILE: '' } as unknown as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 20_000 });

describe('build-release.sh refuses the QA bridge variables before building', () => {
  it.each([
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://10.0.2.2:8787' }],
    [{ EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: 'http://10.0.2.2:8787' }],
  ])('%j: exit 2, nothing built', (env) => {
    const r = bash('scripts/build-release.sh', ['qa'], env);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('EXPO_PUBLIC_SMARTPATH_BRIDGE');
  });

  it('the .env check covers the bridge variables too', () => {
    const src = fs.readFileSync(path.join(root, 'scripts/build-release.sh'), 'utf8');
    const re = /grep -Eqs '([^']+)'/.exec(src)![1]!;
    const ere = new RegExp(re.replace(/\[\[:space:\]\]/g, '\\s'));
    for (const line of ['EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa', 'export EXPO_PUBLIC_SMARTPATH_BRIDGE_URL=http://x', 'EXPO_PUBLIC_SMARTPATH_ENGINE=1', 'EXPO_PUBLIC_SMARTPATH_ENGINE_SEND: gated']) {
      expect(ere.test(line)).toBe(true);
    }
    expect(ere.test('# EXPO_PUBLIC_SMARTPATH_BRIDGE=device-qa')).toBe(false);
  });
});

describe('build-smartpath-qa.sh: origin-only bridge URL', () => {
  it.each(['http://10.0.2.2:8787/bridge', 'https://staging.example/bridge/', 'http://10.0.2.2:8787?x=1', 'http://user@h:1'])('refuses %s before building', (url) => {
    const r = bash('scripts/build-smartpath-qa.sh', ['/dev/null'], { EXPO_PUBLIC_SMARTPATH_BRIDGE: 'device-qa', EXPO_PUBLIC_SMARTPATH_BRIDGE_URL: url });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('origin-only');
  });

  it('the network-security check is structural', () => {
    const src = fs.readFileSync(path.join(root, 'scripts/build-smartpath-qa.sh'), 'utf8');
    expect(src).toContain('node scripts/check-qa-network-security.mjs <<<"$nsc"');
    expect(src).not.toMatch(/grep -q 'base-config'/);
  });
});

const GOOD = `E: network-security-config (line=2)
    E: base-config (line=3)
      A: cleartextTrafficPermitted=false
    E: domain-config (line=4)
      A: cleartextTrafficPermitted=true
        E: domain (line=5)
          A: includeSubdomains=false
            T: '10.0.2.2'
        E: domain (line=6)
          A: includeSubdomains=false
            T: 'localhost'
        E: domain (line=7)
          A: includeSubdomains=false
            T: '127.0.0.1'
`;
const check = (dump: string) => spawnSync('node', [path.join(root, 'scripts/check-qa-network-security.mjs')], { input: dump, encoding: 'utf8' });

describe('check-qa-network-security.mjs', () => {
  it('passes the exact config the plugin writes (aapt2 dump of the real QA APK)', () => {
    const r = check(GOOD);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('includeSubdomains=false only for: 10.0.2.2 127.0.0.1 localhost');
  });

  it.each([
    ['base-config allows cleartext, another element says false', GOOD.replace('A: cleartextTrafficPermitted=false', 'A: cleartextTrafficPermitted=true') + '    E: debug-overrides (line=9)\n      A: cleartextTrafficPermitted=false\n'],
    ['base-config allows cleartext', GOOD.replace('A: cleartextTrafficPermitted=false', 'A: cleartextTrafficPermitted=true')],
    ['base-config without the attribute (platform default)', GOOD.replace('      A: cleartextTrafficPermitted=false\n', '')],
    ['includeSubdomains=true on localhost', GOOD.replace("A: includeSubdomains=false\n            T: 'localhost'", "A: includeSubdomains=true\n            T: 'localhost'")],
    ['a domain without includeSubdomains', GOOD.replace("          A: includeSubdomains=false\n            T: '10.0.2.2'", "            T: '10.0.2.2'")],
    ['an extra cleartext domain', GOOD + "        E: domain (line=8)\n          A: includeSubdomains=false\n            T: 'example.com'\n"],
    ['a second domain-config', GOOD + "    E: domain-config (line=9)\n      A: cleartextTrafficPermitted=true\n        E: domain (line=10)\n          A: includeSubdomains=false\n            T: 'example.com'\n"],
    ['trust-anchors inside base-config', GOOD.replace('      A: cleartextTrafficPermitted=false\n', '      A: cleartextTrafficPermitted=false\n      E: trust-anchors (line=4)\n')],
    ['a domain swapped for another host', GOOD.replace("T: '127.0.0.1'", "T: '192.168.1.10'")],
    ['empty dump', ''],
  ])('fails: %s', (_name, dump) => {
    const r = check(dump);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('FAILED');
  });
});

/**
 * Stage 1 round 2 review (hajj medium): the CLI guard compared import.meta.url (percent-encoded, symlinks resolved)
 * with the raw argv path. From a checkout path with a space, a non-ASCII character or a symlink the guard was false,
 * the script checked nothing, printed nothing and exited 0, and build-smartpath-qa.sh only tested the exit status:
 * the structural gate failed open. The guard now compares real file paths, and an unconfirmed guard is a hard error.
 */
describe('check-qa-network-security.mjs from awkward checkout paths', () => {
  const os = require('os') as typeof import('os');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-nsc-'));
  const awkward = path.join(base, 'real dir', 'مسار');
  fs.mkdirSync(awkward, { recursive: true });
  const copy = path.join(awkward, 'check-qa-network-security.mjs');
  fs.copyFileSync(path.join(root, 'scripts/check-qa-network-security.mjs'), copy);
  const link = path.join(base, 'linked');
  fs.symlinkSync(awkward, link);
  const viaLink = path.join(link, 'check-qa-network-security.mjs');
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
  const run = (script: string, dump: string, cwd = base) => spawnSync('node', [script], { input: dump, encoding: 'utf8', cwd });

  it.each([
    ['a space and non-ASCII characters', copy],
    ['a symlinked folder', viaLink],
    ['a relative path', path.relative(base, viaLink)],
  ])('still checks (%s): a tampered dump fails, the real one passes', (_name, script) => {
    const bad = run(script, 'E: bogus');
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('FAILED');
    const good = run(script, GOOD);
    expect(good.status).toBe(0);
    expect(good.stdout).toContain('includeSubdomains=false only for');
  });

  it('the QA build script also refuses an empty summary', () => {
    const src = fs.readFileSync(path.join(root, 'scripts/build-smartpath-qa.sh'), 'utf8');
    expect(src).toMatch(/\[\[ -n "\$nsc_summary" \]\] \|\| \{[^}]*exit 1; \}/);
  });
});
