/**
 * v11.2.0 calling + join indicator + live walkie — UNMOCKED logic tests (real crypto for the sealed segment).
 */
(globalThis as any).__DEV__ = false;
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('@noble/hashes/crypto', () => jest.requireActual('../node_modules/@noble/hashes/crypto.js'));
import '../src/polyfills';
import { helloPhoneField, isValidE164, memberPhone, normalizePhone, parseHelloPhone, telUrl } from '../src/engines/PhoneCall';
import { JOIN_NOTICE_WINDOW_MS, parseJoinMethod, shouldAnnounceJoin, upsertMember, type MemberInfo } from '../src/mesh/MeshProtocol';
import {
  LIVE_MAX_SEQ, LiveJitterBuffer, PcmSegmenter, activeTalker, hasFastLink, isLiveSegmentBody, newTalkSid, type LiveSegmentBody,
} from '../src/mesh/LivePtt';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { secureRandomBytes } from '../src/polyfills';
import { bytesToBase64 } from '../src/engines/BeaconProtocol';

describe('phone number (calling option a)', () => {
  it('normalizes Arabic/Persian digits, spaces and 00 prefix to E.164', () => {
    expect(normalizePhone('٠٠٩٦٦ ٥٠ ١٢٣ ٤٥٦٧')).toBe('+966501234567');
    expect(normalizePhone('+92 (300) 123-4567')).toBe('+923001234567');
    expect(normalizePhone('۰۰۹۸۹۱۲۱۲۳۴۵۶۷')).toBe('+989121234567');
  });
  it('validates E.164', () => {
    expect(isValidE164('+923001234567')).toBe(true);
    expect(isValidE164('03001234567')).toBe(false);
    expect(isValidE164('+0123456789')).toBe(false);
    expect(isValidE164('+12')).toBe(false);
    expect(isValidE164('+1234567890123456')).toBe(false);
  });
  it('hello payload carries the phone only when shared, and an explicit clear', () => {
    expect(helloPhoneField('+923001234567', true)).toBe('+923001234567');
    expect(helloPhoneField('+923001234567', false)).toBe('');
    expect(helloPhoneField(undefined, true)).toBe('');
    expect(parseHelloPhone('+923001234567')).toBe('+923001234567');
    expect(parseHelloPhone('')).toBeNull(); // un-shared -> clear on receivers
    expect(parseHelloPhone(undefined)).toBeUndefined(); // older app -> keep
    expect(parseHelloPhone('tel:evil;rm')).toBeUndefined();
    expect(parseHelloPhone(12345)).toBeUndefined();
  });
  it('member store: set, keep on old hello, clear on un-share; tel: url', () => {
    let m: Record<number, MemberInfo> = {};
    m = upsertMember(m, { memberId: 7, lastHeardMs: 1, name: 'Ali', phone: '+966501234567' });
    expect(memberPhone(m[7])).toBe('+966501234567');
    m = upsertMember(m, { memberId: 7, lastHeardMs: 2 });
    expect(memberPhone(m[7])).toBe('+966501234567');
    m = upsertMember(m, { memberId: 7, lastHeardMs: 3, phone: null });
    expect(memberPhone(m[7])).toBeNull();
    expect(telUrl('+966501234567')).toBe('tel:+966501234567');
  });
});

describe('join indicator', () => {
  const now = 1_800_000_000_000;
  it('parses only known methods (backward compatible)', () => {
    expect(parseJoinMethod('qr')).toBe('qr');
    expect(parseJoinMethod('code')).toBe('code');
    expect(parseJoinMethod('invite')).toBe('invite');
    expect(parseJoinMethod('leader')).toBe('leader');
    expect(parseJoinMethod('hacker')).toBeUndefined();
    expect(parseJoinMethod(undefined)).toBeUndefined();
  });
  it('announces once, recent joins only, never for the leader', () => {
    expect(shouldAnnounceJoin(undefined, 'qr', now - 1000, now)).toBe(true);
    expect(shouldAnnounceJoin(undefined, 'leader', now, now)).toBe(false);
    expect(shouldAnnounceJoin(undefined, 'code', now - JOIN_NOTICE_WINDOW_MS - 1, now)).toBe(false);
    expect(shouldAnnounceJoin(undefined, 'code', undefined, now)).toBe(false);
    const known = upsertMember({}, { memberId: 3, lastHeardMs: now, jm: 'qr', jat: now })[3];
    expect(known?.jm).toBe('qr');
    expect(shouldAnnounceJoin(known, 'qr', now, now)).toBe(false);
  });
  it('join method survives an update without it (round-trip through upsert)', () => {
    let m = upsertMember({}, { memberId: 4, lastHeardMs: 1, jm: 'invite', jat: 5 });
    m = upsertMember(m, { memberId: 4, lastHeardMs: 2, name: 'Bilal' });
    expect(m[4]?.jm).toBe('invite');
    expect(m[4]?.jat).toBe(5);
  });
});

