import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, deriveUserIdFromPublicKeyHex, profileIdentity } from '@/engines/ProfileIdentity';
import { publicKeyFromPrivate } from '@/mesh/DirectCrypto';
import { directKeys } from '@/engines/DirectKeys';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { secureGetEncryptedItem, secureSetEncryptedItem } from '@/store/secureKv';
import { confirmInvitation, createInvitation, declineInvitation, previewInvitation } from '@/features/consentMesh/invitations';
import { invitationDigest, matchesOffer, signedInvitation, verifyInvitation, type InviteClaims } from '@/features/consentMesh/invitationWire';
import { activateRelayConsent, authorizeRelayOrigin, currentRelayConsent, RELAY_DAILY_BYTES, relayOriginPayload,
  revokeRelayConsent, spendRelayConsent } from '@/features/consentMesh/relayConsent';
import { encodeFrame, makeFrame, parseFrame, parseRadioFrame } from '@/mesh/MeshProtocol';

jest.mock('@/features/consentMesh/flags', () => ({
  consentMeshEnabled: true, consentMeshNearbyAuth: true, consentMeshRelayEnabled: true,
}));
const mockDisk = new Map<string, string>();
jest.mock('@/store/secureKv', () => ({
  secureGetEncryptedItem: jest.fn(async (key: string) => mockDisk.get(key) ?? null),
  secureSetEncryptedItem: jest.fn(async (key: string, value: string) => { mockDisk.set(key, value); }),
  secureGetItem: jest.fn(async (key: string) => mockDisk.get(key) ?? null),
  secureSetItem: jest.fn(async (key: string, value: string) => { mockDisk.set(key, value); }),
  secureRemoveItem: jest.fn(async (key: string) => { mockDisk.delete(key); }),
  secureStorageStatus: () => ({ mode: 'encrypted' }),
}));

const seedA = new Uint8Array(32).fill(10);
const seedB = new Uint8Array(32).fill(20);
const seedC = new Uint8Array(32).fill(30);
const key = (seed: Uint8Array) => bytesToHex(ed25519.getPublicKey(seed));
const sign = (seed: Uint8Array) => (message: string) => bytesToHex(ed25519.sign(new TextEncoder().encode(message), seed));
const keyA = key(seedA);
const keyB = key(seedB);
const keyC = key(seedC);
const clock = Date.UTC(2026, 11, 6, 8);
const friendStoreKey = 'umrah-friends-store-v10_2';
const token = (patch: Partial<InviteClaims> = {}, seed = seedB) => signedInvitation({
  kind: 'offer', nonce: '4'.repeat(32), issuedAt: clock, expiresAt: clock + 300_000, key: key(seed),
  exchangeKey: publicKeyFromPrivate(seed), memberId: 44, target: null, parent: null, ...patch,
}, sign(seed));

beforeEach(async () => {
  jest.useFakeTimers().setSystemTime(clock);
  jest.spyOn(profileIdentity, 'ensure').mockResolvedValue({ userId: deriveUserIdFromPublicKeyHex(keyA), publicKeyHex: keyA });
  jest.spyOn(profileIdentity, 'publicKeyHex').mockReturnValue(keyA);
  jest.spyOn(profileIdentity, 'signDetached').mockImplementation(sign(seedA));
  jest.spyOn(directKeys, 'ensure').mockResolvedValue();
  jest.spyOn(directKeys, 'publicKey').mockReturnValue(publicKeyFromPrivate(seedA));
  jest.spyOn(directKeys, 'hasDurableIdentity').mockReturnValue(true);
  await useAppStore.persist.rehydrate();
  await useFriendsStore.persist.rehydrate();
  useAppStore.setState(state => ({ profile: { ...state.profile, memberId: 91 } }));
  useFriendsStore.setState({ friends: [], requests: [], accountKeys: {}, blocked: [], sessionBlocked: {}, consentMeshInvitations: {} });
  await revokeRelayConsent();
});

afterEach(() => {
  jest.restoreAllMocks();
  mockDisk.clear();
  jest.useRealTimers();
});

test('signatures cover canonical fields without name, location or phone', () => {
  const original = token();
  const claims = verifyInvitation(original, clock);
  expect(claims?.key).toBe(keyB);
  expect(Object.keys(claims ?? {}).sort()).toEqual(
    ['exchangeKey', 'expiresAt', 'issuedAt', 'key', 'kind', 'memberId', 'nonce', 'parent', 'target'].sort());
  const text = Buffer.from(original.slice(4), 'base64url').toString();
  expect(verifyInvitation('CM3.' + Buffer.from(text.replace(',44,', ',45,')).toString('base64url'), clock)).toBeNull();
  expect(verifyInvitation('CM3.' + Buffer.from(' ' + text).toString('base64url'), clock)).toBeNull();
  expect(verifyInvitation('CM3.' + 'x'.repeat(1024), clock)).toBeNull();
  expect(verifyInvitation(token({ key: keyC }), clock)).toBeNull();
});

