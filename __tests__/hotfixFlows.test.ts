/**
 * v11.2.0 hotfix bug pass — UNMOCKED crypto flow tests (real CSPRNG, SHA-256, Ed25519, X25519,
 * ChaCha20-Poly1305). Only native radios / storage are stubbed by jest.setup.
 */
(globalThis as any).__DEV__ = false;
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('@noble/hashes/crypto', () => jest.requireActual('../node_modules/@noble/hashes/crypto.js'));

jest.mock('expo-battery', () => ({ getBatteryLevelAsync: jest.fn(async () => 0.8), getBatteryStateAsync: jest.fn(async () => 1), addBatteryLevelListener: jest.fn(() => ({ remove: jest.fn() })), addBatteryStateListener: jest.fn(() => ({ remove: jest.fn() })), BatteryState: { CHARGING: 2, FULL: 3 } }), { virtual: true });
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: false, isInternetReachable: false })), addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })) }), { virtual: true });

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }), { virtual: true });
import '../src/polyfills';
import * as fs from 'fs';
import * as path from 'path';
import { createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { findGroupByInviteCode, generateInviteCode } from '../src/engines/GroupInvite';
import { generateRosterKeyPair, signRosterEvent, verifyRosterEventSignature } from '../src/engines/RosterLog';
import { RosterSyncBridge } from '../src/engines/RosterSyncBridge';
import { deriveDmKey, dmOpen, dmSeal, publicKeyFromPrivate } from '../src/mesh/DirectCrypto';
import { canApplyDeleteForAll, canApplyEdit, parseChatCtrlBody } from '../src/mesh/ChatControl';
import { encodeFrame, makeFrame, parseFrame } from '../src/mesh/MeshProtocol';
import { DtnRelayCache } from '../src/mesh/DtnRelayCache';
import { buildSosDispatchPlan } from '../src/engines/SosFallbackEngine';
import { useMeshStore } from '../src/store/useMeshStore';
import { useAppStore } from '../src/store/useAppStore';
import { secureRandomBytes } from '../src/polyfills';

const hotel = { name: 'H', city: 'Makkah' as const, addressArabic: '', roomNumber: '1', leaderPhone: '', coord: { lat: 21.42, lng: 39.82 } };

describe('group create / join (QR + code)', () => {
  afterAll(() => stopMeshSession());

  it('Create group runs end-to-end without the getRandomValues crash', async () => {
    const g = await createAndStartGroup('Family', {});
    expect(g.groupId).toMatch(/^[0-9a-f]{8}$/);
    expect(g.inviteCode).toMatch(/^[A-Z2-9]{6}$/);
    expect(g.invitePayload?.startsWith('UMRAH1:')).toBe(true);
    expect(useMeshStore.getState().groups.some((x) => x.groupId === g.groupId)).toBe(true);
    // signed roster was created (previously swallowed after the crash)
    const { rosterSyncBridge } = require('../src/engines/RosterSyncBridge');
    const st = rosterSyncBridge.getRosterState(g.groupId);
    expect(st?.ver).toBe(1);
    expect(rosterSyncBridge.exportEvents(g.groupId).every(verifyRosterEventSignature)).toBe(true);
  });

  it('join by QR payload and deep link reproduce the same group key/hash', async () => {
    const g = await zeroTrustSecurity.generateNewGroup('Q', hotel);
    const viaQr = await zeroTrustSecurity.decodeQrPayload(zeroTrustSecurity.encodeQrPayload(g));
    expect(viaQr?.groupKeyBase64).toBe(g.groupKeyBase64);
    expect(viaQr?.groupHashHex).toBe(g.groupHashHex);
    expect(viaQr?.groupId).toBe(g.groupId);
    const viaLink = await zeroTrustSecurity.decodeDeepLinkInvite(zeroTrustSecurity.encodeDeepLinkInvite(g));
    expect(viaLink?.groupHashHex).toBe(g.groupHashHex);
    expect(await zeroTrustSecurity.decodeQrPayload('garbage')).toBeNull();
  });

  it('join by 6-char code (case/space tolerant, expiry honoured)', async () => {
    const g = await zeroTrustSecurity.generateNewGroup('C', hotel);
    const code = generateInviteCode(g.groupId);
    const now = Date.now();
    const groups = [{ ...g, inviteCode: code, inviteCodeExpiresMs: now + 60_000 }];
    expect(findGroupByInviteCode(groups, ` ${code.slice(0, 3).toLowerCase()} ${code.slice(3)} `, now).group?.groupId).toBe(g.groupId);
    expect(findGroupByInviteCode(groups, code, now + 120_000).expired).toBe(true);
    expect(findGroupByInviteCode(groups, 'ZZZZZZ', now).group).toBeUndefined();
  });

  it('group envelope seal → frame → open across two phones', async () => {
    const g = await zeroTrustSecurity.generateNewGroup('E', hotel);
    const body = { t: 'hello مكة 🕋' };
    const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), g.groupKeyBase64, 7);
    const wire = encodeFrame(makeFrame(env.nonceHex, 7, 'chat', env));
    const back = parseFrame(wire)!;
    const opened = await zeroTrustSecurity.openPayload(back.env as any, g.groupKeyBase64);
    expect(opened?.verified).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(opened!.plaintext))).toEqual(body);
  });
});

