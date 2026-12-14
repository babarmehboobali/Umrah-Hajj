/**
 * §99 step 3, A24 (U069): bounded invite decoding, and the Hajj on-screen Play QR (ported RoamMesh ShareQrPanel).
 *
 * decodeDeepLinkInvite / decodeQrPayload accept only a group key that is base64 of exactly 32 bytes (the format every
 * Hajj and RoamMesh group key has) and refuse an oversized room / gid. Round 2: oversized text fields (name, hotel,
 * room number, leader phone, address lines) are cut to the app's own input limits instead of refusing the invite.
 * Every real invite (encodeDeepLinkInvite / encodeQrPayload of a generated group) still decodes.
 */
import * as fs from 'fs';
import * as path from 'path';
import { zeroTrustSecurity, INVITE_LIMITS, isGroupKeyB64 } from '@/engines/ZeroTrustSecurity';
import { step3Strings } from '@/i18n/step3Strings';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const KEY_PLUS = 'ab+/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const link = (over: Record<string, string> = {}) =>
  `umrahoffline://join?${new URLSearchParams({ room: 'abcd1234', k: KEY, name: 'Family', hotel: 'Hilton', rm: '1203', ph: '+966500000000', ...over }).toString()}`;
const qr = (over: Record<string, unknown> = {}, hotel: Record<string, unknown> = {}) =>
  `UMRAH1:${JSON.stringify({ v: 1, gid: 'abcd1234', k: KEY, gName: 'Family', refHpa: 100850, hotel: { n: 'Hilton', c: 'Makkah', ar: '', rm: '1203', lat: 21.4, lng: 39.8, ...hotel }, ldrPh: '+966500000000', ...over })}`;

describe('A24: group key format', () => {
  it('only base64 of 32 bytes is a group key', () => {
    expect(isGroupKeyB64(KEY)).toBe(true);
    expect(isGroupKeyB64(KEY_PLUS)).toBe(true);
    expect(isGroupKeyB64(KEY.slice(0, -1))).toBe(false); // no padding
    expect(isGroupKeyB64('AAAA')).toBe(false); // 3 bytes
    expect(isGroupKeyB64(`${KEY}AAAA`)).toBe(false); // oversized
    expect(isGroupKeyB64('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA*A=')).toBe(false); // not base64
    expect(isGroupKeyB64('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==')).toBe(false); // 31 bytes
  });
});

describe('A24: decodeDeepLinkInvite', () => {
  it('a normal invite decodes, including a key with + and /', async () => {
    expect((await zeroTrustSecurity.decodeDeepLinkInvite(link()))?.groupKeyBase64).toBe(KEY);
    expect((await zeroTrustSecurity.decodeDeepLinkInvite(link({ k: KEY_PLUS })))?.groupKeyBase64).toBe(KEY_PLUS);
  });
  it('a raw + that a share target left unescaped (read back as a space) is restored, not joined with a broken key', async () => {
    const raw = `umrahoffline://join?room=abcd1234&k=${KEY_PLUS}&name=Family`;
    expect((await zeroTrustSecurity.decodeDeepLinkInvite(raw))?.groupKeyBase64).toBe(KEY_PLUS);
  });
  it('rejects a missing, short, long or non-base64 key', async () => {
    for (const k of ['', 'AAAA', `${KEY}AAAA`, 'not a key at all', 'A'.repeat(4096)]) {
      expect(await zeroTrustSecurity.decodeDeepLinkInvite(link({ k }))).toBeNull();
    }
  });
  // Round 2 (review): an oversized room (group id) is still refused; oversized text fields are cut to the cap (the
  // app's own input limits) instead of refusing an invite the app itself, or an older build, created.
  it('rejects an oversized room; cuts oversized name, hotel, room number or phone to the caps', async () => {
    expect(await zeroTrustSecurity.decodeDeepLinkInvite(link({ room: 'r'.repeat(INVITE_LIMITS.room + 1) }))).toBeNull();
    expect((await zeroTrustSecurity.decodeDeepLinkInvite(link({ name: 'n'.repeat(INVITE_LIMITS.name + 1) })))?.groupName.length).toBe(INVITE_LIMITS.name);
    expect((await zeroTrustSecurity.decodeDeepLinkInvite(link({ hotel: 'h'.repeat(INVITE_LIMITS.hotel + 1) })))?.hotel.name.length).toBe(INVITE_LIMITS.hotel);
    expect((await zeroTrustSecurity.decodeDeepLinkInvite(link({ rm: '1'.repeat(INVITE_LIMITS.rm + 1) })))?.hotel.roomNumber.length).toBe(INVITE_LIMITS.rm);
    expect((await zeroTrustSecurity.decodeDeepLinkInvite(link({ ph: '9'.repeat(INVITE_LIMITS.ph + 1) })))?.hotel.leaderPhone.length).toBe(INVITE_LIMITS.ph);
    expect(await zeroTrustSecurity.decodeDeepLinkInvite(link({ name: 'n'.repeat(INVITE_LIMITS.name) }))).not.toBeNull();
  });
});

