/** 1.3.0 / 11.8.0 — field toolkit, Hajj agency P2, bulk resume, interop isolation (untrusted peers). */
import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@/crypto/bytes';
import {
  buildSosSmsText,
  buildSosSmsUri,
  MORSE_SOS_TIMINGS_MS,
  safetyNumber,
  shouldSendBattery,
  signBroadcast,
  validateIncident,
  verifyBroadcast,
  verifyOfflineMapPack,
} from '@/features/field/fieldSuite';
import { canJoinAgency, canPostToChannel, cannedPhrase, DEFAULT_AGENCY_CHANNELS, lowBatteryPilgrims, rangeQuality, validateWaypoint } from '@/features/field/hajjAgency';
import { BulkAssembler, chunkBulk, chunksForResume, makeBulkResume, parseBulkResume } from '@/mesh/bulkMedia';
import { ingestForeignMessage } from '@/interop/contacts/foreignContacts';

describe('signed broadcasts', () => {
  const priv = new Uint8Array(randomBytes(32));
  const pub = bytesToHex(ed25519.getPublicKey(priv));
  const now = 1_800_000_000_000;
  const b = signBroadcast({ id: 'b1', senderUserId: 'HUR-A', senderEd25519Hex: pub, severity: 'critical', title: 'Gate 79 closed', body: 'Use gate 81', ts: now }, priv);
  it('verifies, rejects tamper / replay / stale / future', () => {
    expect(verifyBroadcast(b, now)).toBe('ok');
    expect(verifyBroadcast({ ...b, body: 'Use gate 1' }, now)).toBe('bad_sig');
    expect(verifyBroadcast(b, now, new Set(['b1']))).toBe('replay');
    expect(verifyBroadcast(b, now + 25 * 3600_000)).toBe('stale');
    expect(verifyBroadcast({ ...b, ts: now + 3600_000 }, now)).toBe('future');
    expect(verifyBroadcast({ ...b, severity: 'x' as never }, now)).toBe('invalid');
  });
  it('field boundaries cannot be shifted (length-prefixed canonical form)', () => {
    expect(verifyBroadcast({ ...b, title: 'Gate 79 closed:Use', body: 'gate 81' }, now)).toBe('bad_sig');
  });
});

describe('field toolkit', () => {
  it('incident validation', () => {
    expect(validateIncident({ id: 'i', category: 'medical', severity: 3, summary: ' heat ', peopleAffected: 2, ts: 1 })?.summary).toBe('heat');
    expect(validateIncident({ id: 'i', category: 'nuke', severity: 3, summary: 'x', peopleAffected: 2, ts: 1 })).toBeNull();
    expect(validateIncident({ id: 'i', category: 'fire', severity: 3, summary: 'x', peopleAffected: 2, ts: 1, lat: 99, lon: 0 })).toBeNull();
  });
  it('map pack integrity', () => {
    const bytes = new Uint8Array(randomBytes(1000));
    const m = { packId: 'p', regionName: 'Mina', format: 'pmtiles' as const, bounds: [0, 0, 1, 1] as [number, number, number, number], sha256Hex: bytesToHex(sha256(bytes)), sizeBytes: 1000 };
    expect(verifyOfflineMapPack(bytes, m)).toBe(true);
    bytes[0] = bytes[0]! ^ 1;
    expect(verifyOfflineMapPack(bytes, m)).toBe(false);
  });
  it('Morse SOS = 9 symbols (on/off pairs)', () => {
    expect(MORSE_SOS_TIMINGS_MS).toHaveLength(18);
  });
  it('SOS SMS only builds an smsto: URI (opens the SMS app, never sends)', () => {
    const text = buildSosSmsText({ name: 'Mehboob Ali', lat: 21.42252, lon: 39.82621, batteryPct: 14 });
    expect(text.length).toBeLessThanOrEqual(160);
    expect(text).toContain('maps.google.com/?q=21.42252,39.82621');
    expect(buildSosSmsUri('+92 300 1234567', text)).toMatch(/^smsto:\+923001234567\?body=/);
    expect(buildSosSmsUri('abc', text)).toBeNull();
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'field', 'fieldSuite.ts'), 'utf8');
    expect(src).not.toMatch(/SmsManager|sendTextMessage|SEND_SMS'/);
  });
  it('safety number is order-independent and identity-bound', () => {
    const a = { userId: 'HUR-A', ed25519Hex: 'aa'.repeat(32) };
    const b = { userId: 'HUR-B', ed25519Hex: 'bb'.repeat(32) };
    expect(safetyNumber(a, b)).toBe(safetyNumber(b, a));
    expect(safetyNumber(a, b)).toMatch(/^\d{5}( \d{5}){5}$/);
    expect(safetyNumber(a, { ...b, ed25519Hex: 'cc'.repeat(32) })).not.toBe(safetyNumber(a, b));
  });
  it('battery throttle', () => {
    expect(shouldSendBattery(null, 50, 0)).toBe(true);
    expect(shouldSendBattery({ pct: 50, at: 0 }, 48, 60_000)).toBe(false);
    expect(shouldSendBattery({ pct: 50, at: 0 }, 45, 60_000)).toBe(true);
    expect(shouldSendBattery({ pct: 21, at: 0 }, 19, 60_000)).toBe(true);
    expect(shouldSendBattery({ pct: 50, at: 0 }, 50, 16 * 60_000)).toBe(true);
  });
});

