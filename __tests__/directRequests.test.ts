import type { ProfileQrClaims } from '@/engines/ProfileIdentity';
import {
  incomingDirectRequests,
  useFriendsStore,
} from '@/store/useFriendsStore';

function claims(userId: string, name: string, memberId = 42): ProfileQrClaims {
  return {
    v: 1,
    userId,
    memberId,
    name,
    role: 'pilgrim',
    ed25519Pk: 'ab'.repeat(32),
    ts: 1,
  };
}

describe('direct chat requests (accept / reject / session block)', () => {
  beforeEach(() => {
    useFriendsStore.setState({
      friends: [],
      requests: [],
      blocked: [],
      sessionBlocked: {},
    });
  });

  it('lists only incoming, unexpired requests', () => {
    const now = 10_000;
    const listed = incomingDirectRequests(
      [
        { id: 'in_1', direction: 'incoming', userId: 'HUR-AAAA', memberId: 1, displayName: 'A', role: 'pilgrim', ed25519PublicKeyHex: 'aa', createdAtMs: now, expiresAtMs: now + 1000, deliveredOverMesh: true },
        { id: 'out_1', direction: 'outgoing', userId: 'HUR-BBBB', memberId: 2, displayName: 'B', role: 'pilgrim', ed25519PublicKeyHex: 'bb', createdAtMs: now, expiresAtMs: now + 1000, deliveredOverMesh: true },
        { id: 'in_old', direction: 'incoming', userId: 'HUR-CCCC', memberId: 3, displayName: 'C', role: 'pilgrim', ed25519PublicKeyHex: 'cc', createdAtMs: now - 10, expiresAtMs: now, deliveredOverMesh: true },
      ],
      now,
    );
    expect(listed.map((r) => r.id)).toEqual(['in_1']);
  });

  it('accepts an incoming request into the friends list', () => {
    const now = 5_000;
    expect(useFriendsStore.getState().receiveIncomingRequest(claims('HUR-AAAA', 'Aisha', 7), now)).toBe(true);
    expect(incomingDirectRequests(useFriendsStore.getState().requests, now)).toHaveLength(1);
    const friend = useFriendsStore.getState().acceptRequest('HUR-AAAA', now + 10);
    expect(friend?.displayName).toBe('Aisha');
    expect(useFriendsStore.getState().friends).toHaveLength(1);
    expect(incomingDirectRequests(useFriendsStore.getState().requests, now + 10)).toHaveLength(0);
  });

  it('rejectForSession drops the request and blocks that peer until restart', () => {
    const now = 5_000;
    const c = claims('HUR-BBBB', 'Bilal', 8);
    expect(useFriendsStore.getState().receiveIncomingRequest(c, now)).toBe(true);
    useFriendsStore.getState().rejectForSession('HUR-BBBB');
    expect(useFriendsStore.getState().requests).toHaveLength(0);
    expect(useFriendsStore.getState().isSessionBlocked('HUR-BBBB')).toBe(true);
    // A later request from the same peer is silently dropped this session.
    expect(useFriendsStore.getState().receiveIncomingRequest(c, now + 1000)).toBe(false);
    expect(useFriendsStore.getState().requests).toHaveLength(0);
    // Persistent block list is unchanged (this is session-only).
    expect(useFriendsStore.getState().blocked).toHaveLength(0);
    // Restart clears the session block (not persisted).
    useFriendsStore.setState({ sessionBlocked: {} });
    expect(useFriendsStore.getState().isSessionBlocked('HUR-BBBB')).toBe(false);
    expect(useFriendsStore.getState().receiveIncomingRequest(c, now + 2000)).toBe(true);
  });
});
