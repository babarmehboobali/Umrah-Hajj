/**
 * §99 step 3 round 2 [REVIEW hajj medium] A24: the invite bounds rejected real invites. Hotel template (hotel name,
 * Arabic address, meeting point, bus point) and profile-setup (place name, Arabic name, room, leader phone) had no
 * maxLength, "Fill fields from text" stored pasted lines as given, and the encoders emitted them unbounded, so a leader
 * could create a QR / join link every joiner on this build refused.
 *
 * Now one table (HOTEL_FIELD_MAX) is the app's input limit AND the invite cap: the inputs carry it as maxLength, the
 * paste parser, the store and the profile patch clamp to it, the encoders clamp to it, and the decoders cut an
 * over-long text field (from an older build that never clamped) instead of refusing the invite. The key / group id
 * stay a hard reject. The caps stay within RoamMesh's decoder caps (name 80, hotel 160, room 40, phone 40).
 */
import * as fs from 'fs';
import * as path from 'path';
import { zeroTrustSecurity, INVITE_LIMITS } from '@/engines/ZeroTrustSecurity';
import { HOTEL_FIELD_MAX, GROUP_NAME_MAX, clampHotelPatch } from '@/engines/hotelFieldLimits';
import { parseHotelTemplateText } from '@/engines/HotelTemplate';
import { computeGroupHotelPatchFromPlace } from '@/engines/ProfileLocation';
import { ROOM_MAX } from '@/features/profile/onboardingProfile';
import { useMeshStore } from '@/store/useMeshStore';
import type { MeshGroup } from '@/types';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const LONG = 'ش'.repeat(450);

function group(hotel: Partial<MeshGroup['hotel']>): MeshGroup {
  return {
    groupId: 'a1b2c3d4',
    groupName: 'F'.repeat(GROUP_NAME_MAX),
    groupKeyBase64: KEY,
    groupHashHex: 'abcdef12',
    referencePressureHpa: 1008.5,
    createdAtMs: 1,
    hotel: { name: 'H', city: 'Makkah', addressArabic: '', roomNumber: '1', leaderPhone: '', coord: { lat: 21.4, lng: 39.8 }, ...hotel },
  };
}

