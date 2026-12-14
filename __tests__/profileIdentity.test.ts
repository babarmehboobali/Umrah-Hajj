// @ts-nocheck — array index + fixture typings; logic still exercised by Jest
import {
  buildSignedProfileQr,
  CROCKFORD_BASE32_ALPHABET,
  deriveUserIdFromPublicKeyHex,
  generateEd25519KeyPair,
  isValidUserId,
  migrateRole,
  verifyProfileQr,
} from '../src/engines/ProfileIdentity';
import {
  computeGroupHotelPatchFromPlace,
  isLowGpsAccuracy,
  LOW_ACCURACY_THRESHOLD_METERS,
  parseManualLatLng,
  validateCoordPair,
} from '../src/engines/ProfileLocation';
import {
  FRIEND_REQUEST_TTL_MS,
  useFriendsStore,
} from '../src/store/useFriendsStore';
import type { PilgrimProfile } from '../src/types';

describe('Profile identity, Ed25519 keys, Crockford IDs, and QR signatures', () => {
  const seedA = new Uint8Array(32).fill(11);
  const seedB = new Uint8Array(32).fill(22);

  it('generates deterministic HUR-XXXX Crockford Base32 IDs and separates distinct keys', () => {
    const pairA1 = generateEd25519KeyPair(seedA);
    const pairA2 = generateEd25519KeyPair(seedA);
    const pairB = generateEd25519KeyPair(seedB);

    expect(pairA1.userId).toBe(pairA2.userId);
    expect(pairA1.userId).not.toBe(pairB.userId);
    expect(isValidUserId(pairA1.userId)).toBe(true);
    expect(isValidUserId(pairB.userId)).toBe(true);

    const suffix = pairA1.userId.slice(4);
    expect(suffix).toHaveLength(4);
    for (const ch of suffix) {
      expect(CROCKFORD_BASE32_ALPHABET.includes(ch)).toBe(true);
    }
    expect(deriveUserIdFromPublicKeyHex(pairA1.publicKeyHex)).toBe(pairA1.userId);
  });

  it('migrates legacy roles cleanly to the expanded role union', () => {
    expect(migrateRole('leader')).toBe('group_leader');
    expect(migrateRole('member')).toBe('pilgrim');
    expect(migrateRole('elderly')).toBe('elderly');
    expect(migrateRole('family_head')).toBe('family_head');
    expect(migrateRole('mutawwif')).toBe('mutawwif');
    expect(migrateRole('unknown_value')).toBe('pilgrim');
  });

  it('signs and verifies profile QR payloads, omits GPS when shareWithGroup is off, and fails closed on tampering', () => {
    const pair = generateEd25519KeyPair(seedA);
    const baseProfile: PilgrimProfile = {
      memberId: 4042,
      displayName: 'Ali Hassan',
      age: 44,
      role: 'family_head',
      bloodType: 'A+',
      medicalNotes: '',
      emergencyPhone: '+966500000000',
      ed25519PublicKeyHex: pair.publicKeyHex,
      userId: pair.userId,
      place: {
        name: 'Safwah Tower',
        nameAr: 'برج الصفوة',
        room: '812',
        coord: { lat: 21.4188, lng: 39.8256 },
        accuracyMeters: 12,
        updatedAtMs: 1700000000000,
        shareWithGroup: false,
      },
    };

    // Privacy toggle OFF -> exact coord must NOT leak into QR
    const qrPrivate = buildSignedProfileQr(baseProfile, pair.privateKey, { nowMs: 1700000001000 });
    const verifiedPrivate = verifyProfileQr(qrPrivate);
    expect(verifiedPrivate.valid).toBe(true);
    expect(verifiedPrivate.claims?.userId).toBe(pair.userId);
    expect(verifiedPrivate.claims?.name).toBe('Ali Hassan');
    expect(verifiedPrivate.claims?.place?.name).toBe('Safwah Tower');
    expect(verifiedPrivate.claims?.place?.coord).toBeUndefined();

    // Privacy toggle ON -> exact coord IS included in QR
    const sharedProfile: PilgrimProfile = {
      ...baseProfile,
      place: { ...baseProfile.place!, shareWithGroup: true },
    };
    const qrShared = buildSignedProfileQr(sharedProfile, pair.privateKey, { nowMs: 1700000002000 });
    const verifiedShared = verifyProfileQr(qrShared);
    expect(verifiedShared.valid).toBe(true);
    expect(verifiedShared.claims?.place?.coord).toEqual({ lat: 21.4188, lng: 39.8256 });

    // Tampered QR must fail closed
    const tampered = `${qrShared.slice(0, -4)}AAAA`;
    expect(verifyProfileQr(tampered).valid).toBe(false);
    expect(verifyProfileQr('https://example.com/u/123').valid).toBe(false);
  });
});

