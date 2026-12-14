// ISL fix r2: the round-2 reviewer's probe (review-r2/probes/probeR2ChannelGuard.test.ts), kept as a regression test.
/**
 * ISL review r2 probe: evasions of scripts/checkContentChannel.js (owner policy (b)). Each case is a configuration
 * that would make a distributable build (or its runtime) use the internal review channel. The guard must flag it.
 * A last block checks that the real repo passes and that the runtime/build channel resolution is exact.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const guard = require(path.join(ROOT, 'scripts', 'checkContentChannel.js'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const resolver = require(path.join(ROOT, 'scripts', 'releaseContentResolver.js'));
import { resolveContentChannel } from '@/content/contentChannel';

const IR = { HAJJ_CONTENT_CHANNEL: 'internal-review' };
const eas = (build: Record<string, unknown>) => ({ easJson: { build }, appConfigSource: '' });
const app = (appConfigSource: string) => ({ easJson: { build: {} }, appConfigSource });

describe('profile inheritance and naming', () => {
  it('production sets it directly', () => {
    expect(guard.findChannelViolations(eas({ production: { env: IR } })).length).toBeGreaterThan(0);
  });
  it('a store profile inherits it two levels deep', () => {
    expect(guard.findChannelViolations(eas({ base: { env: IR }, mid: { extends: 'base' }, shipit: { extends: 'mid', distribution: 'store' } })).length).toBeGreaterThan(0);
  });
  it('mixed-case profile names', () => {
    expect(guard.findChannelViolations(eas({ PRODUCTION: { env: IR } })).length).toBeGreaterThan(0);
    expect(guard.findChannelViolations(eas({ 'Release-Android': { env: IR } })).length).toBeGreaterThan(0);
  });
  it('an allow-listed name with distribution store (direct or inherited)', () => {
    expect(guard.findChannelViolations(eas({ development: { env: IR, distribution: 'store' } })).length).toBeGreaterThan(0);
    expect(guard.findChannelViolations(eas({ production: { distribution: 'store' }, 'internal-review': { extends: 'production', env: IR } })).length).toBeGreaterThan(0);
  });
  it('EAS default distribution is "store": an allow-listed name with no distribution field and an app-bundle build', () => {
    // eas.json: distribution defaults to "store" when omitted; this profile makes a Play-uploadable AAB.
    expect(guard.findChannelViolations(eas({ 'internal-review': { env: IR, android: { buildType: 'app-bundle' } } })).length).toBeGreaterThan(0);
  });
  it('an allow-listed profile extended by an oddly named store profile', () => {
    expect(guard.findChannelViolations(eas({ development: { env: IR, distribution: 'internal' }, beta: { extends: 'development', distribution: 'store' } })).length).toBeGreaterThan(0);
  });
});

describe('env set through app.config', () => {
  it('dot assignment', () => {
    expect(guard.findChannelViolations(app("process.env.HAJJ_CONTENT_CHANNEL = 'internal-review';")).length).toBeGreaterThan(0);
  });
  it('bracket assignment', () => {
    expect(guard.findChannelViolations(app("process.env['HAJJ_CONTENT_CHANNEL'] = 'internal-review';")).length).toBeGreaterThan(0);
  });
  it('Object.assign on process.env', () => {
    expect(guard.findChannelViolations(app("Object.assign(process.env, { HAJJ_CONTENT_CHANNEL: 'internal-review' });")).length).toBeGreaterThan(0);
  });
  it('extra.contentChannel built from parts', () => {
    expect(guard.findChannelViolations(app("extra: { contentChannel: ['internal', 'review'].join('-') }")).length).toBeGreaterThan(0);
  });
  it('extra.contentChannel from another variable', () => {
    expect(guard.findChannelViolations(app("extra: { contentChannel: process.env.CONTENT_MODE || 'release' }")).length).toBeGreaterThan(0);
  });
  it('mixed-case literal in app config', () => {
    // ISL fix r2: changed from toBe(0). The owner asked for the exact guarded expression only, so any other
    // contentChannel form is now refused, even this harmless one (the runtime still resolves it to release).
    expect(guard.findChannelViolations(app("extra: { contentChannel: 'Internal-Review' }")).length).toBeGreaterThan(0);
    expect(resolveContentChannel('Internal-Review')).toBe('release');
  });
});

describe('env files that Expo CLI loads into both app.config and Metro', () => {
  for (const envFile of ['.env', '.env.production', '.env.local']) {
    it(`${envFile} with HAJJ_CONTENT_CHANNEL=internal-review fails the guard`, () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2guard-'));
      try {
        fs.writeFileSync(path.join(dir, 'eas.json'), fs.readFileSync(path.join(ROOT, 'eas.json')));
        fs.writeFileSync(path.join(dir, 'app.config.ts'), fs.readFileSync(path.join(ROOT, 'app.config.ts')));
        fs.writeFileSync(path.join(dir, envFile), 'HAJJ_CONTENT_CHANNEL=internal-review\n');
        const err = jest.spyOn(console, 'error').mockImplementation(() => {});
        const log = jest.spyOn(console, 'log').mockImplementation(() => {});
        const code = guard.main(dir);
        err.mockRestore();
        log.mockRestore();
        expect(code).toBe(1);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

describe('the real repository and exact channel resolution', () => {
  it('real repo passes the guard', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    expect(guard.main(ROOT)).toBe(0);
    log.mockRestore();
  });
  it('build and runtime resolve the same values exactly', () => {
    for (const v of [undefined, '', 'release', 'Internal-Review', 'INTERNAL-REVIEW', ' internal-review', 'internal-review ', 'internal_review']) {
      expect(resolver.resolveContentChannel({ HAJJ_CONTENT_CHANNEL: v })).toBe('release');
      expect(resolveContentChannel(v)).toBe('release');
    }
    expect(resolver.resolveContentChannel(IR)).toBe('internal-review');
    expect(resolveContentChannel('internal-review')).toBe('internal-review');
  });
});
