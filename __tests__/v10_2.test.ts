import { x25519 } from '@noble/curves/ed25519';
import {
  GROUP_THREAD, dmThread, threadFor, isVisibleTo, shouldAckMessage, recipientsFor, parseTo,
  notifyDecision, notificationContent, chunkAvatar, AvatarAssembler, avatarHash, shouldSendAvatar,
  tickState, withDaySeparators, unreadReceiptIds, initialsOf, AVATAR_MAX_CHARS,
} from '../src/mesh/ChatModel';
import { deriveDmKey, dmSeal, dmOpen, publicKeyFromPrivate, isPublicKey } from '../src/mesh/DirectCrypto';
import { undoRound, addRound } from '../src/engines/ritualCounter';
import { RITUAL_DUAS, DUA_CATEGORIES } from '../src/data/ritualDuas';
import { filterDuas } from '../src/engines/duaFilter';

const ME = 10, ALI = 20, SARA = 30;

describe('v10.2 private messages: addressing and visibility', () => {
  it('routes group vs private threads from each side', () => {
    expect(threadFor(ALI, undefined, ME)).toBe(GROUP_THREAD);
    expect(threadFor(ALI, ME, ME)).toBe(dmThread(ALI));
    expect(threadFor(ME, ALI, ME)).toBe(dmThread(ALI));
  });
  it('shows a private message only to sender and recipient (relays still carry it)', () => {
    expect(isVisibleTo(ALI, ME, ME)).toBe(true);
    expect(isVisibleTo(ME, ALI, ME)).toBe(true);
    expect(isVisibleTo(ALI, SARA, ME)).toBe(false);
    expect(isVisibleTo(ALI, undefined, ME)).toBe(true);
  });
  it('only the addressed member ACKs a private message; never ACK own', () => {
    expect(shouldAckMessage(ALI, ME, ME)).toBe(true);
    expect(shouldAckMessage(ALI, SARA, ME)).toBe(false);
    expect(shouldAckMessage(ALI, undefined, ME)).toBe(true);
    expect(shouldAckMessage(ME, undefined, ME)).toBe(false);
  });
  it('outbox waits only for the private recipient', () => {
    expect(recipientsFor(ALI, [ME, ALI, SARA], ME)).toEqual([ALI]);
    expect(recipientsFor(undefined, [ME, ALI, SARA, ALI], ME).sort()).toEqual([ALI, SARA]);
    expect(recipientsFor(ME, [ME, ALI], ME)).toEqual([]);
  });
  it('rejects malformed recipient ids (treated as group)', () => {
    expect(parseTo(ALI)).toBe(ALI);
    for (const bad of ['20', -1, 0, 1.5, 70000, null, undefined, {}]) expect(parseTo(bad)).toBeUndefined();
  });
});

describe('v10.2 end-to-end DM crypto (X25519)', () => {
  const aPriv = x25519.utils.randomSecretKey ? x25519.utils.randomSecretKey() : (x25519.utils as any).randomPrivateKey();
  const bPriv = x25519.utils.randomSecretKey ? x25519.utils.randomSecretKey() : (x25519.utils as any).randomPrivateKey();
  const cPriv = x25519.utils.randomSecretKey ? x25519.utils.randomSecretKey() : (x25519.utils as any).randomPrivateKey();
  const aPub = publicKeyFromPrivate(aPriv), bPub = publicKeyFromPrivate(bPriv);
  it('both sides derive the same key and round-trip; a third member cannot open it', () => {
    expect(isPublicKey(aPub)).toBe(true);
    const kA = deriveDmKey(aPriv, bPub, ME, ALI);
    const kB = deriveDmKey(bPriv, aPub, ALI, ME);
    expect(Buffer.from(kA).toString('hex')).toBe(Buffer.from(kB).toString('hex'));
    const sealed = dmSeal('Meet at Gate 79 🕋', kA, new Uint8Array(12).fill(7));
    expect(dmOpen(sealed, kB)).toBe('Meet at Gate 79 🕋');
    const kC = deriveDmKey(cPriv, aPub, SARA, ME);
    expect(dmOpen(sealed, kC)).toBeNull();
  });
  it('detects tampering', () => {
    const k = deriveDmKey(aPriv, bPub, ME, ALI);
    const s = dmSeal('hello', k, new Uint8Array(12).fill(1));
    const c = Buffer.from(s.c, "base64"); c[0] = (c[0] ?? 0) ^ 1;
    expect(dmOpen({ ...s, c: c.toString('base64') }, k)).toBeNull();
  });
});