test('strict identity signatures and usable exchange keys are mandatory', () => {
  const lowOrder = '01' + '0'.repeat(62);
  const claims = verifyInvitation(token(), clock)!;
  const invalidIdentity = signedInvitation({ ...claims, key: lowOrder }, () => lowOrder + '0'.repeat(64));
  expect(verifyInvitation(invalidIdentity, clock)).toBeNull();
  expect(verifyInvitation(token({ exchangeKey: 'A'.repeat(43) + '=' }), clock)).toBeNull();
});

test('expiry, future skew, foreign audience and self are rejected', async () => {
  expect(verifyInvitation(token({ issuedAt: clock - 2000, expiresAt: clock }), clock)).toBeNull();
  expect(verifyInvitation(token({ issuedAt: clock + 61_000 }), clock)).toBeNull();
  await expect(previewInvitation(token({ target: keyC }))).rejects.toThrow();
  await expect(previewInvitation(token({}, seedA))).rejects.toThrow();
});

test('compare, persist, return exact response on retry and rehydrate without duplication', async () => {
  const offered = token({ target: keyA });
  expect((await previewInvitation(offered)).key).toBe(keyB);
  expect(useFriendsStore.getState().friends).toHaveLength(0);
  await expect(confirmInvitation(offered, keyC)).rejects.toThrow('inspected identity');
  const response = await confirmInvitation(offered, keyB);
  expect(response).toBeTruthy();
  const claims = verifyInvitation(response!, clock)!;
  expect(matchesOffer(verifyInvitation(offered, clock)!, offered, claims)).toBe(true);
  expect(claims.parent).toBe(invitationDigest(offered));
  const committed = mockDisk.get(friendStoreKey)!;
  useFriendsStore.setState({ friends: [], consentMeshInvitations: {} });
  mockDisk.set(friendStoreKey, committed);
  await useFriendsStore.persist.rehydrate();
  expect(await confirmInvitation(offered, keyB)).toBe(response);
  expect(useFriendsStore.getState().friends).toHaveLength(1);
  useFriendsStore.getState().removeFriend(deriveUserIdFromPublicKeyHex(keyB));
  await expect(confirmInvitation(offered, keyB)).rejects.toThrow('already been used');
  expect(useFriendsStore.getState().friends).toHaveLength(0);
});

test('only the first matching acceptance changes the inviter contact list', async () => {
  const offered = await createInvitation();
  const claims = verifyInvitation(offered, clock)!;
  expect(useFriendsStore.getState().friends).toHaveLength(0);
  const answer = { kind: 'accept' as const, nonce: claims.nonce, expiresAt: claims.expiresAt,
    target: keyA, parent: invitationDigest(offered) };
  const bad = token({ ...answer, parent: '0'.repeat(64) });
  await expect(confirmInvitation(bad, keyB)).rejects.toThrow();
  const good = token(answer);
  await expect(confirmInvitation(good, keyB)).resolves.toBeNull();
  await expect(confirmInvitation(good, keyB)).resolves.toBeNull();
  await expect(confirmInvitation(token(answer, seedC), keyC)).rejects.toThrow();
  expect(useFriendsStore.getState().friends[0]?.ed25519PublicKeyHex).toBe(keyB);
});

test('failed write exposes no response or lasting usable friendship', async () => {
  jest.mocked(secureSetEncryptedItem).mockRejectedValueOnce(new Error('disk full'));
  await expect(confirmInvitation(token(), keyB)).rejects.toThrow('could not be confirmed');
  expect(useFriendsStore.getState().friends).toHaveLength(0);
  expect(JSON.parse((await secureGetEncryptedItem(friendStoreKey))!).state.friends).toHaveLength(0);
  expect(await confirmInvitation(token(), keyB)).toContain('CM3.');
});

test('declined, blocked and identity-conflicting inputs produce no acceptance', async () => {
  await declineInvitation(token(), false);
  await expect(confirmInvitation(token(), keyB)).rejects.toThrow('already been used');
  const other = token({ nonce: '5'.repeat(32) });
  await declineInvitation(other, true);
  expect(useFriendsStore.getState().isBlocked(deriveUserIdFromPublicKeyHex(keyC), 44)).toBe(false);
  await expect(previewInvitation(other)).rejects.toThrow('blocked');
  const userId = deriveUserIdFromPublicKeyHex(keyC);
  useFriendsStore.setState({ accountKeys: { [userId]: keyB } });
  await expect(previewInvitation(token({}, seedC))).rejects.toThrow('conflicts');
});

test('bounded send issuance and profile key persistence are mandatory', async () => {
  for (let i = 0; i < 8; i++) await createInvitation();
  await expect(createInvitation()).rejects.toThrow('Too many');
  jest.mocked(directKeys.hasDurableIdentity).mockReturnValue(false);
  await expect(previewInvitation(token())).rejects.toThrow('Durable');
});

