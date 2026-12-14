// @ts-nocheck — fixture typings
/**
 * STEP3_OPEN_ITEMS [IDENTITY high, both] (U073-A): the HUR-xxxx user id has 20 bits; addFriendFromQr merged by userId
 * alone, so a scanned profile QR with a colliding HUR but a different Ed25519 key silently overwrote a stored friend's
 * keys and member id. A merge now needs the same Ed25519 key; a different key is refused and the stored friend is kept.
 */
import { buildSignedProfileQr, generateEd25519KeyPair } from '../src/engines/ProfileIdentity';
import { useFriendsStore } from '../src/store/useFriendsStore';

const profile = (memberId: number, name: string, k: { publicKeyHex: string; userId: string }) => ({
  memberId, displayName: name, role: 'pilgrim', bloodType: '', medicalNotes: '', emergencyPhone: '', ed25519PublicKeyHex: k.publicKeyHex, userId: k.userId,
});

describe('friend QR merge requires the same identity key', () => {
  beforeEach(() => useFriendsStore.setState({ friends: [], requests: [], blocked: [] }));

  it('a QR with the same HUR but a different key does not overwrite the stored friend', () => {
    const me = generateEd25519KeyPair(new Uint8Array(32).fill(1));
    const attacker = generateEd25519KeyPair(new Uint8Array(32).fill(3));
    const original = { userId: attacker.userId, memberId: 12, displayName: 'Real friend', role: 'pilgrim', ed25519PublicKeyHex: 'ab'.repeat(32), x25519PublicKey: 'cd'.repeat(32), addedAtMs: 1, lastSeenMs: 1 };
    useFriendsStore.setState({ friends: [original] });
    const qr = buildSignedProfileQr(profile(999, 'Impostor', attacker), attacker.privateKey, { nowMs: 1000 });
    const res = useFriendsStore.getState().addFriendFromQr(qr, me.userId, 2000);
    expect(res.ok).toBe(false);
    expect(useFriendsStore.getState().friends).toEqual([original]);
  });

  it('the same key again refreshes the friend (name, member id) as before', () => {
    const me = generateEd25519KeyPair(new Uint8Array(32).fill(1));
    const peer = generateEd25519KeyPair(new Uint8Array(32).fill(2));
    expect(useFriendsStore.getState().addFriendFromQr(buildSignedProfileQr(profile(7, 'Fatima', peer), peer.privateKey, { nowMs: 1000 }), me.userId, 1000).ok).toBe(true);
    const again = useFriendsStore.getState().addFriendFromQr(buildSignedProfileQr(profile(8, 'Fatima Z', peer), peer.privateKey, { nowMs: 2000 }), me.userId, 2000);
    expect(again.ok).toBe(true);
    expect(useFriendsStore.getState().friends).toHaveLength(1);
    expect(useFriendsStore.getState().friends[0].memberId).toBe(8);
    expect(useFriendsStore.getState().friends[0].displayName).toBe('Fatima Z');
  });
});
