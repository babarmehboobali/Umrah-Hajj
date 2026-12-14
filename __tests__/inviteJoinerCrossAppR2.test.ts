/**
 * Step 3 round 2 device item (Hajj T2, joiner side not run on device): an invite with long hotel fields, accepted on the
 * other phone. Code review of the joiner side found a cross-app refusal: RoamMesh's decoder
 * (application/RoamMesh-5.0/src/engines/inviteBounds.ts + ZeroTrustSecurity.decodeQrPayload) REFUSES the whole invite
 * when hotel.ar / hotel.mad / hotel.bus (or n, c) is longer than 160 characters, but the Hajj input limit and invite cap
 * for those free-text lines was 200 (round 2 A24). A Hajj leader who typed a 161-200 character meeting point or Arabic
 * address made a QR that every RoamMesh phone answered with 'Invalid invite'.
 *
 * The free-text cap is now 160 (input maxLength, paste parser, store and encoder all use the one table), so the largest
 * invite this app can make is accepted by every decoder: this build, the earlier Hajj A24 decoder (refuse above
 * name 80, hotel 120, room 32, phone 32, text 200) and RoamMesh (refuse above name 80, n/c/ar/mad/bus 160, rm 40, ph 40).
 * Stored fields made by the 200-character build are cut by the encoder, so their invites are accepted too.
 */
jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto');
  return {
    getRandomBytes: jest.fn((n: number) => new Uint8Array(nodeCrypto.randomBytes(n))),
    getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(nodeCrypto.randomBytes(n))),
    digestStringAsync: jest.fn(async (_alg: string, s: string) => nodeCrypto.createHash('sha256').update(s).digest('hex')),
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  };
});
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { HOTEL_FIELD_MAX, GROUP_NAME_MAX } from '@/engines/hotelFieldLimits';
import type { MeshGroup } from '@/types';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const ar = (n: number) => 'ش'.repeat(n);

/** RoamMesh 5.x decoder rules (inviteBounds.ts INVITE_LIMITS and decodeQrPayload / decodeDeepLinkInvite). */
const RM = { room: 64, name: 80, hotel: 160, rm: 40, ph: 40 } as const;
const ok = (v: unknown, max: number) => v === undefined || v === null || (typeof v === 'string' && v.length <= max);
function roamMeshAcceptsQr(raw: string): boolean {
  const p = JSON.parse(raw.slice('UMRAH1:'.length));
  const h = p.hotel ?? {};
  return (
    p.v === 1 && typeof p.gid === 'string' && p.gid.length <= RM.room &&
    ok(p.gName, RM.name) && ok(p.ldrPh, RM.ph) && ok(h.n, RM.hotel) && ok(h.rm, RM.rm) &&
    ok(h.c, RM.hotel) && ok(h.ar, RM.hotel) && ok(h.mad, RM.hotel) && ok(h.bus, RM.hotel)
  );
}
function roamMeshAcceptsLink(url: string): boolean {
  const q = new URLSearchParams(url.slice(url.indexOf('?') + 1));
  return (q.get('room') ?? '').length <= RM.room && ok(q.get('name'), RM.name) && ok(q.get('hotel'), RM.hotel) && ok(q.get('rm'), RM.rm) && ok(q.get('ph'), RM.ph);
}
/** The earlier Hajj A24 decoder (c3d91ab): refused above these. */
const HAJJ_A24 = { name: 80, hotel: 120, rm: 32, ph: 32, text: 200 } as const;
function hajjA24AcceptsQr(raw: string): boolean {
  const p = JSON.parse(raw.slice('UMRAH1:'.length));
  const h = p.hotel ?? {};
  return ok(p.gName, HAJJ_A24.name) && ok(h.n, HAJJ_A24.hotel) && ok(h.rm, HAJJ_A24.rm) && ok(p.ldrPh, HAJJ_A24.ph) && ok(h.ar, HAJJ_A24.text) && ok(h.mad, HAJJ_A24.text) && ok(h.bus, HAJJ_A24.text);
}

function maxGroup(text: number): MeshGroup {
  return {
    groupId: 'a1b2c3d4',
    groupName: ar(GROUP_NAME_MAX),
    groupKeyBase64: KEY,
    groupHashHex: 'abcdef12',
    referencePressureHpa: 1008.5,
    createdAtMs: 1,
    hotel: {
      name: ar(HOTEL_FIELD_MAX.name),
      city: 'Madinah',
      addressArabic: ar(text),
      roomNumber: '9'.repeat(HOTEL_FIELD_MAX.room),
      madinahHotelName: ar(text),
      busMeetingPoint: ar(text),
      leaderPhone: '+'.padEnd(HOTEL_FIELD_MAX.phone, '1'),
      coord: { lat: 21.4, lng: 39.8 },
    },
  };
}

describe('round 2 T2 joiner side: the largest Hajj invite is accepted by every joiner', () => {
  it('the free-text cap fits the RoamMesh decoder (160)', () => {
    expect(HOTEL_FIELD_MAX.text).toBeLessThanOrEqual(RM.hotel);
    expect(HOTEL_FIELD_MAX.name).toBeLessThanOrEqual(RM.hotel);
  });

  it('a QR at the input limits: accepted by RoamMesh, the earlier Hajj decoder and this build, fields kept', async () => {
    const qr = zeroTrustSecurity.encodeQrPayload(maxGroup(HOTEL_FIELD_MAX.text));
    expect(roamMeshAcceptsQr(qr)).toBe(true);
    expect(hajjA24AcceptsQr(qr)).toBe(true);
    const g = await zeroTrustSecurity.decodeQrPayload(qr);
    expect(g).not.toBeNull();
    expect(g!.hotel.busMeetingPoint).toBe(ar(HOTEL_FIELD_MAX.text));
    expect(g!.hotel.addressArabic).toBe(ar(HOTEL_FIELD_MAX.text));
    expect(g!.hotel.name).toBe(ar(HOTEL_FIELD_MAX.name));
  });

  it('a group stored by the 200-character build still makes an invite RoamMesh accepts (the encoder cuts)', async () => {
    const qr = zeroTrustSecurity.encodeQrPayload(maxGroup(200));
    expect(roamMeshAcceptsQr(qr)).toBe(true);
    const g = await zeroTrustSecurity.decodeQrPayload(qr);
    expect(g!.hotel.busMeetingPoint!.length).toBe(HOTEL_FIELD_MAX.text);
  });

  it('the join link at the input limits is accepted by RoamMesh and this build', async () => {
    const link = zeroTrustSecurity.encodeDeepLinkInvite(maxGroup(HOTEL_FIELD_MAX.text));
    expect(roamMeshAcceptsLink(link)).toBe(true);
    const g = await zeroTrustSecurity.decodeDeepLinkInvite(link);
    expect(g).not.toBeNull();
    expect(g!.hotel.name).toBe(ar(HOTEL_FIELD_MAX.name));
  });

  it('the largest QR still fits a medium error-correction QR code (react-native-qrcode-svg default)', () => {
    const qr = zeroTrustSecurity.encodeQrPayload(maxGroup(HOTEL_FIELD_MAX.text));
    // QR version 40 byte-mode capacity at level M is 2331 bytes.
    expect(Buffer.byteLength(qr, 'utf8')).toBeLessThan(2331);
  });
});
