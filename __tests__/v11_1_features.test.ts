import { webcrypto } from 'node:crypto';
import { generateRosterKeyPair } from '../src/engines/RosterLog';
import { RosterSyncBridge, setDefaultRosterSigner } from '../src/engines/RosterSyncBridge';
import { buildFriendInviteMessage, friendsNotInGroup, planFriendInvites } from '../src/engines/FriendInvite';
import {
  buildRosterSummary,
  countRoster,
  filterRosterPeers,
  formatHurId,
  sortRosterPeers,
  ROLL_CALL_FRESH_MS,
  type RosterPeer,
} from '../src/engines/AgencyRoster';
import { formatHotelTemplateText, parseHotelTemplateText } from '../src/engines/HotelTemplate';
import {
  hasVaultHeader,
  isEncryptedVaultUri,
  openVaultBytes,
  plainNameForVaultUri,
  sealVaultBytes,
  type Aes256GcmProvider,
} from '../src/engines/vaultCrypto';
import { deriveDmKey, dmOpen, dmSeal, publicKeyFromPrivate } from '../src/mesh/DirectCrypto';
import { FIQH_RULINGS, getLocalizedFiqhRulings } from '../src/data/fiqhDatabase';

// ---------------------------------------------------------------- signed roster (03b)
describe('RosterSyncBridge — signed roster events', () => {
  const leader = generateRosterKeyPair();
  const leaderSigner = { publicKeyHex: leader.publicKeyHex, privateKeyHex: leader.privateKeyHex };
  const ali = generateRosterKeyPair();
  const sara = generateRosterKeyPair();

  afterEach(() => setDefaultRosterSigner(null));

  it('creates, adds, removes and rotates with Ed25519-signed events in version order', () => {
    const bridge = new RosterSyncBridge();
    bridge.createGroupRoster('g1', 'Family', { signer: leaderSigner, nowMs: 1000 });
    bridge.createAdminAddEvent('g1', ali.publicKeyHex, { name: 'Ali', signer: leaderSigner, nowMs: 2000 });
    bridge.createAdminAddEvent('g1', sara.publicKeyHex, { name: 'Sara', signer: leaderSigner, nowMs: 3000 });
    const removed = bridge.createAdminRemoveEvent('g1', ali.publicKeyHex, { signer: leaderSigner, nowMs: 4000 });
    expect(Object.keys(removed.state.members).sort()).toEqual([leader.publicKeyHex, sara.publicKeyHex].sort());
    const rotated = bridge.createKeyRotateEvent('g1', undefined, { signer: leaderSigner, nowMs: 5000 });
    expect(rotated.state.keyVer).toBe(2);
    expect(bridge.isPacketKeyAccepted('g1', 1, 5000 + 60_000)).toBe(true); // overlap window
    expect(bridge.isPacketKeyAccepted('g1', 2, 5000)).toBe(true);
    expect(bridge.getEventLog('g1').map((e) => e.ver)).toEqual([1, 2, 3, 4, 5]);
  });

  it('replays the same log on another phone and ignores tampered or forged events', () => {
    const phoneA = new RosterSyncBridge();
    phoneA.createGroupRoster('g2', 'Hajj group', { signer: leaderSigner, nowMs: 1 });
    phoneA.createAdminAddEvent('g2', ali.publicKeyHex, { name: 'Ali', signer: leaderSigner, nowMs: 2 });
    const log = phoneA.getEventLog('g2');

    const phoneB = new RosterSyncBridge();
    const tampered = { ...log[1]!, name: 'Mallory' };
    const res = phoneB.ingestEvents('g2', [log[0]!, tampered]);
    expect(Object.keys(res.state.members)).toEqual([leader.publicKeyHex]);

    const ok = phoneB.ingestEvents('g2', log);
    expect(ok.state.members[ali.publicKeyHex]?.name).toBe('Ali');
    // A non-admin cannot add members, even with a valid signature of their own.
    const forged = new RosterSyncBridge();
    forged.ingestEvents('g2', log);
    const aliSigner = { publicKeyHex: ali.publicKeyHex, privateKeyHex: ali.privateKeyHex };
    const attempt = forged.createAdminAddEvent('g2', sara.publicKeyHex, { name: 'Sara', signer: aliSigner, nowMs: 3 });
    expect(attempt.state.members[sara.publicKeyHex]).toBeUndefined();
  });

  it('notifies subscribers and refuses to sign without a signer', () => {
    const bridge = new RosterSyncBridge();
    const seen: number[] = [];
    const off = bridge.subscribe((_gid, st) => seen.push(st.ver));
    expect(() => bridge.createGroupRoster('g3', 'x')).toThrow('No roster signer configured');
    setDefaultRosterSigner(leaderSigner);
    bridge.createGroupRoster('g3', 'x', { nowMs: 1 });
    off();
    bridge.createAdminAddEvent('g3', ali.publicKeyHex, { nowMs: 2 });
    expect(seen).toEqual([1]);
  });
});

