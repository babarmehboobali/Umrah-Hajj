/**
 * v11.2.0 hotfix regression: "crypto.getRandomValues must be defined" on Create group (all phones).
 * Simulates Hermes: no globalThis.crypto / TextDecoder / atob / btoa / structuredClone, then loads the
 * entry polyfill FIRST and runs the real (unmocked) roster signer + group-create crypto path.
 */
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
// Metro (react-native/browser condition) resolves @noble/hashes/crypto to crypto.js, which snapshots
// globalThis.crypto at load. Jest's node condition would pick cryptoNode.js (node:crypto) and hide the bug.
jest.mock('@noble/hashes/crypto', () => jest.requireActual('../node_modules/@noble/hashes/crypto.js'));

const g = globalThis as any;
const saved: Record<string, unknown> = {};
const HERMES_MISSING = ['crypto', 'TextDecoder', 'atob', 'btoa', 'structuredClone'];

beforeAll(() => {
  for (const k of HERMES_MISSING) {
    saved[k] = g[k];
    try { delete g[k]; } catch { /* ignore */ }
    if (g[k] !== undefined) Object.defineProperty(g, k, { value: undefined, configurable: true, writable: true });
  }
});
afterAll(() => {
  for (const k of HERMES_MISSING) Object.defineProperty(g, k, { value: saved[k], configurable: true, writable: true });
});

describe('Hermes polyfills (app entry)', () => {
  it('reproduces the bug without the polyfill', () => {
    jest.isolateModules(() => {
      expect(g.crypto).toBeUndefined();
      const { ed25519 } = require('@noble/curves/ed25519');
      expect(() => ed25519.utils.randomPrivateKey()).toThrow('crypto.getRandomValues must be defined');
    });
  });

  it('installs getRandomValues before @noble loads; group create + roster signature work', async () => {
    let mods: any = {};
    jest.isolateModules(() => {
      const report = require('../src/polyfills').polyfillReport;
      expect(report.crypto).toBe(true);
      expect(report.textDecoder).toBe(true);
      expect(report.atob && report.btoa && report.structuredClone).toBe(true);
      mods.noble = require('@noble/curves/ed25519');
      mods.roster = require('../src/engines/RosterLog');
      mods.bridge = require('../src/engines/RosterSyncBridge');
      mods.zt = require('../src/engines/ZeroTrustSecurity');
      mods.identity = require('../src/engines/RosterIdentity');
      // A5 fix r2: as at app start, the encrypted app store is loaded (the roster signer needs a verified profile identity).
      mods.app = require('../src/store/useAppStore');
    });
    expect(typeof g.crypto.getRandomValues).toBe('function');
    const a = g.crypto.getRandomValues(new Uint8Array(32));
    const b = g.crypto.getRandomValues(new Uint8Array(32));
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
    expect(() => g.crypto.getRandomValues(new Uint8Array(70000))).toThrow();

    // noble's own RNG path (was the crash) now works
    expect(mods.noble.ed25519.utils.randomPrivateKey()).toHaveLength(32);

    // group create path
    const kp = mods.roster.generateRosterKeyPair();
    expect(kp.privateKeyHex).toMatch(/^[0-9a-f]{64}$/);
    await mods.app.useAppStore.persist.rehydrate();
    const signer = await mods.identity.ensureRosterIdentity();
    const group = await mods.zt.zeroTrustSecurity.generateNewGroup('Test Group', {
      name: '', city: 'Makkah', addressArabic: '', roomNumber: '', leaderPhone: '', coord: { lat: 21.4, lng: 39.8 },
    });
    const bridge = new mods.bridge.RosterSyncBridge();
    const res = bridge.createGroupRoster(group.groupId, group.groupName, { actorRole: 'group_leader', signer });
    expect(res.appliedCount).toBe(1);
    expect(mods.roster.verifyRosterEventSignature(res.event)).toBe(true);
    expect(mods.roster.verifyRosterEventSignature({ ...res.event, name: 'tampered' })).toBe(false);
  });

  it('TextEncoder/TextDecoder/atob/btoa fallbacks round-trip UTF-8 (Arabic, emoji)', () => {
    const { __test } = require('../src/polyfills');
    const s = 'Makkah مكة 🕋 ok';
    const bytes = __test.utf8Encode(s);
    expect(Buffer.from(bytes).toString('utf8')).toBe(s);
    expect(__test.utf8Decode(bytes)).toBe(s);
    const bin = 'hello\u0000\u00ff';
    expect(__test.btoaPoly(bin)).toBe(Buffer.from(bin, 'latin1').toString('base64'));
    expect(__test.atobPoly(__test.btoaPoly(bin))).toBe(bin);
    expect(new g.TextDecoder().decode(new TextEncoder().encode(s))).toBe(s);
  });
});
