/**
 * §99 step 3, A23 (U041): a kept "verified" state per friend. "Mark as verified" on the safety-number card stores
 * verified = true together with the ed25519 key that was compared. The state counts only while that key is still the
 * friend's key, so any identity change (U042, later) reads as unverified without a migration. Local only; never sent.
 */
import * as fs from 'fs';
import * as path from 'path';
import { useFriendsStore, isFriendVerified, type FriendContact } from '@/store/useFriendsStore';
import { step3Strings } from '@/i18n/step3Strings';

const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const friend = (over: Partial<FriendContact> = {}): FriendContact => ({
  userId: 'u-1', memberId: 7, displayName: 'Bilal', role: 'pilgrim' as FriendContact['role'], ed25519PublicKeyHex: KEY_A, addedAtMs: 1, ...over,
});

beforeEach(() => useFriendsStore.setState({ friends: [friend()], requests: [], blocked: [] } as never));

describe('A23: verified friend state', () => {
  it('a new friend is not verified', () => {
    expect(isFriendVerified(useFriendsStore.getState().friends[0])).toBe(false);
  });

  it('mark as verified keeps the compared key; clear removes it', () => {
    expect(useFriendsStore.getState().markFriendVerified('u-1', KEY_A, 1234)).toBe(true);
    const f = useFriendsStore.getState().friends[0]!;
    expect(f).toMatchObject({ verified: true, verifiedEd25519Hex: KEY_A, verifiedAtMs: 1234 });
    expect(isFriendVerified(f)).toBe(true);
    useFriendsStore.getState().clearFriendVerified('u-1');
    const g = useFriendsStore.getState().friends[0]!;
    expect(isFriendVerified(g)).toBe(false);
    expect(g.verified).toBeUndefined();
    expect(g.verifiedEd25519Hex).toBeUndefined();
  });

  it('refuses a key that is not the friend\'s current key, and an unknown friend', () => {
    expect(useFriendsStore.getState().markFriendVerified('u-1', KEY_B)).toBe(false);
    expect(useFriendsStore.getState().markFriendVerified('u-404', KEY_A)).toBe(false);
    expect(isFriendVerified(useFriendsStore.getState().friends[0])).toBe(false);
  });

  it('the state reads as unverified once the friend\'s identity key differs from the verified one', () => {
    expect(isFriendVerified(friend({ verified: true, verifiedEd25519Hex: KEY_A, ed25519PublicKeyHex: KEY_B }))).toBe(false);
    expect(isFriendVerified(friend({ verified: true, verifiedEd25519Hex: KEY_A.toUpperCase() }))).toBe(true);
    expect(isFriendVerified(friend({ verified: true }))).toBe(false);
    expect(isFriendVerified(undefined)).toBe(false);
  });

  it('an x25519 / member-id refresh with the same signing key keeps the verified state', () => {
    useFriendsStore.getState().markFriendVerified('u-1', KEY_A);
    useFriendsStore.getState().refreshFriendFromClaims({ userId: 'u-1', ed25519Pk: KEY_A, x25519Pk: 'x'.repeat(44), memberId: 9 });
    expect(isFriendVerified(useFriendsStore.getState().friends[0])).toBe(true);
  });

  it('the safety-number card offers Mark as verified / Verified for friends', () => {
    const src = fs.readFileSync(path.join(__dirname, '../app/(modals)/person-profile.tsx'), 'utf8');
    expect(src).toMatch(/markFriendVerified\(friend\.userId, friend\.ed25519PublicKeyHex/);
    expect(src).toMatch(/isFriendVerified\(friend\)/);
    expect(src).toMatch(/testID="profile-mark-verified"/);
    for (const l of ['en', 'ar', 'ur']) {
      const s = step3Strings(l);
      for (const k of ['markVerified', 'verifiedBadge', 'clearVerified', 'verifyConfirm'] as const) expect(s[k].trim().length).toBeGreaterThan(0);
      expect(s.verifyConfirm).toContain('{name}');
    }
  });
});