describe('v10.2 notification trigger', () => {
  const base = { appActive: false, activeThread: null, thread: GROUP_THREAD, isMine: false, kind: 'text' as const, globalMute: false, mutedThreads: {}, quiet: false };
  it('notifies in background on the right channel', () => {
    expect(notifyDecision(base)).toEqual({ show: true, channel: 'messages', silent: false });
    expect(notifyDecision({ ...base, kind: 'voice' })).toEqual({ show: true, channel: 'voice', silent: false });
  });
  it('stays quiet for own messages, the open chat, and muted chats', () => {
    expect(notifyDecision({ ...base, isMine: true }).show).toBe(false);
    expect(notifyDecision({ ...base, appActive: true, activeThread: GROUP_THREAD }).show).toBe(false);
    expect(notifyDecision({ ...base, appActive: true, activeThread: dmThread(ALI) }).show).toBe(true);
    expect(notifyDecision({ ...base, mutedThreads: { [GROUP_THREAD]: true } }).show).toBe(false);
    expect(notifyDecision({ ...base, globalMute: true }).show).toBe(false);
  });
  it('SOS is never muted; prayer quiet mode makes it silent but visible', () => {
    expect(notifyDecision({ ...base, kind: 'sos', globalMute: true })).toEqual({ show: true, channel: 'sos', silent: false });
    expect(notifyDecision({ ...base, quiet: true })).toEqual({ show: true, channel: 'messages', silent: true });
  });
  it('builds one grouped notification per chat that opens that chat', () => {
    const n = notificationContent({ thread: GROUP_THREAD, senderName: 'Ali', groupName: 'Family', kind: 'voice', durationSec: 7, unread: 3 });
    expect(n.identifier).toBe('thread-group');
    expect(n.title).toBe('Family');
    expect(n.body).toContain('Ali');
    expect(n.body).toContain('0:07');
    expect(n.data.thread).toBe(GROUP_THREAD);
    const d = notificationContent({ thread: dmThread(ALI), senderName: 'Ali', groupName: 'Family', kind: 'text', text: 'Salam', unread: 1 });
    expect(d.title).toBe('Ali');
    expect(d.body).toBe('Salam');
  });
});

describe('v10.2 avatar chunking', () => {
  const b64 = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 37) % 256)).toString('base64');
  it('splits, reassembles out of order with duplicates, and verifies the hash', () => {
    const chunks = chunkAvatar(b64);
    expect(chunks.length).toBeGreaterThan(1);
    const asm = new AvatarAssembler();
    const shuffled = [...chunks].reverse();
    let out: string | null = null;
    shuffled.forEach((c, i) => { const r = asm.accept(ALI, c, 1000 + i); if (r) out = r; if (i === 0) asm.accept(ALI, c, 1000); });
    expect(out).toBe(b64);
    expect(avatarHash(out!)).toBe(chunks[0]!.h);
  });
  it('rejects corrupted chunks and oversized avatars', () => {
    const chunks = chunkAvatar(b64);
    const asm = new AvatarAssembler();
    let out: string | null = null;
    chunks.forEach((c, i) => { const r = asm.accept(ALI, i === 1 ? { ...c, d: c.d.replace(/./, c.d[0] === 'A' ? 'B' : 'A') } : c, 1); if (r) out = r; });
    expect(out).toBeNull();
    expect(chunkAvatar('A'.repeat(AVATAR_MAX_CHARS + 4))).toEqual([]);
  });
  it('only resends when changed, or when asked (throttled)', () => {
    expect(shouldSendAvatar(null, 'h1', 0, 0, false)).toBe(true);
    expect(shouldSendAvatar('h1', 'h1', 0, 10_000, false)).toBe(false);
    expect(shouldSendAvatar('h1', 'h1', 0, 10_000, true)).toBe(false);
    expect(shouldSendAvatar('h1', 'h1', 0, 31_000, true)).toBe(true);
    expect(shouldSendAvatar('h1', 'h2', 0, 1, false)).toBe(true);
    expect(shouldSendAvatar('h1', null, 0, 1, true)).toBe(false);
  });
  it('initials fallback', () => {
    expect(initialsOf('Mehboob Ali Babar')).toMatch(/^MB|MA$/);
    expect(initialsOf('')).toBeTruthy();
  });
});

