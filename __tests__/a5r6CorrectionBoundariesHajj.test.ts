/**
 * A5 r6 correction round (Hajj), 2026-12-08: SIGN-01 / SIGN-03 authorization boundaries (Codex second independent
 * review). A group action obtains its roster signer, signs, and then awaits (roster persistence, transport, a radio
 * broadcast). A restore reservation, transaction or recovery that happens during that await withdraws the authority
 * under which the action started. The continuation must not
 *   - persist the roster log (durable mutation),
 *   - hand the roster frame to transport (outgoing queue / native handoff),
 *   - remove the group, its key, outbox or chat state (leave), report an admin change as done, or
 *   - write a rotated group key / group record (group-key edit; also when the roster send was refused).
 * The real IdentityRestoreJournal drives the fence (reserveIdentityRestore); stores, the radio and the roster signer
 * provider are mocked. Labels: SIMULATED (Jest). Receiving-peer authorization is covered by the decision suite's replay
 * (a5r6DecisionRosterSignerHajj) and is not repeated here.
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
const mockGroups = [{ groupId: 'g-leave', admins: [22, 33] }, { groupId: 'g-admin', admins: [22] }, { groupId: 'g-rot', admins: [22] }, { groupId: 'g-norost', admins: [22] }];
let mockActive = 'g-leave';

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

/** A broadcast that waits until the test releases it (the await of a slow radio / persistence step). */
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

/** A restore reservation taken and released (canceled) while the action is suspended: its authority is withdrawn. */
async function restoreDuring() {
  const journal = require('@/engines/IdentityRestoreJournal') as typeof import('@/engines/IdentityRestoreJournal');
  const release = await journal.reserveIdentityRestore();
  release();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockBroadcast = jest.fn(async () => 0);
  mockEnsure.mockImplementation(async () => mockLeader);
});

describe('CR-5 leave (SIGN-06): a leave suspended across a restore does not purge the group', () => {
  beforeAll(() => {
    mockRoster.createGroupRoster('g-leave', 'L', { signer: mockLeader });
    mockRoster.createAdminAddEvent('g-leave', mockOther.publicKeyHex, { signer: mockLeader });
    mockRoster.createPromoteEvent('g-leave', mockOther.publicKeyHex, { signer: mockLeader });
  });

  it('CR-5a restore during the leave broadcast: unavailable, nothing removed (group, key, outbox, chat)', async () => {
    const { leaveGroup } = require('@/engines/MeshSession') as typeof import('@/engines/MeshSession');
    mockActive = 'g-leave';
    const b = suspendedBroadcast();
    mockBroadcast = b.fn;
    const leaving = leaveGroup('g-leave');
    for (let i = 0; i < 20 && b.calls.length === 0; i++) await Promise.resolve();
    expect(b.calls.length).toBe(1);
    await restoreDuring();
    b.release();
    const result = await leaving;
    console.log(`CR-5a leave suspended across restore: result=${result} removed=${mockRemove.mock.calls.length} keyCleared=${mockClearKey.mock.calls.length} outboxForgot=${mockForget.mock.calls.length} chatPurged=${mockPurge.mock.calls.length}`);
    expect(result).toBe('unavailable');
    expect(mockRemove).not.toHaveBeenCalled();
    expect(mockClearKey).not.toHaveBeenCalled();
    expect(mockForget).not.toHaveBeenCalled();
    expect(mockPurge).not.toHaveBeenCalled();
  });
});

describe('CR-5 admin role change (SIGN-05): authority withdrawn during the broadcast is reported as not done', () => {
  beforeAll(() => {
    mockRoster.createGroupRoster('g-admin', 'A', { signer: mockLeader });
  });

  it('CR-5b restore during the roster broadcast: setMemberAdmin false; the broadcast was handed a fence that is now closed', async () => {
    const { setMemberAdmin } = require('@/engines/GroupAdminActions') as typeof import('@/engines/GroupAdminActions');
    mockActive = 'g-admin';
    const b = suspendedBroadcast();
    mockBroadcast = b.fn;
    const changing = setMemberAdmin('g-admin', 2, 22, true);
    for (let i = 0; i < 20 && b.calls.length === 0; i++) await Promise.resolve();
    expect(b.calls.length).toBe(1);
    const fence = b.calls[0]![2] as (() => boolean) | undefined;
    const openBefore = typeof fence === 'function' ? fence() : 'NO_FENCE';
    await restoreDuring();
    const openAfter = typeof fence === 'function' ? fence() : 'NO_FENCE';
    b.release();
    const result = await changing;
    console.log(`CR-5b admin change suspended across restore: result=${result} fence before=${openBefore} after=${openAfter}`);
    expect(openBefore).toBe(true);
    expect(openAfter).toBe(false);
    expect(result).toBe(false);
  });
});