describe('roster sign / verify', () => {
  it('distinct keys, valid signatures, tamper + wrong key rejected, admin add replicates', () => {
    const leader = generateRosterKeyPair();
    const member = generateRosterKeyPair();
    expect(leader.privateKeyHex).not.toBe(member.privateKeyHex);
    const a = new RosterSyncBridge();
    const created = a.createGroupRoster('abcd1234', 'G', { signer: leader, actorRole: 'group_leader' });
    expect(verifyRosterEventSignature(created.event)).toBe(true);
    const forged = signRosterEvent({ ...created.event, sig: undefined } as any, member.privateKeyHex);
    expect(verifyRosterEventSignature(forged)).toBe(false); // actor = leader, signed by member
    const b = new RosterSyncBridge();
    expect(b.ingestEvents('abcd1234', a.exportEvents('abcd1234')).appliedCount).toBe(1);
    expect(b.getRosterState('abcd1234')?.name).toBe('G');
  });
});

describe('DM encrypt / decrypt (X25519 + ChaCha20-Poly1305)', () => {
  it('both sides derive the same key; tamper fails; fresh nonces', () => {
    const aPriv = secureRandomBytes(32), bPriv = secureRandomBytes(32);
    const kA = deriveDmKey(aPriv, publicKeyFromPrivate(bPriv), 11, 22);
    const kB = deriveDmKey(bPriv, publicKeyFromPrivate(aPriv), 22, 11);
    expect(Buffer.from(kA).equals(Buffer.from(kB))).toBe(true);
    const s1 = dmSeal('salam 👋 سلام', kA, secureRandomBytes(12));
    const s2 = dmSeal('salam 👋 سلام', kA, secureRandomBytes(12));
    expect(s1.n).not.toBe(s2.n);
    expect(dmOpen(s1, kB)).toBe('salam 👋 سلام');
    const bad = { ...s1, c: Buffer.from(Buffer.from(s1.c, 'base64').map((x, i) => (i === 0 ? x ^ 1 : x))).toString('base64') };
    expect(dmOpen(bad, kB)).toBeNull();
    expect(dmOpen(s1, secureRandomBytes(32))).toBeNull();
  });
});

describe('chat_ctrl edit / delete / react', () => {
  it('parses valid controls, rejects junk, enforces sender + windows', () => {
    const at = Date.now();
    expect(parseChatCtrlBody({ k: 'edit', id: 'msg_0001', tid: 'g:abcd', txt: 'fixed', at })).not.toBeNull();
    expect(parseChatCtrlBody({ k: 'del', id: 'msg_0001', tid: 'g:abcd', at })).not.toBeNull();
    expect(parseChatCtrlBody({ k: 'react', id: 'msg_0001', tid: 'g:abcd', em: '👍', at })).not.toBeNull();
    expect(parseChatCtrlBody({ k: 'nuke', id: 'msg_0001', tid: 'g:abcd', at })).toBeNull();
    expect(parseChatCtrlBody(null)).toBeNull();
    const orig = { senderId: 5, ts: at };
    expect(canApplyEdit(orig, 5, at + 60_000)).toBe(true);
    expect(canApplyEdit(orig, 6, at + 60_000)).toBe(false);
    expect(canApplyEdit(orig, 5, at + 16 * 60_000)).toBe(false);
    expect(canApplyDeleteForAll(orig, 5, at + 3600_000)).toBe(true);
    expect(canApplyDeleteForAll(orig, 9, at + 3600_000)).toBe(false);
  });
});

