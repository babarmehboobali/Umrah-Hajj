import { generateRosterKeyPair } from '../src/engines/RosterLog';
import {
  RosterSyncBridge,
  isRosterEventArray,
  setDefaultRosterSigner,
} from '../src/engines/RosterSyncBridge';
import { DEFAULT_TTL, encodeFrame, makeFrame, parseFrame } from '../src/mesh/MeshProtocol';

describe('RosterSyncBridge v11.2 wiring & authorization', () => {
  afterEach(() => {
    setDefaultRosterSigner(null);
  });

  test('supports createRenameEvent, createPromoteEvent, createDemoteEvent, createLeaveEvent, and hydrateEvents', () => {
    const leader = generateRosterKeyPair();
    const memberA = generateRosterKeyPair();
    const memberB = generateRosterKeyPair();
    const gid = 'grp-wiring-01';

    setDefaultRosterSigner(leader);
    const bridge = new RosterSyncBridge();

    const created = bridge.createGroupRoster(gid, 'Initial Makkah Group', {
      actorRole: 'group_leader',
      nowMs: 1_000,
    });
    expect(created.state.ver).toBe(1);
    expect(created.state.name).toBe('Initial Makkah Group');

    // Add memberA and memberB
    bridge.createAdminAddEvent(gid, memberA.publicKeyHex, {
      name: 'Ahmed',
      role: 'pilgrim',
      nowMs: 2_000,
    });
    bridge.createAdminAddEvent(gid, memberB.publicKeyHex, {
      name: 'Bilal',
      role: 'pilgrim',
      nowMs: 3_000,
    });

    // Rename group
    const renamed = bridge.createRenameEvent(gid, 'Al-Haram Family Group', {
      nowMs: 4_000,
    });
    expect(renamed.state.name).toBe('Al-Haram Family Group');
    expect(renamed.state.ver).toBe(4);

    // Promote memberA to mutawwif/admin
    const promoted = bridge.createPromoteEvent(gid, memberA.publicKeyHex, {
      role: 'mutawwif',
      nowMs: 5_000,
    });
    expect(promoted.state.members[memberA.publicKeyHex]?.role).toBe('mutawwif');

    // Demote memberA back to pilgrim
    const demoted = bridge.createDemoteEvent(gid, memberA.publicKeyHex, {
      role: 'pilgrim',
      nowMs: 6_000,
    });
    expect(demoted.state.members[memberA.publicKeyHex]?.role).toBe('pilgrim');

    // MemberB leaves voluntarily using their own signer
    const left = bridge.createLeaveEvent(gid, {
      signer: memberB,
      nowMs: 7_000,
    });
    expect(left.state.members[memberB.publicKeyHex]).toBeUndefined();
    expect(left.state.ver).toBe(7);

    // Export and hydrate into a fresh peer bridge
    const exported = bridge.exportEvents(gid);
    expect(exported).toHaveLength(7);
    expect(isRosterEventArray(exported)).toBe(true);

    const peerBridge = new RosterSyncBridge();
    const hydrated = peerBridge.hydrateEvents(gid, exported);
    expect(hydrated.appliedCount).toBe(7);
    expect(hydrated.rejectedCount).toBe(0);
    expect(hydrated.state.name).toBe('Al-Haram Family Group');
    expect(hydrated.state.members[memberA.publicKeyHex]?.role).toBe('pilgrim');
    expect(hydrated.state.members[memberB.publicKeyHex]).toBeUndefined();
  });

  test('rejects non-admin rename, promote, and rotate events when replayed across peers', () => {
    const leader = generateRosterKeyPair();
    const regularMember = generateRosterKeyPair();
    const thirdMember = generateRosterKeyPair();
    const gid = 'grp-authz-02';

    const leaderBridge = new RosterSyncBridge();
    leaderBridge.createGroupRoster(gid, 'Official Group', {
      signer: leader,
      nowMs: 10_000,
    });
    leaderBridge.createAdminAddEvent(gid, regularMember.publicKeyHex, {
      name: 'Pilgrim 1',
      role: 'pilgrim',
      signer: leader,
      nowMs: 11_000,
    });
    leaderBridge.createAdminAddEvent(gid, thirdMember.publicKeyHex, {
      name: 'Pilgrim 2',
      role: 'pilgrim',
      signer: leader,
      nowMs: 12_000,
    });

    // Sync baseline state onto regularMember's local bridge
    const attackerBridge = new RosterSyncBridge();
    attackerBridge.hydrateEvents(gid, leaderBridge.exportEvents(gid));

    // Non-admin attempts rename, promote, and key rotation
    const forgedRename = attackerBridge.createRenameEvent(gid, 'Hijacked Name', {
      signer: regularMember,
      nowMs: 13_000,
    });
    expect(forgedRename.rejectedCount).toBe(1);
    expect(forgedRename.state.name).toBe('Official Group');

    const forgedPromote = attackerBridge.createPromoteEvent(gid, thirdMember.publicKeyHex, {
      signer: regularMember,
      nowMs: 14_000,
    });
    expect(forgedPromote.rejectedCount).toBe(1);
    expect(forgedPromote.state.members[thirdMember.publicKeyHex]?.role).toBe('pilgrim');

    const forgedRotate = attackerBridge.createKeyRotateEvent(gid, undefined, {
      signer: regularMember,
      nowMs: 15_000,
    });
    expect(forgedRotate.rejectedCount).toBe(1);
    expect(forgedRotate.state.keyVer).toBe(1);

    // Replaying those forged events into a third peer bridge rejects all three
    const observerBridge = new RosterSyncBridge();
    const replayRes = observerBridge.ingestEvents(gid, [
      ...leaderBridge.exportEvents(gid),
      forgedRename.event,
      forgedPromote.event,
      forgedRotate.event,
    ]);
    expect(replayRes.appliedCount).toBe(3);
    expect(replayRes.rejectedCount).toBe(3);
    // Same-version conflicting forgeries are rebased, which invalidates those signatures;
    // at least one is still rejected specifically as a non-admin mutation.
    const reasons = replayRes.state.rejectedEvents.map((r) => r.reason);
    expect(reasons).toHaveLength(3);
    expect(reasons.every((r) => r === 'actor_not_admin' || r === 'invalid_signature')).toBe(true);
    expect(reasons).toContain('actor_not_admin');
    expect(replayRes.state.name).toBe('Official Group');
    expect(replayRes.state.keyVer).toBe(1);
  });

  test('MeshProtocol accepts wire-v2 frames on channel "roster" with DEFAULT_TTL', () => {
    const frame = makeFrame('nonce12345678', 42, 'roster', { gid: 'g1', events: [] });
    expect(frame.ch).toBe('roster');
    expect(frame.ttl).toBe(DEFAULT_TTL);

    const parsed = parseFrame(encodeFrame(frame));
    expect(parsed).not.toBeNull();
    expect(parsed?.ch).toBe('roster');
    expect(parsed?.ttl).toBe(DEFAULT_TTL);
  });
});