describe('round 2 A24: the invite caps are the app\'s own input limits', () => {
  it('INVITE_LIMITS is derived from HOTEL_FIELD_MAX and stays within the RoamMesh decoder caps', () => {
    expect(INVITE_LIMITS.hotel).toBe(HOTEL_FIELD_MAX.name);
    expect(INVITE_LIMITS.text).toBe(HOTEL_FIELD_MAX.text);
    expect(INVITE_LIMITS.rm).toBe(HOTEL_FIELD_MAX.room);
    expect(INVITE_LIMITS.ph).toBe(HOTEL_FIELD_MAX.phone);
    expect(INVITE_LIMITS.name).toBeGreaterThanOrEqual(GROUP_NAME_MAX);
    expect(ROOM_MAX).toBe(HOTEL_FIELD_MAX.room);
    expect(INVITE_LIMITS.name).toBeLessThanOrEqual(80);
    expect(INVITE_LIMITS.hotel).toBeLessThanOrEqual(160);
    expect(INVITE_LIMITS.rm).toBeLessThanOrEqual(40);
    expect(INVITE_LIMITS.ph).toBeLessThanOrEqual(40);
  });

  it('every hotel / place input carries the limit as maxLength', () => {
    const tpl = read('app/(modals)/hotel-template.tsx');
    expect(tpl.match(/maxLength=\{HOTEL_FIELD_MAX\.name\}/g)?.length).toBe(1);
    expect(tpl.match(/maxLength=\{HOTEL_FIELD_MAX\.text\}/g)?.length).toBe(3);
    const prof = read('app/(modals)/profile-setup.tsx');
    expect(prof).toMatch(/value=\{placeName\}[\s\S]{0,200}maxLength=\{HOTEL_FIELD_MAX\.name\}/);
    expect(prof).toMatch(/value=\{placeNameAr\}[\s\S]{0,200}maxLength=\{HOTEL_FIELD_MAX\.text\}/);
    expect(prof).toMatch(/value=\{placeRoom\}[\s\S]{0,200}maxLength=\{HOTEL_FIELD_MAX\.room\}/);
    expect(prof).toMatch(/value=\{emergencyPhone\}[\s\S]{0,200}maxLength=\{HOTEL_FIELD_MAX\.phone\}/);
  });

  it('"Fill fields from text" clamps a pasted agency template', () => {
    const p = parseHotelTemplateText(`Hotel: ${'H'.repeat(300)}\nArabic Address: ${LONG}\nMeeting Point: ${LONG}\nBus Point: ${LONG}`);
    expect(p.name.length).toBe(HOTEL_FIELD_MAX.name);
    expect(p.arabicAddress.length).toBe(HOTEL_FIELD_MAX.text);
    expect(p.meetingPoint.length).toBe(HOTEL_FIELD_MAX.text);
    expect(p.busPoint.length).toBe(HOTEL_FIELD_MAX.text);
  });

  it('the profile place patch and the store clamp too', () => {
    const patch = computeGroupHotelPatchFromPlace({ name: 'N'.repeat(300), nameAr: LONG, room: '9'.repeat(80), shareWithGroup: false } as never, '+966500000000 / +923001234567 / +441234567890');
    expect(patch.name!.length).toBe(HOTEL_FIELD_MAX.name);
    expect(patch.addressArabic!.length).toBe(HOTEL_FIELD_MAX.text);
    expect(patch.roomNumber!.length).toBe(HOTEL_FIELD_MAX.room);
    expect(patch.leaderPhone!.length).toBe(HOTEL_FIELD_MAX.phone);
    expect(clampHotelPatch({ busMeetingPoint: LONG, madinahHotelName: LONG }).busMeetingPoint!.length).toBe(HOTEL_FIELD_MAX.text);
    useMeshStore.setState({ group: group({}), groups: [group({})] } as never);
    useMeshStore.getState().updateHotel({ name: 'X'.repeat(500), addressArabic: LONG, busMeetingPoint: LONG });
    const h = useMeshStore.getState().group!.hotel;
    expect(h.name.length).toBe(HOTEL_FIELD_MAX.name);
    expect(h.addressArabic.length).toBe(HOTEL_FIELD_MAX.text);
    expect(h.busMeetingPoint!.length).toBe(HOTEL_FIELD_MAX.text);
  });

  it('a group holding over-long fields (saved by an older build) still produces invites every joiner accepts', async () => {
    const g = group({ name: 'H'.repeat(300), addressArabic: LONG, busMeetingPoint: LONG, madinahHotelName: LONG, roomNumber: '7'.repeat(90), leaderPhone: '9'.repeat(90) });
    const fromQr = await zeroTrustSecurity.decodeQrPayload(zeroTrustSecurity.encodeQrPayload(g));
    expect(fromQr?.groupKeyBase64).toBe(KEY);
    expect(fromQr?.hotel.addressArabic.length).toBe(HOTEL_FIELD_MAX.text);
    const fromLink = await zeroTrustSecurity.decodeDeepLinkInvite(zeroTrustSecurity.encodeDeepLinkInvite(g));
    expect(fromLink?.groupKeyBase64).toBe(KEY);
    expect(fromLink?.hotel.name.length).toBe(HOTEL_FIELD_MAX.name);
    // What the encoders emit never exceeds the caps (so RoamMesh and earlier step-3 Hajj builds accept it too).
    const raw = JSON.parse(zeroTrustSecurity.encodeQrPayload(g).slice(7));
    expect(raw.hotel.n.length).toBeLessThanOrEqual(INVITE_LIMITS.hotel);
    expect(raw.hotel.rm.length).toBeLessThanOrEqual(INVITE_LIMITS.rm);
    expect(raw.ldrPh.length).toBeLessThanOrEqual(INVITE_LIMITS.ph);
    expect(raw.hotel.ar.length).toBeLessThanOrEqual(INVITE_LIMITS.text);
  });

  it('an older build\'s unclamped QR / link is cut to the caps, not refused; key and group id stay hard rejects', async () => {
    const qr = `UMRAH1:${JSON.stringify({ v: 1, gid: 'abcd1234', k: KEY, gName: 'G'.repeat(200), refHpa: 100850, hotel: { n: 'H'.repeat(300), c: 'Makkah', ar: LONG, rm: '1'.repeat(60), bus: LONG, mad: LONG, lat: 21.4, lng: 39.8 }, ldrPh: '9'.repeat(60) })}`;
    const g = await zeroTrustSecurity.decodeQrPayload(qr);
    expect(g).not.toBeNull();
    expect(g!.groupName.length).toBe(INVITE_LIMITS.name);
    expect(g!.hotel.name.length).toBe(INVITE_LIMITS.hotel);
    expect(g!.hotel.addressArabic.length).toBe(INVITE_LIMITS.text);
    expect(g!.hotel.roomNumber.length).toBe(INVITE_LIMITS.rm);
    expect(g!.hotel.leaderPhone.length).toBe(INVITE_LIMITS.ph);
    const link = `umrahoffline://join?${new URLSearchParams({ room: 'abcd1234', k: KEY, name: 'n'.repeat(200), hotel: 'h'.repeat(300), rm: '1'.repeat(60), ph: '9'.repeat(60) }).toString()}`;
    const l = await zeroTrustSecurity.decodeDeepLinkInvite(link);
    expect(l?.hotel.name.length).toBe(INVITE_LIMITS.hotel);
    expect(l?.groupName.length).toBe(INVITE_LIMITS.name);
    // Hard rejects are unchanged.
    expect(await zeroTrustSecurity.decodeQrPayload(qr.replace(KEY, 'AAAA'))).toBeNull();
    expect(await zeroTrustSecurity.decodeQrPayload(qr.replace('"abcd1234"', `"${'g'.repeat(INVITE_LIMITS.room + 1)}"`))).toBeNull();
    expect(await zeroTrustSecurity.decodeDeepLinkInvite(link.replace('room=abcd1234', `room=${'r'.repeat(INVITE_LIMITS.room + 1)}`))).toBeNull();
  });
});