describe('DTN carry cache', () => {
  it('stores, dedups, skips foreign ephemeral, flushes with cooldown, keeps SOS under pressure', () => {
    const c = new DtnRelayCache(3, 60_000, 1_000);
    const f = (id: string, ch: any) => makeFrame(id, 1, ch, { x: 1 });
    expect(c.add(f('a1', 'chat'), false, 0)).toBe(true);
    expect(c.add(f('a1', 'chat'), false, 1)).toBe(true);
    expect(c.add(f('t1', 'typing'), true, 1)).toBe(false);
    c.add(f('s1', 'sos'), true, 2);
    c.add(f('a2', 'chat'), false, 3);
    c.add(f('a3', 'chat'), false, 4); // evicts foreign SOS so own-group frames are not starved
    const due = c.due(5).map((d) => d.frame.id);
    expect(due).toEqual(expect.arrayContaining(['a1', 'a2', 'a3']));
    expect(due).not.toContain('s1');
    due.forEach((id) => c.markFlushed(id, 5));
    expect(c.due(100)).toHaveLength(0);
    expect(c.due(2_000).length).toBeGreaterThan(0);
    expect(c.due(120_000)).toHaveLength(0); // TTL
    const own = new DtnRelayCache(3, 60_000, 1_000);
    own.add(f('owns', 'sos'), false, 0);
    own.add(f('b1', 'chat'), false, 1);
    own.add(f('b2', 'chat'), false, 2);
    own.add(f('b3', 'chat'), false, 3); // evicts oldest own-group non-SOS, keeps own SOS
    const kept = own.due(4).map((d) => d.frame.id);
    expect(kept).toContain('owns');
    expect(kept).not.toContain('b1');
  });
});

describe('SOS + elderly mode', () => {
  it('SOS plan targets active group and store toggles emergency state', () => {
    const plan = buildSosDispatchPlan(
      [{ id: 'g1', name: 'A', isActive: true }, { id: 'g2', name: 'B', isActive: false }],
      { selectedGroupIds: [], includeCloseFamily: true, trustedMemberIds: ['7'] },
    );
    expect(plan.activeGroupId).toBe('g1');
    expect(plan.queuedSecondaryGroups.map((g) => g.id)).toEqual(['g2']);
    expect(plan.closeFamilyRecipientIds).toEqual(['7']);
    useMeshStore.getState().setSosActive(true);
    expect(useMeshStore.getState().isSosActive).toBe(true);
    useMeshStore.getState().setSosActive(false);
    expect(useMeshStore.getState().isSosActive).toBe(false);
  });

  it('elderly mode toggles and persists in the store', () => {
    const before = useAppStore.getState().elderlyMode;
    useAppStore.getState().toggleElderlyMode();
    expect(useAppStore.getState().elderlyMode).toBe(!before);
    useAppStore.getState().setElderlyMode(false);
    expect(useAppStore.getState().elderlyMode).toBe(false);
  });
});

describe('Hermes-safety static scan', () => {
  const files: string[] = [];
  const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(e.name) && !p.includes('i18n/locales')) files.push(p);
  });
  walk(path.join(__dirname, '../src')); walk(path.join(__dirname, '../app'));
  const all = files.map((f) => [f, fs.readFileSync(f, 'utf8')] as const);

  it('entry loads polyfills before expo-router', () => {
    const entry = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
    expect(entry.indexOf("./src/polyfills")).toBeGreaterThan(-1);
    expect(entry.indexOf("./src/polyfills")).toBeLessThan(entry.indexOf('expo-router/entry'));
    expect(JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8')).main).toBe('index.js');
  });

  it('no Web-Crypto-only / Node-only APIs in app code', () => {
    const bad = all.filter(([f, s]) => !f.includes('polyfills') && /crypto\.subtle|randomPrivateKey\(|require\(['"]crypto['"]\)|from ['"]crypto['"]|structuredClone\(|Math\.random\(\).*(key|nonce|secret)/i.test(s));
    expect(bad.map(([f]) => f)).toEqual([]);
  });

  it('every Buffer use is guarded by a typeof check or atob/btoa fallback', () => {
    const offenders = all.filter(([, s]) => /\bBuffer\.from\(/.test(s) && !/typeof Buffer !== 'undefined'|typeof btoa === 'function'|typeof atob === 'function'/.test(s));
    expect(offenders.map(([f]) => f)).toEqual([]);
  });
});
