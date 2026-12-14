// @ts-nocheck — array index + fixture typings; logic still exercised by Jest
import {
  KEY_OVERLAP_WINDOW_MS,
  generateRosterKeyPair,
  isKeyVersionAccepted,
  replayRosterLog,
  signRosterEvent,
  verifyRosterEventSignature,
  type RosterEvent,
} from '../src/engines/RosterLog';

describe('RosterLog signed versioned replay & conflict resolution', () => {
  const gid = 'group_makkah_01';
  const adminA = generateRosterKeyPair();
  const adminB = generateRosterKeyPair();
  const pilgrim1 = generateRosterKeyPair();
  const pilgrim2 = generateRosterKeyPair();
  const outsider = generateRosterKeyPair();

  test('valid create, add, promote, demote, rename, photo, leave replay in ver order', () => {
    const e1 = signRosterEvent(
      {
        gid,
        ver: 1,
        type: 'create',
        actor: adminA.publicKeyHex,
        name: 'Al-Noor Caravan',
        role: 'mutawwif',
        ts: 1000,
      },
      adminA.privateKeyHex
    );

    const e2 = signRosterEvent(
      {
        gid,
        ver: 2,
        type: 'add',
        actor: adminA.publicKeyHex,
        subject: pilgrim1.publicKeyHex,
        name: 'Yusuf',
        role: 'pilgrim',
        ts: 2000,
      },
      adminA.privateKeyHex
    );

    const e3 = signRosterEvent(
      {
        gid,
        ver: 3,
        type: 'promote',
        actor: adminA.publicKeyHex,
        subject: pilgrim1.publicKeyHex,
        role: 'group_leader',
        ts: 3000,
      },
      adminA.privateKeyHex
    );

    const e4 = signRosterEvent(
      {
        gid,
        ver: 4,
        type: 'rename',
        actor: pilgrim1.publicKeyHex,
        name: 'Al-Noor Group A',
        ts: 4000,
      },
      pilgrim1.privateKeyHex
    );

    const e5 = signRosterEvent(
      {
        gid,
        ver: 5,
        type: 'photo',
        actor: pilgrim1.publicKeyHex,
        photoHash: 'abc123hash',
        ts: 5000,
      },
      pilgrim1.privateKeyHex
    );

    const e6 = signRosterEvent(
      {
        gid,
        ver: 6,
        type: 'demote',
        actor: adminA.publicKeyHex,
        subject: pilgrim1.publicKeyHex,
        role: 'family_head',
        ts: 6000,
      },
      adminA.privateKeyHex
    );

    const e7 = signRosterEvent(
      {
        gid,
        ver: 7,
        type: 'leave',
        actor: pilgrim1.publicKeyHex,
        ts: 7000,
      },
      pilgrim1.privateKeyHex
    );

    // Feed out of order to verify ver-order sorting
    const state = replayRosterLog(gid, [e7, e3, e1, e5, e2, e6, e4]);

    expect(state.ver).toBe(7);
    expect(state.name).toBe('Al-Noor Group A');
    expect(state.photoHash).toBe('abc123hash');
    expect(state.members[adminA.publicKeyHex]).toBeDefined();
    expect(state.members[pilgrim1.publicKeyHex]).toBeUndefined();
    expect(state.rejectedEvents).toHaveLength(0);
    expect(state.acceptedEvents).toHaveLength(7);
  });

  test('rejects tampered signatures and non-admin mutations', () => {
    const e1 = signRosterEvent(
      {
        gid,
        ver: 1,
        type: 'create',
        actor: adminA.publicKeyHex,
        name: 'Group One',
        role: 'group_leader',
        ts: 1000,
      },
      adminA.privateKeyHex
    );

    const e2 = signRosterEvent(
      {
        gid,
        ver: 2,
        type: 'add',
        actor: adminA.publicKeyHex,
        subject: pilgrim1.publicKeyHex,
        role: 'pilgrim',
        ts: 2000,
      },
      adminA.privateKeyHex
    );

    // Non-admin pilgrim attempts to add outsider
    const unauthorizedAdd = signRosterEvent(
      {
        gid,
        ver: 3,
        type: 'add',
        actor: pilgrim1.publicKeyHex,
        subject: outsider.publicKeyHex,
        role: 'pilgrim',
        ts: 3000,
      },
      pilgrim1.privateKeyHex
    );

    // Tampered payload after admin signature
    const tamperedRename: RosterEvent = {
      ...signRosterEvent(
        {
          gid,
          ver: 4,
          type: 'rename',
          actor: adminA.publicKeyHex,
          name: 'Legit Name',
          ts: 4000,
        },
        adminA.privateKeyHex
      ),
      name: 'Hacked Name',
    };

    expect(verifyRosterEventSignature(tamperedRename)).toBe(false);

    const state = replayRosterLog(gid, [e1, e2, unauthorizedAdd, tamperedRename]);
    expect(state.ver).toBe(2);
    expect(state.members[outsider.publicKeyHex]).toBeUndefined();
    expect(state.name).toBe('Group One');
    expect(state.rejectedEvents.map((r) => r.reason)).toEqual([
      'actor_not_admin',
      'invalid_signature',
    ]);
  });

  test('conflict resolution: equal ver -> remove beats add; lower actor pubkey wins tie and rebases loser to n+2', () => {
    // Ensure deterministic ordering of adminA vs adminB
    const [lowAdmin, highAdmin] =
      adminA.publicKeyHex < adminB.publicKeyHex ? [adminA, adminB] : [adminB, adminA];

    const e1 = signRosterEvent(
      {
        gid,
        ver: 1,
        type: 'create',
        actor: lowAdmin.publicKeyHex,
        name: 'Conflict Test',
        role: 'group_leader',
        ts: 1000,
      },
      lowAdmin.privateKeyHex
    );

    const e2 = signRosterEvent(
      {
        gid,
        ver: 2,
        type: 'add',
        actor: lowAdmin.publicKeyHex,
        subject: highAdmin.publicKeyHex,
        role: 'group_leader',
        ts: 2000,
      },
      lowAdmin.privateKeyHex
    );

    const e3 = signRosterEvent(
      {
        gid,
        ver: 3,
        type: 'add',
        actor: lowAdmin.publicKeyHex,
        subject: pilgrim1.publicKeyHex,
        role: 'pilgrim',
        ts: 3000,
      },
      lowAdmin.privateKeyHex
    );

    // Concurrent ver=4: highAdmin removes pilgrim1, lowAdmin adds pilgrim2
    // Rule: remove beats add on equal ver!
    const concurrentRemove = signRosterEvent(
      {
        gid,
        ver: 4,
        type: 'remove',
        actor: highAdmin.publicKeyHex,
        subject: pilgrim1.publicKeyHex,
        ts: 4000,
      },
      highAdmin.privateKeyHex
    );

    const concurrentAdd = signRosterEvent(
      {
        gid,
        ver: 4,
        type: 'add',
        actor: lowAdmin.publicKeyHex,
        subject: pilgrim2.publicKeyHex,
        role: 'pilgrim',
        ts: 4001,
      },
      lowAdmin.privateKeyHex
    );

    const state = replayRosterLog(
      gid,
      [e1, e2, e3, concurrentAdd, concurrentRemove],
      {
        [lowAdmin.publicKeyHex]: lowAdmin.privateKeyHex,
        [highAdmin.publicKeyHex]: highAdmin.privateKeyHex,
      }
    );

    // remove executed at ver=4, add rebased to ver = 4 + 2 = 6
    expect(state.ver).toBe(6);
    expect(state.members[pilgrim1.publicKeyHex]).toBeUndefined();
    expect(state.members[pilgrim2.publicKeyHex]).toBeDefined();
    expect(state.members[pilgrim2.publicKeyHex].joinedVer).toBe(6);
  });

  test('equal ver tie-breaker: lower actor pubkey wins when types are equal', () => {
    const [lowAdmin, highAdmin] =
      adminA.publicKeyHex < adminB.publicKeyHex ? [adminA, adminB] : [adminB, adminA];

    const e1 = signRosterEvent(
      {
        gid,
        ver: 1,
        type: 'create',
        actor: lowAdmin.publicKeyHex,
        name: 'Init',
        role: 'group_leader',
        ts: 1000,
      },
      lowAdmin.privateKeyHex
    );
    const e2 = signRosterEvent(
      {
        gid,
        ver: 2,
        type: 'add',
        actor: lowAdmin.publicKeyHex,
        subject: highAdmin.publicKeyHex,
        role: 'group_leader',
        ts: 2000,
      },
      lowAdmin.privateKeyHex
    );

    const highRename = signRosterEvent(
      {
        gid,
        ver: 3,
        type: 'rename',
        actor: highAdmin.publicKeyHex,
        name: 'High Admin Name',
        ts: 3000,
      },
      highAdmin.privateKeyHex
    );
    const lowRename = signRosterEvent(
      {
        gid,
        ver: 3,
        type: 'rename',
        actor: lowAdmin.publicKeyHex,
        name: 'Low Admin Name',
        ts: 3001,
      },
      lowAdmin.privateKeyHex
    );

    const state = replayRosterLog(gid, [e1, e2, highRename, lowRename], {
      [lowAdmin.publicKeyHex]: lowAdmin.privateKeyHex,
      [highAdmin.publicKeyHex]: highAdmin.privateKeyHex,
    });

    // lowAdmin wins ver=3; highAdmin rebased to ver=5 so final name is highAdmin's rebased event
    expect(state.ver).toBe(5);
    expect(state.acceptedEvents.map((e) => e.ver)).toEqual([1, 2, 3, 5]);
    expect(state.acceptedEvents[2].actor).toBe(lowAdmin.publicKeyHex);
    expect(state.acceptedEvents[3].actor).toBe(highAdmin.publicKeyHex);
  });

  test('key rotation enforces 10-minute overlap window for previous keyVer', () => {
    const e1 = signRosterEvent(
      {
        gid,
        ver: 1,
        type: 'create',
        actor: adminA.publicKeyHex,
        name: 'Key Rotation Group',
        role: 'mutawwif',
        keyVer: 1,
        ts: 10_000,
      },
      adminA.privateKeyHex
    );

    const rotateTs = 100_000;
    const e2 = signRosterEvent(
      {
        gid,
        ver: 2,
        type: 'rotate',
        actor: adminA.publicKeyHex,
        keyVer: 2,
        sealedKeys: { [adminA.publicKeyHex]: 'sealed_blob_v2' },
        ts: rotateTs,
      },
      adminA.privateKeyHex
    );

    const state = replayRosterLog(gid, [e1, e2]);
    expect(state.keyVer).toBe(2);

    // At 5 minutes after rotation -> both keyVer 1 and 2 accepted
    expect(isKeyVersionAccepted(state, 2, rotateTs + 5 * 60 * 1000)).toBe(true);
    expect(isKeyVersionAccepted(state, 1, rotateTs + 5 * 60 * 1000)).toBe(true);

    // At exact 10-minute boundary -> still accepted
    expect(isKeyVersionAccepted(state, 1, rotateTs + KEY_OVERLAP_WINDOW_MS)).toBe(true);

    // 1 ms past 10-minute overlap -> old keyVer 1 rejected, new keyVer 2 accepted
    expect(isKeyVersionAccepted(state, 1, rotateTs + KEY_OVERLAP_WINDOW_MS + 1)).toBe(false);
    expect(isKeyVersionAccepted(state, 2, rotateTs + KEY_OVERLAP_WINDOW_MS + 1)).toBe(true);
  });
});