describe('Profile location parsing, accuracy threshold, and privacy gate', () => {
  it('validates decimal lat/lng and flags low accuracy above 50m', () => {
    expect(parseManualLatLng('21.4225', '39.8262')).toEqual({
      valid: true,
      coord: { lat: 21.4225, lng: 39.8262 },
    });
    expect(parseManualLatLng('95.0', '39.8').valid).toBe(false);
    expect(parseManualLatLng('21.4', '190.0').valid).toBe(false);
    expect(validateCoordPair(0, 0).valid).toBe(false);

    expect(isLowGpsAccuracy(LOW_ACCURACY_THRESHOLD_METERS)).toBe(false);
    expect(isLowGpsAccuracy(LOW_ACCURACY_THRESHOLD_METERS + 1)).toBe(true);
    expect(isLowGpsAccuracy(null)).toBe(false);
  });

  it('copies coord to group hotel patch only when shareWithGroup is enabled', () => {
    const privatePatch = computeGroupHotelPatchFromPlace(
      {
        name: 'Hotel A',
        nameAr: 'فندق أ',
        room: '101',
        coord: { lat: 21.42, lng: 39.82 },
        accuracyMeters: 10,
        updatedAtMs: 1000,
        shareWithGroup: false,
      },
      '+966511111111'
    );
    expect(privatePatch.name).toBe('Hotel A');
    expect(privatePatch.coord).toBeUndefined();

    const sharedPatch = computeGroupHotelPatchFromPlace(
      {
        name: 'Hotel A',
        nameAr: 'فندق أ',
        room: '101',
        coord: { lat: 21.42, lng: 39.82 },
        accuracyMeters: 10,
        updatedAtMs: 1000,
        shareWithGroup: true,
      },
      '+966511111111'
    );
    expect(sharedPatch.coord).toEqual({ lat: 21.42, lng: 39.82 });
  });
});

describe('Offline friends store (QR add, requests, expiry, block/remove)', () => {
  beforeEach(() => {
    useFriendsStore.setState({ friends: [], requests: [], blocked: [] });
  });

  it('adds verified QR friend, handles pending 7-day expiry, and enforces blocks', () => {
    const me = generateEd25519KeyPair(new Uint8Array(32).fill(1));
    const peer = generateEd25519KeyPair(new Uint8Array(32).fill(2));

    const peerQr = buildSignedProfileQr(
      {
        memberId: 777,
        displayName: 'Fatima',
        role: 'pilgrim',
        bloodType: '',
        medicalNotes: '',
        emergencyPhone: '',
        ed25519PublicKeyHex: peer.publicKeyHex,
        userId: peer.userId,
      },
      peer.privateKey,
      { nowMs: 1000 }
    );

    const verified = verifyProfileQr(peerQr);
    expect(verified.valid).toBe(true);

    // Incoming request expires after 7 days
    expect(useFriendsStore.getState().receiveIncomingRequest(verified.claims!, 1000)).toBe(true);
    expect(useFriendsStore.getState().requests).toHaveLength(1);
    useFriendsStore.getState().pruneExpiredRequests(1000 + FRIEND_REQUEST_TTL_MS + 1);
    expect(useFriendsStore.getState().requests).toHaveLength(0);

    // Direct QR add succeeds
    const addRes = useFriendsStore.getState().addFriendFromQr(peerQr, me.userId, 2000);
    expect(addRes.ok).toBe(true);
    expect(useFriendsStore.getState().friends).toHaveLength(1);

    // Blocking removes friend and silently drops subsequent requests
    useFriendsStore.getState().blockUser({
      userId: peer.userId,
      memberId: 777,
      displayName: 'Fatima',
    });
    expect(useFriendsStore.getState().friends).toHaveLength(0);
    expect(useFriendsStore.getState().receiveIncomingRequest(verified.claims!, 3000)).toBe(false);
    expect(useFriendsStore.getState().requests).toHaveLength(0);
  });
});