// ---------------------------------------------------------------- friends invite (03b)
describe('Friend invites', () => {
  const friends = [
    { userId: 'U1', memberId: 11, displayName: 'Ali' },
    { userId: 'U2', memberId: 12, displayName: 'Sara' },
    { userId: 'U3', memberId: 13, displayName: 'Omar' },
    { userId: 'U4', memberId: 1, displayName: 'Me (other device)' },
  ];

  it('sends sealed mesh DMs only to linked friends with a key; everyone else uses the share menu', () => {
    const plan = planFriendInvites(friends, ['U1', 'U2', 'U2', 'U4'], new Set([11]), 1);
    expect(plan.meshRecipients.map((f) => f.userId)).toEqual(['U1']);
    expect(plan.shareRecipients.map((f) => f.userId)).toEqual(['U2']);
  });

  it('hides friends who are already in the group and fills the invite template', () => {
    expect(friendsNotInGroup(friends, [12, 13]).map((f) => f.userId)).toEqual(['U1', 'U4']);
    const msg = buildFriendInviteMessage('Join "{groupName}":{codeLine}\n{deepLink}\nApp: {storeUrl}', {
      groupName: 'Family',
      deepLink: 'umrahoffline://join?x=1',
      storeUrl: 'https://example.org',
      codeLine: '\nInvite code: ABC123',
    });
    expect(msg).toBe('Join "Family":\nInvite code: ABC123\numrahoffline://join?x=1\nApp: https://example.org');
  });
});

// ---------------------------------------------------------------- agency dashboard + Mutawwif bulk (03c)
describe('Agency dashboard roster logic', () => {
  const now = 10_000_000;
  const mk = (i: number, over: Partial<RosterPeer> = {}): RosterPeer => ({
    memberId: i,
    displayName: `Pilgrim ${String(i).padStart(3, '0')}`,
    role: 'member',
    proximityZone: 'nearby',
    distanceMeters: i,
    batteryPct: 80,
    lastGateId: 0,
    lastSeenMs: now - 60_000,
    ...over,
  });

  it('handles a 120-member roster: elderly first, then the most at-risk zones', () => {
    const peers = Array.from({ length: 120 }, (_, i) => mk(i + 1));
    peers[50] = mk(51, { proximityZone: 'signal_lost', lastSeenMs: now - ROLL_CALL_FRESH_MS - 1 });
    peers[70] = mk(71, { role: 'elderly', proximityZone: 'with_you' });
    const sorted = sortRosterPeers(peers);
    expect(sorted[0]!.memberId).toBe(71);
    expect(sorted[1]!.memberId).toBe(51);
    const counts = countRoster(sorted, null, now);
    expect(counts.total).toBe(120);
    expect(counts.elderly).toBe(1);
    expect(counts.signal_lost).toBe(1);
    expect(counts.checkedIn).toBe(119);
    expect(counts.completionPct).toBe(99);
  });

  it('counts only answers after the last roll call, and filters by name, HUR id, zone and role', () => {
    const peers = [mk(1, { lastSeenMs: now - 5 }), mk(2, { lastSeenMs: now - 50 }), mk(3, { role: 'elderly', proximityZone: 'drifting' })];
    expect(countRoster(peers, now - 10, now + ROLL_CALL_FRESH_MS + 1).checkedIn).toBe(1);
    expect(filterRosterPeers(peers, 'hur-2', 'all', 'all').map((p) => p.memberId)).toEqual([2]);
    expect(filterRosterPeers(peers, '', 'drifting', 'elderly').map((p) => p.memberId)).toEqual([3]);
    expect(formatHurId(42)).toBe('HUR-42');
    const summary = buildRosterSummary({ groupName: 'Agency A', peers, counts: countRoster(peers, null, now), generatedAtIso: 'T' });
    expect(summary).toContain('=== Agency A • Agency Roster Summary ===');
    expect(summary.split('\n').filter((l) => /^\d+\. /.test(l))).toHaveLength(3);
  });

  it('Mutawwif hotel card survives a broadcast round trip', () => {
    const fields = { name: 'Hotel A', arabicAddress: 'مكة المكرمة', meetingPoint: 'Gate 79', busPoint: 'Bay 4' };
    expect(parseHotelTemplateText(formatHotelTemplateText(fields))).toEqual(fields);
  });
});