async function verifiedPartner() {
  await confirmInvitation(token({ nonce: '6'.repeat(32), memberId: 46 }, seedC), keyC);
  expect(useFriendsStore.getState().markFriendVerified(deriveUserIdFromPublicKeyHex(keyC), keyC)).toBe(true);
}

function verifiedPeer() {
  return confirmInvitation(token(), keyB).then(() => {
    const userId = deriveUserIdFromPublicKeyHex(keyB);
    expect(useFriendsStore.getState().markFriendVerified(userId, keyB)).toBe(true);
    return verifiedPartner().then(() => userId);
  });
}

const env = { nonceHex: 'c'.repeat(32), senderId: 44, timestampMs: clock, ciphertextBase64: 'AQID', signatureHex: 'c'.repeat(64) };

test('relay consent is separate from friendship and verifies the exact sealed origin', async () => {
  await confirmInvitation(token(), keyB);
  expect(currentRelayConsent()).toBeNull();
  await expect(activateRelayConsent(keyB, keyC)).rejects.toThrow('verified friends');
  const id = deriveUserIdFromPublicKeyHex(keyB);
  useFriendsStore.getState().markFriendVerified(id, keyB);
  await verifiedPartner();
  const pair = { from: id, to: deriveUserIdFromPublicKeyHex(keyC) };
  const grant = await activateRelayConsent(keyB, keyC);
  const proof = sign(seedB)(relayOriginPayload(env));
  expect(authorizeRelayOrigin(grant, env, proof, pair, 80)).toBe(true);
  expect(authorizeRelayOrigin(grant, env, sign(seedC)(relayOriginPayload(env)), { from: pair.to, to: pair.from }, 80)).toBe(true);
  expect(authorizeRelayOrigin(grant, env, sign(seedC)(relayOriginPayload(env)), pair, 80)).toBe(false);
  expect(authorizeRelayOrigin(grant, { ...env, ciphertextBase64: 'AQIA' }, proof, pair, 80)).toBe(false);
  expect(authorizeRelayOrigin(grant, env, proof, { ...pair, to: 'wrong-recipient' }, 80)).toBe(false);
  expect(authorizeRelayOrigin(grant, env, proof, pair, 39)).toBe(false);
  expect(authorizeRelayOrigin(grant, env, proof, pair, undefined)).toBe(false);
  const frame = makeFrame(env.nonceHex, env.senderId, 'friend_carry', env);
  frame.ca = proof;
  expect(parseFrame(encodeFrame(frame))?.ca).toBeUndefined();
  expect(parseRadioFrame(encodeFrame(frame))?.ca).toBe(proof);
  expect(parseRadioFrame(encodeFrame({ ...frame, ca: 'invalid-origin-proof' }))?.ca).toBeUndefined();
  expect(parseRadioFrame(encodeFrame({ ...frame, ch: 'chat' }))?.ca).toBeUndefined();
  jest.setSystemTime(grant.expiresAt);
  expect(authorizeRelayOrigin(grant, env, proof, pair, 80)).toBe(false);
});

test('concurrent charges, encrypted faults and re-consent respect the daily cap', async () => {
  await verifiedPeer();
  const grant = await activateRelayConsent(keyB, keyC);
  const charges = await Promise.all([spendRelayConsent(grant, RELAY_DAILY_BYTES, () => true),
    spendRelayConsent(grant, 1, () => true)]);
  expect(charges).toEqual([true, false]);
  const revocation = revokeRelayConsent();
  expect(currentRelayConsent()).toBeNull();
  await revocation;
  const newGrant = await activateRelayConsent(keyB, keyC);
  expect(newGrant.session).not.toBe(grant.session);
  expect(await spendRelayConsent(newGrant, 1, () => true)).toBe(false);
  jest.setSystemTime(clock + 86400_000);
  const next = await activateRelayConsent(keyB, keyC);
  jest.mocked(secureSetEncryptedItem).mockRejectedValueOnce(new Error('disk full'));
  expect(await spendRelayConsent(next, 1, () => true)).toBe(false);
});

test('revocation wins during asynchronous encrypted charging', async () => {
  await verifiedPeer();
  const grant = await activateRelayConsent(keyB, keyC);
  let release!: () => void;
  let entered!: () => void;
  const wrote = new Promise<void>(resolve => { entered = resolve; });
  jest.mocked(secureSetEncryptedItem).mockImplementationOnce((key, value) => new Promise(resolve => {
    release = () => { mockDisk.set(key, value); resolve(); };
    entered();
  }));
  const charge = spendRelayConsent(grant, 10, () => true);
  await wrote;
  const revoke = revokeRelayConsent();
  release();
  expect(await charge).toBe(false);
  await revoke;
});