describe('A24: decodeQrPayload', () => {
  it('a normal QR decodes', async () => {
    expect((await zeroTrustSecurity.decodeQrPayload(qr()))?.groupId).toBe('abcd1234');
  });
  it('rejects a bad key, an oversized gid and non-string fields; cuts oversized text to the caps', async () => {
    expect(await zeroTrustSecurity.decodeQrPayload(qr({ k: 'AAAA' }))).toBeNull();
    expect(await zeroTrustSecurity.decodeQrPayload(qr({ k: 42 }))).toBeNull();
    expect(await zeroTrustSecurity.decodeQrPayload(qr({ gid: 'g'.repeat(INVITE_LIMITS.room + 1) }))).toBeNull();
    expect((await zeroTrustSecurity.decodeQrPayload(qr({ gName: 'n'.repeat(INVITE_LIMITS.name + 1) })))?.groupName.length).toBe(INVITE_LIMITS.name);
    expect((await zeroTrustSecurity.decodeQrPayload(qr({ ldrPh: '9'.repeat(INVITE_LIMITS.ph + 1) })))?.hotel.leaderPhone.length).toBe(INVITE_LIMITS.ph);
    expect((await zeroTrustSecurity.decodeQrPayload(qr({}, { n: 'h'.repeat(INVITE_LIMITS.hotel + 1) })))?.hotel.name.length).toBe(INVITE_LIMITS.hotel);
    expect((await zeroTrustSecurity.decodeQrPayload(qr({}, { rm: '1'.repeat(INVITE_LIMITS.rm + 1) })))?.hotel.roomNumber.length).toBe(INVITE_LIMITS.rm);
    expect(await zeroTrustSecurity.decodeQrPayload(qr({ gName: { x: 1 } }))).toBeNull();
    expect(await zeroTrustSecurity.decodeQrPayload(qr({}, { ar: 7 }))).toBeNull();
  });
  it('an out-of-range or non-numeric hotel position falls back to the default, never NaN', async () => {
    const g = await zeroTrustSecurity.decodeQrPayload(qr({}, { lat: 'x', lng: 999 }));
    expect(g?.hotel.coord).toEqual({ lat: 21.4189, lng: 39.8257 });
  });
  it('round-trips a generated group through both encoders', async () => {
    const hotel = { name: 'H', city: 'Makkah' as const, addressArabic: '', roomNumber: '1', leaderPhone: '', coord: { lat: 21.4, lng: 39.8 } };
    // The jest digest mock returns 'abc', so the real 8-hex group id is set here.
    const g = { ...(await zeroTrustSecurity.generateNewGroup('Family', hotel)), groupId: 'a1b2c3d4' };
    expect((await zeroTrustSecurity.decodeQrPayload(zeroTrustSecurity.encodeQrPayload(g)))?.groupKeyBase64).toBe(g.groupKeyBase64);
    expect((await zeroTrustSecurity.decodeDeepLinkInvite(zeroTrustSecurity.encodeDeepLinkInvite(g)))?.groupKeyBase64).toBe(g.groupKeyBase64);
  });
});

describe('A24: Hajj on-screen Play QR (ported ShareQrPanel)', () => {
  const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  it('the panel renders the Google Play link as a QR and boosts brightness only while shown', () => {
    const src = read('src/components/ShareQrPanel.tsx');
    expect(src).toMatch(/<QRCode value=\{PLAY_WEB_URL\}/);
    expect(src).toMatch(/useQrBrightnessBoost\(/);
    expect(src).toMatch(/testID="share-qr-panel"/);
  });
  it('the invite card can show and hide the Play QR', () => {
    const src = read('src/components/InviteNearbyCard.tsx');
    expect(src).toMatch(/\{showQr \? <ShareQrPanel \/> : null\}/);
    expect(src).toMatch(/testID="invite-qr-btn"/);
  });
  it('strings exist in en/ar/ur', () => {
    for (const l of ['en', 'ar', 'ur']) {
      const s = step3Strings(l);
      expect(s.qrShowBtn.trim()).toBeTruthy();
      expect(s.qrHideBtn.trim()).toBeTruthy();
      expect(s.qrInstallHint).toMatch(/Google Play/);
    }
  });
});