// ---------------------------------------------------------------- vault encryption (03d)
const bs = (u: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(u);

/** Test-only AES-256-GCM provider: Node's WebCrypto (the app uses expo-crypto's native AES-GCM). */
const nodeAesGcm: Aes256GcmProvider = {
  async encrypt(key, iv, plaintext, aad) {
    const k = await webcrypto.subtle.importKey('raw', bs(key), 'AES-GCM', false, ['encrypt']);
    return new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv: bs(iv), additionalData: bs(aad), tagLength: 128 }, k, bs(plaintext)));
  },
  async decrypt(key, iv, ct, aad) {
    try {
      const k = await webcrypto.subtle.importKey('raw', bs(key), 'AES-GCM', false, ['decrypt']);
      return new Uint8Array(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: bs(iv), additionalData: bs(aad), tagLength: 128 }, k, bs(ct)));
    } catch {
      return null;
    }
  },
};

describe('Vault encryption at rest (AES-256-GCM envelope)', () => {
  const key = webcrypto.getRandomValues(new Uint8Array(32));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const doc = new TextEncoder().encode('%PDF-1.7 passport scan … جواز سفر');

  it('round-trips and never leaves the plaintext in the sealed bytes', async () => {
    const sealed = await sealVaultBytes(doc, key, iv, nodeAesGcm);
    expect(hasVaultHeader(sealed)).toBe(true);
    expect(sealed.length).toBe(5 + 12 + doc.length + 16);
    expect(Buffer.from(sealed).includes(Buffer.from('passport'))).toBe(false);
    const opened = await openVaultBytes(sealed, key, nodeAesGcm);
    expect(opened.kind).toBe('encrypted');
    expect(opened.kind === 'encrypted' && Buffer.from(opened.bytes).equals(Buffer.from(doc))).toBe(true);
  });

  it('rejects tampering, the wrong key, header changes and truncation', async () => {
    const sealed = await sealVaultBytes(doc, key, iv, nodeAesGcm);
    const flipped = sealed.slice();
    flipped[30] = flipped[30]! ^ 1;
    expect(await openVaultBytes(flipped, key, nodeAesGcm)).toEqual({ kind: 'failed', reason: 'auth' });
    expect(await openVaultBytes(sealed, new Uint8Array(32).fill(9), nodeAesGcm)).toEqual({ kind: 'failed', reason: 'auth' });
    const badVersion = sealed.slice();
    badVersion[4] = 0x09;
    expect(await openVaultBytes(badVersion, key, nodeAesGcm)).toEqual({ kind: 'failed', reason: 'version' });
    expect(await openVaultBytes(sealed.subarray(0, 20), key, nodeAesGcm)).toEqual({ kind: 'failed', reason: 'truncated' });
  });

  it('still opens v11.0 plain vault files so they can be migrated on read', async () => {
    const legacy = new TextEncoder().encode('JFIF old plain photo');
    const res = await openVaultBytes(legacy, key, nodeAesGcm);
    expect(res).toEqual({ kind: 'legacy-plaintext', bytes: legacy });
    expect(isEncryptedVaultUri('file:///v/123_visa.jpg.uvlt')).toBe(true);
    expect(isEncryptedVaultUri('file:///v/123_visa.jpg')).toBe(false);
    expect(plainNameForVaultUri('file:///v/123_visa.jpg.uvlt')).toBe('123_visa.jpg');
  });

  it('private messages sealed by v11.0 still open (DM wire format unchanged)', () => {
    const a = new Uint8Array(32).fill(3);
    const b = new Uint8Array(32).fill(5);
    const kA = deriveDmKey(a, publicKeyFromPrivate(b), 1, 2);
    const kB = deriveDmKey(b, publicKeyFromPrivate(a), 2, 1);
    expect(dmOpen(dmSeal('Gate 79', kA, new Uint8Array(12).fill(1)), kB)).toBe('Gate 79');
  });
});

// ---------------------------------------------------------------- fiqh expansion (03e)
describe('Fiqh rulings', () => {
  it('every ruling has four schools, a reference and a full translation key set', () => {
    const ids = new Set<string>();
    for (const r of FIQH_RULINGS) {
      expect(ids.has(r.id)).toBe(false);
      ids.add(r.id);
      for (const m of ['hanafi', 'shafii', 'maliki', 'hanbali'] as const) expect(r.rulings[m].length).toBeGreaterThan(20);
      expect(r.reference.length).toBeGreaterThan(3);
    }
    expect(ids.has('arafat-boundary-time')).toBe(true);
    // ISL-OD-1 (2026-12-08): the full set is kept for the internal review build; release builds hide unreviewed
    // rulings (asserted in islReleaseContentGate.test.ts). The translation key set is still checked in full here.
    const ur = getLocalizedFiqhRulings('ur', 'internal-review');
    expect(ur).toHaveLength(FIQH_RULINGS.length);
    expect(getLocalizedFiqhRulings('ur', 'release')).toEqual([]);
    for (const r of ur) expect(typeof r.question === 'string' && r.question.length > 0).toBe(true);
  });
});
