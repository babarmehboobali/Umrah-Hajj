/**
 * ISL fix r1, owner policy (b): a build check that fails if a release, production or preview EAS profile (directly or
 * through `extends`), or app.config, sets HAJJ_CONTENT_CHANNEL=internal-review. An EAS build or update made that way
 * would carry the unlicensed recordings and the unreviewed rulings into a distributable channel.
 */
import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';

const root = path.join(__dirname, '..');
const SCRIPT = path.join(root, 'scripts', 'checkContentChannel.js');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const loadGuard = () => require(SCRIPT) as {
  findChannelViolations: (i: { easJson: unknown; appConfigSource: string }) => string[];
};

// ISL fix r4: the app config is now parsed (TypeScript compiler API) and a source that does not parse is refused, so
// the accepted example is a whole module, not a fragment.
const appConfigOk = "export default () => ({ extra: { contentChannel: process.env.HAJJ_CONTENT_CHANNEL === 'internal-review' ? 'internal-review' : 'release' } });";
const ir = { env: { HAJJ_CONTENT_CHANNEL: 'internal-review' } };

describe('(b) content channel build guard', () => {
  it('the repository as it is passes, and the CLI exits 0', () => {
    expect(fs.existsSync(SCRIPT)).toBe(true);
    const out = execFileSync(process.execPath, [SCRIPT], { cwd: root, encoding: 'utf8' });
    expect(out).toMatch(/CONTENT_CHANNEL_GUARD_OK/);
  });

  it('fails for production, preview and release profiles that set internal-review', () => {
    const { findChannelViolations } = loadGuard();
    for (const name of ['production', 'preview', 'release', 'production-apk', 'store']) {
      const easJson = { build: { [name]: { ...ir, distribution: name === 'store' ? 'store' : undefined } } };
      expect(findChannelViolations({ easJson, appConfigSource: appConfigOk }).length).toBeGreaterThan(0);
    }
  });

  it('fails through extends, and for a store-distribution profile of any name', () => {
    const { findChannelViolations } = loadGuard();
    const viaExtends = { build: { base: ir, production: { extends: 'base' } } };
    expect(findChannelViolations({ easJson: viaExtends, appConfigSource: appConfigOk }).join(' ')).toMatch(/production/);
    const anyStore = { build: { beta: { ...ir, distribution: 'store' } } };
    expect(findChannelViolations({ easJson: anyStore, appConfigSource: appConfigOk }).join(' ')).toMatch(/beta/);
  });

  it('allows a clearly named internal review or development profile', () => {
    const { findChannelViolations } = loadGuard();
    // ISL fix r2 (R2-5): a missing distribution is EAS's default "store", so the development profile now states
    // distribution: 'internal' (as the real eas.json does); without it the profile is refused (islFixR2ChannelGuard).
    const easJson = { build: { 'internal-review': { ...ir, distribution: 'internal' }, development: { ...ir, developmentClient: true, distribution: 'internal' } } };
    expect(findChannelViolations({ easJson, appConfigSource: appConfigOk })).toEqual([]);
  });

  it('fails when app.config hard-codes the internal review channel or sets the variable', () => {
    const { findChannelViolations } = loadGuard();
    const easJson = { build: {} };
    expect(findChannelViolations({ easJson, appConfigSource: "contentChannel: 'internal-review'," }).length).toBeGreaterThan(0);
    expect(findChannelViolations({ easJson, appConfigSource: "process.env.HAJJ_CONTENT_CHANNEL = 'internal-review';" }).length).toBeGreaterThan(0);
    expect(findChannelViolations({ easJson, appConfigSource: appConfigOk })).toEqual([]);
  });

  it('the CLI exits 1 on a bad eas.json', () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'chguard-'));
    fs.writeFileSync(path.join(dir, 'eas.json'), JSON.stringify({ build: { production: ir } }));
    fs.writeFileSync(path.join(dir, 'app.config.ts'), appConfigOk);
    let code = 0;
    try { execFileSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { code = (e as { status: number }).status; }
    expect(code).toBe(1);
  });

  it('is documented', () => {
    const doc = fs.readFileSync(path.join(root, 'docs', 'RELEASE_CONTENT_GATE_IMPACT.md'), 'utf8');
    expect(doc).toMatch(/scripts\/checkContentChannel\.js/);
  });
});