describe('Hajj agency P2', () => {
  const g = { groupId: 'g', agencyName: 'Al Noor', leaderUserIds: ['L'], maxMembers: 400, channels: DEFAULT_AGENCY_CHANNELS };
  it('leader-only announcements, >50 members up to 250', () => {
    expect(canPostToChannel(g, 'announcements', 'P')).toBe(false);
    expect(canPostToChannel(g, 'announcements', 'L')).toBe(true);
    expect(canPostToChannel(g, 'bus', 'P')).toBe(true);
    expect(canJoinAgency(g, 120)).toBe(true);
    expect(canJoinAgency(g, 250)).toBe(false);
  });
  it('waypoints only from leaders; battery; canned phrases; range', () => {
    const w = { id: 'w', title: 'Gate 79', lat: 21.42, lon: 39.82, meetAtMs: 1, createdByUserId: 'L' };
    expect(validateWaypoint(w, ['L'])).toBeTruthy();
    expect(validateWaypoint({ ...w, createdByUserId: 'X' }, ['L'])).toBeNull();
    expect(lowBatteryPilgrims([{ userId: 'a', displayName: 'a', batteryPct: 10, charging: false }, { userId: 'b', displayName: 'b', batteryPct: 5, charging: true }]).map((x) => x.userId)).toEqual(['a']);
    expect(cannedPhrase(1, 'ur')).toContain('ملاقات');
    expect(cannedPhrase(99, 'en')).toBeNull();
    expect(rangeQuality(300, -60)).toBe('excellent');
    expect(rangeQuality(5000, -95)).toBe('marginal');
  });
});

describe('bulk media resume', () => {
  it('reports missing chunks and the sender re-sends only those', () => {
    const blob = 'A'.repeat(35_000);
    const chunks = chunkBulk('m1', blob);
    const asm = new BulkAssembler();
    for (const c of chunks) if (c.i !== 1 && c.i !== 3) asm.accept(5, c, 0);
    expect(asm.missing(5, 'm1')).toEqual([1, 3]);
    const req = parseBulkResume(JSON.parse(JSON.stringify(makeBulkResume('m1', [1, 3, 3]))))!;
    expect(req.idx).toEqual([1, 3]);
    const again = chunksForResume(chunks, req);
    expect(again.map((c) => c.i)).toEqual([1, 3]);
    let res: unknown = null;
    for (const c of again) res = asm.accept(5, c, 1);
    expect((res as { blobB64: string }).blobB64).toBe(blob);
    expect(parseBulkResume({ k: 'bulk_rs', v: 1, mid: 'm', idx: [-1] })).toBeNull();
  });
});

describe('untrusted linked networks (bitchat / Nostr) can never trigger SOS or add friends', () => {
  const interopDir = path.join(__dirname, '..', 'src', 'interop');
  const files: string[] = [];
  const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.ts') && files.push(path.join(d, e.name))));
  walk(interopDir);
  it.each(files.map((f) => [path.relative(interopDir, f), f]))('%s does not import friends / SOS engines', (_n, f) => {
    const src = fs.readFileSync(f as string, 'utf8');
    expect(src).not.toMatch(/from '@\/(store\/useFriendsStore|features\/nearby\/nearbyFriends|engines\/SosFallbackEngine|features\/nearby\/friendSessions)'/);
    expect(src).not.toMatch(/triggerSos|startSosAlarm/);
  });
  it('a foreign "SOS" text is only a labelled passive alert, never a friend/contact', () => {
    const st = { contacts: {}, messages: {}, blocked: {}, declined: {}, reqStamps: {}, sosAlerts: [], reports: [] } as never;
    const r = ingestForeignMessage(st, { network: 'bitchat', senderId: 'ab12', displayName: 'x', text: 'SOS help me', timestampMs: 1, verified: false, label: 'via BitChat' }, 1);
    expect(r.effect).toBe('sos');
    expect(Object.keys((r.state as { contacts: object }).contacts)).toHaveLength(0);
  });
});