describe('v10.2 ticks, read receipts, day separators', () => {
  it('ticks: clock → sent → delivered → read', () => {
    expect(tickState(undefined)).toBe('clock');
    expect(tickState({ recipients: [ALI, SARA], ackedBy: [], attempts: 1, lastLinks: 1, expired: false })).toBe('sent');
    expect(tickState({ recipients: [ALI, SARA], ackedBy: [ALI, SARA], attempts: 1, lastLinks: 1, expired: false })).toBe('delivered');
    expect(tickState({ recipients: [ALI, SARA], ackedBy: [ALI, SARA], attempts: 1, lastLinks: 1, expired: false }, [ALI, SARA])).toBe('read');
    expect(tickState({ recipients: [ALI], ackedBy: [], attempts: 3, lastLinks: 0, expired: true })).toBe('failed');
  });
  it('read receipts only for others’ messages not yet receipted', () => {
    const ids = unreadReceiptIds([{ id: 'a', senderId: ALI, type: 'text' }, { id: 'b', senderId: ME, type: 'text' }, { id: 'c', senderId: ALI, type: 'text' }], ME, { c: true });
    expect(ids).toEqual(['a']);
  });
  it('inserts a day separator between days', () => {
    const day = 86_400_000;
    const now = Date.UTC(2026, 10, 23, 12);
    const rows = withDaySeparators([{ id: '2', timestampMs: now }, { id: '1', timestampMs: now - 2 * day }], now);
    expect(rows.filter((r) => r.kind === 'day').length).toBe(2);
  });
});

describe('v10.2 Tawaf / Sa’i counter undo', () => {
  it('never goes below 0 and stops at 7', () => {
    expect(undoRound(3)).toBe(2);
    expect(undoRound(0)).toBe(0);
    expect(undoRound(-2)).toBe(0);
    expect(addRound(6)).toEqual({ value: 7, completed: false });
    expect(addRound(7)).toEqual({ value: 7, completed: true });
    expect(addRound(2)).toEqual({ value: 3, completed: false });
    expect(addRound(7).value).toBe(7);
  });
});

describe('v10.2 du’as: every one reachable', () => {
  it('has many du’as (not one per phase) and each has Arabic, translation and a category', () => {
    expect(RITUAL_DUAS.length).toBeGreaterThanOrEqual(24);
    const ids = new Set(RITUAL_DUAS.map((d) => d.id));
    expect(ids.size).toBe(RITUAL_DUAS.length);
    const cats = new Set(DUA_CATEGORIES.map((c) => c.id));
    for (const d of RITUAL_DUAS) {
      expect(cats.has(d.phase)).toBe(true);
      expect(d.arabic).toMatch(/[\u0600-\u06FF]/);
      expect(d.translationEn.length).toBeGreaterThan(5);
    }
  });
  it('every Tawaf-screen phase has at least 2 du’as and "All" returns every du’a', () => {
    for (const c of ['tawaf', 'sai'] as const) expect(filterDuas(RITUAL_DUAS, c, '').length).toBeGreaterThanOrEqual(2);
    expect(filterDuas(RITUAL_DUAS, 'all', '').length).toBe(RITUAL_DUAS.length);
  });
  it('search finds by English, transliteration and Arabic', () => {
    expect(filterDuas(RITUAL_DUAS, 'all', 'zamzam').length).toBeGreaterThan(0);
    expect(filterDuas(RITUAL_DUAS, 'all', 'labbaik').length).toBeGreaterThan(0);
    expect(filterDuas(RITUAL_DUAS, 'all', 'لَبَّيْكَ').length).toBeGreaterThan(0);
    expect(filterDuas(RITUAL_DUAS, 'all', 'zzzz-nothing').length).toBe(0);
  });
});

import { ALL_SUPPORTED_LANGUAGES, LOCALE_DICT, RTL_LANGUAGES, detectLanguage } from '../src/i18n/translations';
import { LANGUAGE_NATIVE_NAMES, LANGUAGE_ENGLISH_NAMES } from '../src/i18n/languageNames';

