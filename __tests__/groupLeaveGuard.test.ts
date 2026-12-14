
import { Alert } from 'react-native';
import { confirmLeaveGroup } from '@/components/chat/confirmLeaveGroup';
import { leaveGroup } from '@/engines/MeshSession';
import { RosterSyncBridge } from '@/engines/RosterSyncBridge';
import { generateRosterKeyPair } from '@/engines/RosterLog';
import { t } from '@/i18n/translations';

const mockRemove = jest.fn();
const mockClearKey = jest.fn(async () => {});
const mockPurge = jest.fn();
const mockForget = jest.fn();
const mockHydrate = jest.fn(async () => []);
const mockLeader = generateRosterKeyPair();
const mockOther = generateRosterKeyPair();
const mockRoster = new RosterSyncBridge();
const mockGroup = {groupId:'test-group',admins:[22,33]};
jest.mock('@/engines/RosterIdentity', () => ({
  ensureRosterIdentity:async () => mockLeader,
  hydrateRosterLog:(...args:[]) => mockHydrate(...args),
}));
jest.mock('@/engines/RosterSyncBridge', () => ({
  ...jest.requireActual('@/engines/RosterSyncBridge'),
  get rosterSyncBridge() { return mockRoster; },
}));
jest.mock('@/engines/P2PMeshBridge', () => ({p2pMeshController:{isRunning:() => false}}));
jest.mock('@/store/useMeshStore', () => ({useMeshStore:{getState:() => ({
  groups:[mockGroup],activeGroupId:'another-group',peers:{},removeGroupLocal:mockRemove,
})}}));
jest.mock('@/store/useAppStore', () => ({useAppStore:{getState:() => ({profile:{memberId:22}})}}));
jest.mock('@/store/useChatStore', () => ({useChatStore:{getState:() => ({purgeGroupState:mockPurge})}}));
jest.mock('@/store/useMeshLinkStore', () => ({useMeshLinkStore:{getState:() => ({forgetGroupOutbox:mockForget})}}));
jest.mock('@/engines/SecureKeyVault', () => ({secureKeyVault:{clearGroupKey:() => mockClearKey()}}));
jest.mock('react-native', () => ({Alert:{alert:jest.fn()},Platform:{OS:'android'}}));

it('confirms departure, blocks a departed or demoted successor, and permits leave after signed promotion',async () => {
  mockRoster.createGroupRoster(mockGroup.groupId,'QA',{signer:mockLeader});
  const strings=t('en');
  const completed=jest.fn();
  const alert=jest.mocked(Alert.alert);
  confirmLeaveGroup(mockGroup.groupId,strings,completed);
  expect(alert.mock.calls[0]?.[0]).toBe(strings.leaveGroupConfirmTitle);
  expect(alert.mock.calls[0]?.[2]?.[0]?.style).toBe('cancel');
  expect(mockClearKey).not.toHaveBeenCalled();
  expect(await leaveGroup(mockGroup.groupId)).toBe('needs_admin');
  expect(mockForget).not.toHaveBeenCalled();
  expect(mockRemove).not.toHaveBeenCalled();

  mockRoster.createAdminAddEvent(mockGroup.groupId,mockOther.publicKeyHex,{signer:mockLeader});
  mockRoster.createPromoteEvent(mockGroup.groupId,mockOther.publicKeyHex,{signer:mockLeader});
  mockRoster.createDemoteEvent(mockGroup.groupId,mockOther.publicKeyHex,{signer:mockLeader});
  expect(await leaveGroup(mockGroup.groupId)).toBe('needs_admin');
  expect(mockPurge).not.toHaveBeenCalled();

  mockRoster.createPromoteEvent(mockGroup.groupId,mockOther.publicKeyHex,{signer:mockLeader});
  expect(await leaveGroup(mockGroup.groupId)).toBe('left');
  expect(mockClearKey).toHaveBeenCalledTimes(1);
  expect(mockForget).toHaveBeenCalledWith(mockGroup.groupId);
  expect(mockRoster.getRosterState(mockGroup.groupId)?.members[mockLeader.publicKeyHex]).toBeUndefined();
  expect(mockRoster.getRosterState(mockGroup.groupId)?.members[mockOther.publicKeyHex]?.role).toBe('group_leader');
});
