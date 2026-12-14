import { setMemberAdmin } from '@/engines/GroupAdminActions';
import { generateRosterKeyPair } from '@/engines/RosterLog';
import { RosterSyncBridge, rosterSyncBridge } from '@/engines/RosterSyncBridge';
import { ensureRosterIdentity } from '@/engines/RosterIdentity';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';

jest.mock('@/engines/RosterIdentity', () => ({ ensureRosterIdentity: jest.fn() }));
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { broadcastRosterEvents: jest.fn() } }));
jest.mock('@/store/useMeshStore', () => ({ useMeshStore: { getState: jest.fn() } }));
jest.mock('@/store/useMeshLinkStore', () => ({ useMeshLinkStore: { getState: jest.fn() } }));

const admin = generateRosterKeyPair();
const peer = generateRosterKeyPair();
let seq = 0;
function setup() {
  const groupId = 'group-admin-action-' + ++seq;
  const setGroupAdmin = jest.fn().mockReturnValue(true);
  const group = { groupId, admins: [1] };
  const link = { outboxGroupId: groupId, members: { 2: { rpk: peer.publicKeyHex } } };
  (useMeshStore.getState as jest.Mock).mockReturnValue({ activeGroupId: groupId, groups: [group], setGroupAdmin });
  (useMeshLinkStore.getState as jest.Mock).mockReturnValue(link);
  jest.mocked(ensureRosterIdentity).mockResolvedValue(admin);
  jest.mocked(p2pMeshController.broadcastRosterEvents).mockResolvedValue(0);
  const { event } = rosterSyncBridge.createGroupRoster(groupId, 'Test group', { signer: admin });
  return { groupId, setGroupAdmin, link, create: event };
}
beforeEach(() => jest.clearAllMocks());

test('an offline add and promotion replay together on another phone; no implicit leave is signed', async () => {
  const { groupId, setGroupAdmin, create } = setup();
  await expect(setMemberAdmin(groupId, 2, 1, true)).resolves.toBe(true);
  expect(setGroupAdmin).toHaveBeenCalledWith(groupId, 2, true);
  const [, events] = jest.mocked(p2pMeshController.broadcastRosterEvents).mock.calls[0]!;
  expect(events.map((e) => e.type)).toEqual(['add', 'promote']);
  const receiver = new RosterSyncBridge();
  receiver.ingestEvents(groupId, [create]);
  const replay = receiver.ingestEvents(groupId, events);
  expect(replay.state.rejectedEvents).toHaveLength(0);
  expect(replay.state.members[peer.publicKeyHex]?.role).toBe('group_leader');
  expect(replay.state.members[admin.publicKeyHex]?.role).toBe('group_leader');
});

test('missing signer, inactive peer binding and unauthorized signer cannot project admin authority', async () => {
  const { groupId, link, setGroupAdmin } = setup();
  jest.mocked(ensureRosterIdentity).mockRejectedValueOnce(new Error('identity unavailable'));
  await expect(setMemberAdmin(groupId, 2, 1, true)).resolves.toBe(false);
  link.outboxGroupId = 'other-group';
  await expect(setMemberAdmin(groupId, 2, 1, true)).resolves.toBe(false);
  link.outboxGroupId = groupId;
  jest.mocked(ensureRosterIdentity).mockResolvedValueOnce(peer);
  await expect(setMemberAdmin(groupId, 2, 1, true)).resolves.toBe(false);
  expect(setGroupAdmin).not.toHaveBeenCalled();
  expect(p2pMeshController.broadcastRosterEvents).not.toHaveBeenCalled();
});

test('a forged or rejected mutation cannot update the numeric admin list even when historical events passed', async () => {
  const { groupId, setGroupAdmin } = setup();
  rosterSyncBridge.createAdminAddEvent(groupId, peer.publicKeyHex, { signer: admin });
  jest.mocked(ensureRosterIdentity).mockResolvedValueOnce({ publicKeyHex: admin.publicKeyHex, privateKeyHex: peer.privateKeyHex });
  await expect(setMemberAdmin(groupId, 2, 1, true)).resolves.toBe(false);
  expect(rosterSyncBridge.getRosterState(groupId)?.members[peer.publicKeyHex]?.role).toBe('pilgrim');
  expect(setGroupAdmin).not.toHaveBeenCalled();
  expect(p2pMeshController.broadcastRosterEvents).not.toHaveBeenCalled();
});

test('ordinary demotion preserves the last signed administrator', async () => {
  const { groupId, setGroupAdmin } = setup();
  await expect(setMemberAdmin(groupId, 1, 1, false)).resolves.toBe(false);
  expect(setGroupAdmin).not.toHaveBeenCalled();
  expect(rosterSyncBridge.getRosterState(groupId)?.members[admin.publicKeyHex]?.role).toBe('group_leader');
});

test('a cached peer entry cannot silently re-add a member who signed a leave', async () => {
  const { groupId, setGroupAdmin } = setup();
  rosterSyncBridge.createAdminAddEvent(groupId, peer.publicKeyHex, { signer: admin });
  rosterSyncBridge.createLeaveEvent(groupId, { signer: peer });
  await expect(setMemberAdmin(groupId, 2, 1, true)).resolves.toBe(false);
  expect(rosterSyncBridge.getRosterState(groupId)?.members[peer.publicKeyHex]).toBeUndefined();
  expect(setGroupAdmin).not.toHaveBeenCalled();
});