describe('v10.2 languages', () => {
  const keys = Object.keys(LOCALE_DICT.en);
  it('has at least 26 languages, each with every key filled', () => {
    expect(ALL_SUPPORTED_LANGUAGES.length).toBeGreaterThanOrEqual(26);
    for (const l of ALL_SUPPORTED_LANGUAGES) {
      const d = LOCALE_DICT[l] as unknown as unknown as Record<string, string>;
      expect(Object.keys(d).sort()).toEqual([...keys].sort());
      for (const k of keys) expect((d[k] ?? '').trim().length).toBeGreaterThan(0);
      expect(LANGUAGE_NATIVE_NAMES[l]).toBeTruthy();
      expect(LANGUAGE_ENGLISH_NAMES[l]).toBeTruthy();
    }
  });
  it('RTL languages are flagged and device locale is detected', () => {
    for (const l of ['ar', 'ur', 'fa', 'ps', 'sd'] as const) expect(RTL_LANGUAGES).toContain(l);
    expect(detectLanguage(['ml-IN', 'en-US'])).toBe('ml');
    expect(detectLanguage(['xx-YY', 'kk_KZ'])).toBe('kk');
    expect(detectLanguage(['xx'])).toBe('en');
  });
});

import { parseManifest, downloadBlockReason, formatBytes, isOlder, base64ToBytes, PLANNED_PACKS, verifyPackManifest } from '../src/engines/packCatalog';
import { sha256 as nobleSha } from '@noble/hashes/sha2';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

describe('v10.2 Pack Store', () => {
  const good = { id: 'maps-hijaz-z16', kind: 'map', title: 'Maps', description: 'd', contents: ['x'], version: '1.0', sizeBytes: 1000, sha256: 'a'.repeat(64), url: 'https://smartpathapps.com/packs/m.pack', license: 'ODbL' };
  it('accepts a valid manifest and drops bad entries (http, bad hash, huge size)', () => {
    const m = parseManifest({ schema: 1, updated: '2026-11-23', packs: [good, { ...good, id: 'x1', url: 'http://evil' }, { ...good, id: 'x2', sha256: 'zz' }, { ...good, id: 'x3', sizeBytes: 5e9 }] });
    expect(m?.packs.map((p) => p.id)).toEqual(['maps-hijaz-z16']);
    expect(parseManifest({ schema: 2, packs: [] })).toBeNull();
    expect(parseManifest('<html>404</html>')).toBeNull();
  });
  it('accepts only a trusted signed catalog and offers compatible, safe pack entries', () => {
    const secret = new Uint8Array(32).fill(9);
    const key = bytesToHex(ed25519.getPublicKey(secret));
    const payload = JSON.stringify({ schema: 1, packs: [
      good,
      { ...good, id: 'future-map', minAppVersion: '12.0' },
      { ...good, id: 'unsafe-version', version: '../1' },
      { ...good, id: 'duplicate-map' },
      { ...good, id: 'duplicate-map', sha256: 'b'.repeat(64) },
    ] });
    const signature = bytesToHex(ed25519.sign(utf8ToBytes(payload), secret));
    expect(verifyPackManifest({ payload, signature }, key, '11.9.2')?.packs).toEqual([good]);
    expect(verifyPackManifest({ payload: payload.replace('Maps', 'Other'), signature }, key, '11.9.2')).toBeNull();
    expect(verifyPackManifest({ payload, signature }, '0'.repeat(64), '11.9.2')).toBeNull();
    expect(verifyPackManifest({ schema: 1, packs: [good] }, key, '11.9.2')).toBeNull();
  });
  it('Wi-Fi only blocks mobile data; space check', () => {
    expect(downloadBlockReason('cellular', true, null, 1e8)).toMatch(/Wi-Fi only/);
    expect(downloadBlockReason('cellular', false, null, 1e8)).toBeNull();
    expect(downloadBlockReason('none', false, null, 1e8)).toMatch(/No internet/);
    expect(downloadBlockReason('wifi', true, 1e8, 1e8)).toMatch(/Not enough space/);
    expect(downloadBlockReason('wifi', true, 1e10, 1e8)).toBeNull();
  });
  it('formats sizes, compares versions, lists planned packs honestly', () => {
    expect(formatBytes(180e6)).toBe('180 MB');
    expect(isOlder('1.2', '1.10')).toBe(true);
    expect(isOlder('2.0', '1.9')).toBe(false);
    expect(PLANNED_PACKS.length).toBeGreaterThanOrEqual(5);
  });
  it('base64 slices decode exactly, so file SHA-256 matches', () => {
    const bytes = Buffer.from(Array.from({ length: 10_001 }, (_, i) => (i * 13) % 256));
    const h = nobleSha.create();
    const CH = 3 * 1000;
    for (let pos = 0; pos < bytes.length; pos += CH) h.update(base64ToBytes(bytes.subarray(pos, pos + CH).toString('base64')));
    expect(Buffer.from(h.digest()).toString('hex')).toBe(Buffer.from(nobleSha(bytes)).toString('hex'));
  });
});