describe('live walkie (calling option b) — chunk sequencing', () => {
  it('segments PCM into exact 800 ms frames and flushes the tail', () => {
    const seg = new PcmSegmenter(16000, 800);
    expect(seg.segmentBytes).toBe(25600);
    const out: Uint8Array[] = [];
    let counter = 0;
    for (let i = 0; i < 30; i++) {
      const c = new Uint8Array(2000);
      for (let j = 0; j < c.length; j++) c[j] = counter++ & 0xff;
      out.push(...seg.push(c));
    }
    expect(out.length).toBe(2); // 60000 bytes -> 2 x 25600 + 8800 tail
    const tail = seg.flush();
    expect(tail?.byteLength).toBe(8800);
    // byte continuity across segment boundaries
    const all = new Uint8Array(60000);
    all.set(out[0]!, 0); all.set(out[1]!, 25600); all.set(tail!, 51200);
    for (let i = 0; i < all.length; i++) expect(all[i]).toBe(i & 0xff);
    expect(seg.flush()).toBeNull();
  });
  it('jitter buffer reorders, prebuffers, skips a lost segment and ends', () => {
    const jb = new LiveJitterBuffer(2, 900, 1200);
    jb.accept(1, 'b', false, 0);
    expect(jb.pull(10).kind).toBe('wait'); // prebuffer 2
    jb.accept(0, 'a', false, 20);
    expect(jb.pull(30)).toEqual({ kind: 'play', seq: 0, data: 'a' });
    expect(jb.pull(31)).toEqual({ kind: 'play', seq: 1, data: 'b' });
    jb.accept(3, 'd', false, 40); // seq 2 lost
    expect(jb.pull(50).kind).toBe('wait');
    expect(jb.pull(1300)).toEqual({ kind: 'play', seq: 3, data: 'd' });
    jb.accept(4, undefined, true, 1400); // end packet
    expect(jb.pull(1401).kind).toBe('done');
    jb.accept(0, 'late', false, 1500); // late duplicates ignored
    expect(jb.pending).toBe(0);
  });
  it('starts after the wait time even with one segment, and a short talk with end plays fully', () => {
    const jb = new LiveJitterBuffer(2, 900, 1200);
    jb.accept(0, 'x', false, 0);
    expect(jb.pull(100).kind).toBe('wait');
    expect(jb.pull(950)).toEqual({ kind: 'play', seq: 0, data: 'x' });
    const jb2 = new LiveJitterBuffer();
    jb2.accept(0, 'only', false, 0);
    jb2.accept(1, undefined, true, 5);
    expect(jb2.pull(6)).toEqual({ kind: 'play', seq: 0, data: 'only' });
    expect(jb2.pull(7).kind).toBe('done');
  });
  it('validates segment bodies strictly', () => {
    const ok: LiveSegmentBody = { k: 'live', sid: newTalkSid(), seq: 0, op: 'AAAA', at: Date.now(), n: 'Ali' };
    expect(isLiveSegmentBody(ok)).toBe(true);
    expect(isLiveSegmentBody({ ...ok, seq: LIVE_MAX_SEQ + 1 })).toBe(false);
    expect(isLiveSegmentBody({ ...ok, op: undefined })).toBe(false); // audio packet without audio
    expect(isLiveSegmentBody({ k: 'live', sid: ok.sid, seq: 3, end: true, at: 1 })).toBe(true);
    expect(isLiveSegmentBody({ ...ok, end: false })).toBe(false);
    expect(isLiveSegmentBody({ ...ok, op: 'x'.repeat(12_001) })).toBe(false);
    expect(isLiveSegmentBody(null)).toBe(false);
  });
  it('fast-link detection and one-talker floor', () => {
    const now = 100_000;
    expect(hasFastLink([{ transport: 'ble', lastHeardMs: now }], now)).toBe(false);
    expect(hasFastLink([{ transport: 'nearby', lastHeardMs: now - 40_000 }], now)).toBe(false);
    expect(hasFastLink([{ transport: 'lan_udp', lastHeardMs: now - 1000 }], now)).toBe(true);
    const t = { memberId: 2, name: 'Ahmed', sid: 'l1', lastMs: now };
    expect(activeTalker(t, now + 2000)).toBe(t);
    expect(activeTalker(t, now + 3001)).toBeNull();
  });
  it('a segment sealed with the group key opens only with that key (real crypto)', async () => {
    const key = bytesToBase64(secureRandomBytes(32));
    const other = bytesToBase64(secureRandomBytes(32));
    const body: LiveSegmentBody = { k: 'live', sid: newTalkSid(), seq: 5, op: bytesToBase64(secureRandomBytes(120)), at: Date.now(), n: 'Ali' };
    const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), key, 9);
    expect(await zeroTrustSecurity.openPayload({ ...env }, other)).toBeNull();
    const opened = await zeroTrustSecurity.openPayload(env, key);
    expect(opened?.verified).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(opened!.plaintext))).toEqual(body);
    expect(await zeroTrustSecurity.openPayload(env, key)).toBeNull(); // replay rejected
  });
});