describe('CR-5 group-key edit (SIGN-03): no rotated key is written without the signed roster rotation or across a restore', () => {
  beforeAll(() => {
    mockRoster.createGroupRoster('g-rot', 'R', { signer: mockLeader });
  });

  it('CR-5c roster signer refused: the key edit does not proceed (no key / record written)', async () => {
    const actions = require('@/engines/GroupAdminActions') as any;
    expect(typeof actions.rotateGroupKeyAuthorized).toBe('function');
    mockEnsure.mockImplementation(async () => { throw new Error('ROSTER_SIGNER_UNAVAILABLE: identity restore pending'); });
    const apply = jest.fn(async () => undefined);
    const ok = await actions.rotateGroupKeyAuthorized('g-rot', apply);
    console.log(`CR-5c rotate with refused signer: ok=${ok} applied=${apply.mock.calls.length}`);
    expect(ok).toBe(false);
    expect(apply).not.toHaveBeenCalled();
  });

  it('CR-5d restore during the rotation broadcast: the key edit does not proceed', async () => {
    const actions = require('@/engines/GroupAdminActions') as any;
    expect(typeof actions.rotateGroupKeyAuthorized).toBe('function');
    const b = suspendedBroadcast();
    mockBroadcast = b.fn;
    const apply = jest.fn(async () => undefined);
    const rotating = actions.rotateGroupKeyAuthorized('g-rot', apply);
    for (let i = 0; i < 20 && b.calls.length === 0; i++) await Promise.resolve();
    expect(b.calls.length).toBe(1);
    await restoreDuring();
    b.release();
    const ok = await rotating;
    console.log(`CR-5d rotate suspended across restore: ok=${ok} applied=${apply.mock.calls.length}`);
    expect(ok).toBe(false);
    expect(apply).not.toHaveBeenCalled();
  });

  it('CR-5e controls: an authorized rotation signs, broadcasts once and applies once; a group without a roster keeps its earlier behaviour', async () => {
    const actions = require('@/engines/GroupAdminActions') as any;
    expect(typeof actions.rotateGroupKeyAuthorized).toBe('function');
    const apply = jest.fn(async () => undefined);
    expect(await actions.rotateGroupKeyAuthorized('g-rot', apply)).toBe(true);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(mockBroadcast).toHaveBeenCalledTimes(1);
    const [gid, events] = mockBroadcast.mock.calls[0]!;
    expect(gid).toBe('g-rot');
    expect((events as any[]).map((e) => e.type)).toEqual(['rotate']);
    const apply2 = jest.fn(async () => undefined);
    expect(await actions.rotateGroupKeyAuthorized('g-norost', apply2)).toBe(true);
    expect(apply2).toHaveBeenCalledTimes(1);
  });
});

describe('CR-5 roster broadcast boundary (P2PMeshBridge): persistence and transport honour the fence', () => {
  it('CR-5f closed fence: nothing persisted or transmitted (throws ROSTER_SIGNER_STALE); fence closing during persistence stops transport; open fence sends', async () => {
    const { P2PMeshController } = jest.requireActual('@/engines/P2PMeshBridge') as typeof import('@/engines/P2PMeshBridge');
    const rosterId = jest.requireMock('@/engines/RosterIdentity') as any;
    const persisted: string[] = [];
    let onPersist: () => void = () => undefined;
    rosterId.persistRosterLog = async (gid: string) => { persisted.push(gid); onPersist(); };
    const sent: unknown[][] = [];
    const fake: any = { transmit: async (...a: unknown[]) => { sent.push(a); return 1; } };
    const call = (fence?: () => boolean) =>
      (P2PMeshController.prototype.broadcastRosterEvents as any).call(fake, 'g', [{ type: 'x' }], fence);
    const closed = await call(() => false).then(() => 'resolved', (e: Error) => String(e?.message ?? e));
    const closedState = { persisted: persisted.length, sent: sent.length };
    let open = true;
    onPersist = () => { open = false; };
    const mid = await call(() => open).then(() => 'resolved', (e: Error) => String(e?.message ?? e));
    const midState = { persisted: persisted.length, sent: sent.length };
    onPersist = () => undefined;
    const ok = await call(() => true);
    console.log(`CR-5f broadcast fence: closed=${closed.slice(0, 40)} ${JSON.stringify(closedState)} closing-during-persist=${mid.slice(0, 40)} ${JSON.stringify(midState)} open=${ok} sent=${sent.length}`);
    expect(closed).toMatch(/ROSTER_SIGNER_STALE/);
    expect(closedState).toEqual({ persisted: 0, sent: 0 });
    expect(mid).toMatch(/ROSTER_SIGNER_STALE/);
    expect(midState).toEqual({ persisted: 1, sent: 0 });
    expect(ok).toBe(1);
    expect(sent.length).toBe(1);
    // The fence travels to the final transport step (checked again after sealing, right before the radio handoff).
    expect(typeof sent[0]![3]).toBe('function');
    // Historical replay (no fence) is unchanged.
    await expect(call(undefined)).resolves.toBe(1);
  });
});
