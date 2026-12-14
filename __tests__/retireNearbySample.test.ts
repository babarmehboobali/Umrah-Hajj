import { useFriendChatStore } from '../src/features/nearby/useFriendChatStore';
import { usePeopleNearbyStore } from '../src/features/nearby/usePeopleNearbyStore';

const sample = (id:number, lastSeen:number) => ({senderKey:`m${id}`, nick:'Same display name', lastSeen, hops:1, app:'rm' as const});

it('retires a cached friend row after verified rotation and permits fresh observations of a reused id', () => {
  const id = 431;
  const now = Date.now();
  usePeopleNearbyStore.setState({people:{m431:sample(id,now),m999:sample(999,now)}});
  useFriendChatStore.getState().noteNearbyUser(id,'profile-a',now,'link-a');
  useFriendChatStore.getState().noteNearbyUser(432,'profile-a',now+1,'link-b');
  expect(usePeopleNearbyStore.getState().people.m431).toBeUndefined();
  expect(usePeopleNearbyStore.getState().people.m999).toMatchObject({senderKey:'m999'});
  expect(useFriendChatStore.getState().nearbyToUser[id]).toBeUndefined();
  usePeopleNearbyStore.getState().notePerson(sample(id,now+2));
  expect(usePeopleNearbyStore.getState().people.m431?.lastSeen).toBe(now+2);
  expect(useFriendChatStore.getState().nearbyToUser[id]).toBeUndefined();
});

it('retains a new anonymous sample when retiring an older authenticated observation', () => {
  const now = Date.now();
  usePeopleNearbyStore.setState({people:{m433:sample(433,now+5)}});
  useFriendChatStore.getState().noteNearbyUser(433,'profile-b',now,'old-link');
  useFriendChatStore.getState().noteNearbyUser(434,'profile-b',now+10,'new-link');
  expect(usePeopleNearbyStore.getState().people.m433?.lastSeen).toBe(now+5);
  expect(useFriendChatStore.getState().nearbyToUser[433]).toBeUndefined();
});
