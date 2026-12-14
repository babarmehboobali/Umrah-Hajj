/**
 * A5 r6 final correction (Hajj), 2026-12-08 — owner decision items 3 and 4 at the group-administration boundary.
 *
 *  S2 (item 4, AUTH-02): an admin role change suspended across a restore must not leave a persistent local projection
 *     (useMeshStore admins) under the withdrawn authority. Before: the projection was written before the broadcast await.
 *  G5 (item 3, GROUP-01): a group restored from a backup that is still awaiting authenticated evidence grants no admin
 *     action and no roster signature: setMemberAdmin, key rotation and a signed leave are refused (nothing changes).
 *
 * The real IdentityRestoreJournal drives the fence; stores, the radio and the roster signer provider are mocked (as in
 * a5r6CorrectionBoundariesHajj). Labels: SIMULATED (Jest).
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { RosterSyncBridge } from '@/engines/RosterSyncBridge';
import { generateRosterKeyPair } from '@/engines/RosterLog';

const mockLeader = generateRosterKeyPair();
const mockOther = generateRosterKeyPair();
const mockRoster = new RosterSyncBridge();
const mockRemove = jest.fn();
const mockClearKey = jest.fn(async () => {});
const mockPurge = jest.fn();
const mockForget = jest.fn();
const mockSetGroupAdmin = jest.fn(() => true);
const mockEnsure = jest.fn(async () => mockLeader);
let mockBroadcast: jest.Mock = jest.fn(async () => 0);
const pending = { state: 'pending', restoredAtMs: Date.now() - 1000 };
const mockGroups: any[] = [
  { groupId: 'g-s2', admins: [22] },
  { groupId: 'g-s2r', admins: [22] },
  { groupId: 'g-ctl', admins: [22] },
  { groupId: 'g-p-admin', admins: [22], restoreVerification: pending },
  { groupId: 'g-p-rot', admins: [22], restoreVerification: pending },
  { groupId: 'g-p-leave', admins: [22, 33], restoreVerification: pending },
];
let mockActive = 'g-s2';

jest.mock('@/engines/RosterIdentity', () => ({
  ensureRosterIdentity: () => mockEnsure(),
  hydrateRosterLog: async () => [],
  persistRosterLog: async () => undefined,
}));
jest.mock('@/engines/RosterSyncBridge', () => ({
  ...jest.requireActual('@/engines/RosterSyncBridge'),
  get rosterSyncBridge() { return mockRoster; },
}));
jest.mock('@/engines/P2PMeshBridge', () => ({
  p2pMeshController: { isRunning: () => false, stop: () => undefined, broadcastRosterEvents: (...a: unknown[]) => mockBroadcast(...a) },
}));
jest.mock('@/store/useMeshStore', () => ({ useMeshStore: { getState: () => ({
  groups: mockGroups, activeGroupId: mockActive, peers: {}, removeGroupLocal: mockRemove, setGroupAdmin: mockSetGroupAdmin, setMeshActive: () => undefined,
}) } }));
jest.mock('@/store/useAppStore', () => ({ useAppStore: { getState: () => ({ profile: { memberId: 22 }, setRadarArmed: () => undefined }) } }));
jest.mock('@/store/useChatStore', () => ({ useChatStore: { getState: () => ({ purgeGroupState: mockPurge }) } }));
jest.mock('@/store/useMeshLinkStore', () => ({ useMeshLinkStore: { getState: () => ({
  forgetGroupOutbox: mockForget, switchOutboxGroup: () => undefined, outboxGroupId: mockActive, members: { 2: { rpk: mockOther.publicKeyHex } },
}) } }));
jest.mock('@/engines/SecureKeyVault', () => ({ secureKeyVault: { clearGroupKey: () => mockClearKey() } }));

function suspendedBroadcast() {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const calls: unknown[][] = [];
  const fn = jest.fn(async (...a: unknown[]) => {
    calls.push(a);
    await gate;
    return 1;
  });
  return { fn, calls, release };
}

async function restoreDuring() {
  const journal = require('@/engines/IdentityRestoreJournal') as typeof import('@/engines/IdentityRestoreJournal');
  const release = await journal.reserveIdentityRestore();
  release();
}

beforeAll(() => {
  for (const g of mockGroups) mockRoster.createGroupRoster(g.groupId, g.groupId, { signer: mockLeader });
  mockRoster.createAdminAddEvent('g-p-leave', mockOther.publicKeyHex, { signer: mockLeader });
  mockRoster.createPromoteEvent('g-p-leave', mockOther.publicKeyHex, { signer: mockLeader });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockBroadcast = jest.fn(async () => 0);
  mockEnsure.mockImplementation(async () => mockLeader);
});

describe('G5 (item 3) a restored group awaiting evidence grants no admin action or roster signature', () => {
  it('G5a setMemberAdmin is refused: no roster event, no broadcast, no projection', async () => {
    const { setMemberAdmin } = require('@/engines/GroupAdminActions') as typeof import('@/engines/GroupAdminActions');
    mockActive = 'g-p-admin';
    const before = mockRoster.getEventLog('g-p-admin').length;
    expect(before).toBeGreaterThan(0);
    const ok = await setMemberAdmin('g-p-admin', 2, 22, true);
    console.log(`G5a admin change in inactive restored group: ok=${ok} events=${before}->${mockRoster.getEventLog('g-p-admin').length} broadcasts=${mockBroadcast.mock.calls.length}`);
    expect(ok).toBe(false);
    expect(mockRoster.getEventLog('g-p-admin').length).toBe(before);
    expect(mockBroadcast).not.toHaveBeenCalled();
    expect(mockSetGroupAdmin).not.toHaveBeenCalled();
  });

  it('G5b key rotation is refused: no rotate event, nothing applied', async () => {
    const { rotateGroupKeyAuthorized } = require('@/engines/GroupAdminActions') as any;
    const before = mockRoster.getEventLog('g-p-rot').length;
    expect(before).toBeGreaterThan(0);
    const apply = jest.fn(async () => undefined);
    const ok = await rotateGroupKeyAuthorized('g-p-rot', apply);
    console.log(`G5b rotation in inactive restored group: ok=${ok} applied=${apply.mock.calls.length} events=${before}->${mockRoster.getEventLog('g-p-rot').length}`);
    expect(ok).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    expect(mockRoster.getEventLog('g-p-rot').length).toBe(before);
  });

  it('G5c a signed leave is refused (unavailable): nothing signed, nothing removed (group, key, outbox, chat kept)', async () => {
    const { leaveGroup } = require('@/engines/MeshSession') as typeof import('@/engines/MeshSession');
    mockActive = 'g-p-leave';
    const before = mockRoster.getEventLog('g-p-leave').length;
    expect(before).toBe(3);
    const r = await leaveGroup('g-p-leave');
    console.log(`G5c leave of inactive restored group: result=${r} events=${before}->${mockRoster.getEventLog('g-p-leave').length} removed=${mockRemove.mock.calls.length}`);
    expect(r).toBe('unavailable');
    expect(mockRoster.getEventLog('g-p-leave').length).toBe(before);
    expect(mockRemove).not.toHaveBeenCalled();
    expect(mockClearKey).not.toHaveBeenCalled();
    expect(mockForget).not.toHaveBeenCalled();
    expect(mockPurge).not.toHaveBeenCalled();
  });
});

describe('S2 (item 4) admin role change suspended across a restore', () => {
  it('S2 the local admin projection is not written under a withdrawn authority', async () => {
    const { setMemberAdmin } = require('@/engines/GroupAdminActions') as typeof import('@/engines/GroupAdminActions');
    mockActive = 'g-s2';
    const b = suspendedBroadcast();
    mockBroadcast = b.fn;
    const changing = setMemberAdmin('g-s2', 2, 22, true);
    for (let i = 0; i < 30 && b.calls.length === 0; i++) await Promise.resolve();
    expect(b.calls.length).toBe(1);
    const projectedBeforeRestore = mockSetGroupAdmin.mock.calls.length;
    await restoreDuring();
    b.release();
    const result = await changing;
    console.log(`S2 admin change suspended across restore: result=${result} projectionWritesBeforeRestore=${projectedBeforeRestore} projectionWritesTotal=${mockSetGroupAdmin.mock.calls.length}`);
    expect(result).toBe(false);
    expect(mockSetGroupAdmin).not.toHaveBeenCalled();
  });

  it('S2r suspended across a restore recovery (the restore generation moves): no projection; the signed events leave the live log', async () => {
    const { setMemberAdmin } = require('@/engines/GroupAdminActions') as typeof import('@/engines/GroupAdminActions');
    const journal = require('@/engines/IdentityRestoreJournal') as typeof import('@/engines/IdentityRestoreJournal');
    mockActive = 'g-s2r';
    mockRoster.confirmPersisted('g-s2r', mockRoster.getEventLog('g-s2r')); // its create event is durable (as createGroup persists it)
    const b = suspendedBroadcast();
    mockBroadcast = b.fn;
    const changing = setMemberAdmin('g-s2r', 2, 22, true);
    for (let i = 0; i < 30 && b.calls.length === 0; i++) await Promise.resolve();
    expect(b.calls.length).toBe(1);
    const liveBefore = mockRoster.getEventLog('g-s2r').map((e) => e.type);
    expect(await journal.recoverPendingIdentityRestore()).toBe('none');
    b.release();
    const result = await changing;
    const liveAfter = mockRoster.getEventLog('g-s2r').map((e) => e.type);
    console.log(`S2r admin change across a recovery: result=${result} projectionWrites=${mockSetGroupAdmin.mock.calls.length} live=${liveBefore.join(',')} -> ${liveAfter.join(',')} quarantined=${mockRoster.quarantinedOwnEvents?.().filter((q) => q.gid === 'g-s2r').length}`);
    expect(result).toBe(false);
    expect(mockSetGroupAdmin).not.toHaveBeenCalled();
    expect(liveBefore).toEqual(['create', 'add', 'promote']);
    expect(liveAfter).toEqual(['create']);
  });

  it('S2 control: an authorized change broadcasts once and then writes the projection once', async () => {
    const { setMemberAdmin } = require('@/engines/GroupAdminActions') as typeof import('@/engines/GroupAdminActions');
    mockActive = 'g-ctl';
    mockRoster.createGroupRoster('g-ctl', 'g-ctl', { signer: mockLeader });
    const ok = await setMemberAdmin('g-ctl', 2, 22, true);
    console.log(`S2 control: ok=${ok} broadcasts=${mockBroadcast.mock.calls.length} projectionWrites=${mockSetGroupAdmin.mock.calls.length}`);
    expect(ok).toBe(true);
    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    expect(mockSetGroupAdmin).toHaveBeenCalledTimes(1);
  });
});
