/** 1.1.3 chats list, search, export, stickers/emoji, wallpapers, statuses, prefs store, chat i18n completeness. */
import type { MeshMessage } from '@/types';
import { orderThreads, unreadBadge } from '@/features/chat/chatListOrder';
import { highlightRanges, matchesFilter, searchMessages } from '@/features/chat/chatSearch';
import { buildChatExport, exportFileName, exportLine, type ExportLabels } from '@/features/chat/chatExport';
import { STICKERS, isJumboEmoji, stickerById } from '@/features/chat/stickers';
import { EMOJI_CATEGORIES, categoryEmoji } from '@/features/chat/emojiCatalog';
import { WALLPAPERS, wallpaperFor } from '@/features/chat/wallpapers';
import { STATUS_COLORS, statusAgeLabel, statusColor } from '@/features/chat/statusColors';
import { blockKey, isBlocked, useChatPrefsStore } from '@/store/useChatPrefsStore';
import { freshStatuses, useStatusStore } from '@/store/useStatusStore';
import { CHAT_DICT, chatT, fill } from '@/i18n/chat';
import { chat_en } from '@/i18n/chat/en';

const T0 = new Date(2026, 10, 26, 9, 5).getTime();
const msg = (p: Partial<MeshMessage>): MeshMessage =>
  ({ id: p.id ?? `m${Math.random()}`, type: 'text', senderId: 1001, senderName: 'Aisha', timestampMs: T0, text: '', ...p }) as MeshMessage;

describe('chats list ordering', () => {
  const th = (id: string, sortMs: number, unread = 0) => ({ id, sortMs, unread });
  test('pinned first in pin order, archived split out, archived unread counted', () => {
    const r = orderThreads([th('a', 1), th('b', 5), th('c', 3), th('d', 9, 2)], ['c', 'a'], { d: true });
    expect(r.main.map((t) => t.id)).toEqual(['c', 'a', 'b']);
    expect(r.archived.map((t) => t.id)).toEqual(['d']);
    expect(r.archivedUnread).toBe(1);
  });
  test('mark-unread shows a dot only when nothing new arrived', () => {
    expect(unreadBadge(3, true)).toBe(3);
    expect(unreadBadge(0, true)).toBe(-1);
    expect(unreadBadge(0, false)).toBe(0);
  });
});

describe('search', () => {
  const all = [
    msg({ id: '1', text: 'Meet at Gate 79' }),
    msg({ id: '2', text: 'see https://maps.example/x', starred: true }),
    msg({ id: '3', type: 'photo', text: 'gate photo' }),
    msg({ id: '4', file: { name: 'visa.pdf', mime: 'application/pdf', size: 10 } as MeshMessage['file'] }),
    msg({ id: '5', poll: { q: 'Which gate?', o: ['A', 'B'], votes: {} } as MeshMessage['poll'] }),
  ];
  test('finds text, poll questions, file names; filters work', () => {
    expect(searchMessages(all, 'gate', 'all').map((m) => m.id)).toEqual(['1', '3', '5']);
    expect(searchMessages(all, '', 'starred').map((m) => m.id)).toEqual(['2']);
    expect(searchMessages(all, '', 'links').map((m) => m.id)).toEqual(['2']);
    expect(searchMessages(all, '', 'media').map((m) => m.id)).toContain('3');
    expect(searchMessages(all, 'visa', 'docs').map((m) => m.id)).toEqual(['4']);
    expect(searchMessages(all, '', 'all')).toEqual([]);
    expect(searchMessages(all, 'gate', 'all', (m) => m.id !== '1').map((m) => m.id)).toEqual(['3', '5']);
    expect(matchesFilter(all[0]!, 'media')).toBe(false);
  });
  test('highlight ranges', () => {
    expect(highlightRanges('Gate and gate', 'gate')).toEqual([[0, 4], [9, 13]]);
    expect(highlightRanges('abc', '')).toEqual([]);
  });
});

describe('export', () => {
  const L: ExportLabels = { header: 'RoamMesh chat: {title}', photo: 'photo', voice: 'voice', video: 'video', document: 'document', location: 'location', liveLocation: 'live location', contact: 'contact', poll: 'poll', sticker: 'sticker', viewOnce: 'view-once photo', deleted: 'This message was deleted', edited: 'edited', forwarded: 'Forwarded' };
  test('oldest first, rich kinds labelled, view-once content never exported', () => {
    const out = buildChatExport(
      [
        msg({ id: 'b', timestampMs: T0 + 60_000, viewOnce: { b64: 'SECRETB64', w: 1, h: 1 } as MeshMessage['viewOnce'] }),
        msg({ id: 'a', text: 'Salam', editedAtMs: T0 + 1 }),
      ],
      'Family',
      (m) => m.senderName ?? '?',
      L,
    );
    expect(out.split('\n')[0]).toBe('RoamMesh chat: Family');
    expect(out).toContain('[2026-11-26 09:05] Aisha: Salam (edited)');
    expect(out).toContain('<view-once photo>');
    expect(out).not.toContain('SECRETB64');
    expect(exportLine(msg({ deletedForAll: true, text: 'gone' }), 'A', L)).toContain('This message was deleted');
    expect(exportFileName('Hajj group / 2026', T0)).toBe('HajjUmrahChat_Hajj_group_2026_2026-11-26-09-05.txt');
    expect(exportFileName('عائلة', T0)).toMatch(/^HajjUmrahChat_عائلة_/);
  });
});

describe('stickers, emoji, wallpapers, statuses', () => {
  test('sticker ids are unique and wire-safe', () => {
    const ids = STICKERS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    ids.forEach((id) => expect(id).toMatch(/^[a-z0-9_]{1,24}$/));
    expect(stickerById('wave')?.art).toBeTruthy();
    expect(stickerById('nope')).toBeUndefined();
  });
  test('jumbo emoji only for 1-3 emoji with no text', () => {
    expect(isJumboEmoji('😂')).toBe(true);
    expect(isJumboEmoji('👍🏽❤️')).toBe(true);
    expect(isJumboEmoji('ok 👍')).toBe(false);
    expect(isJumboEmoji('😂😂😂😂')).toBe(false);
    expect(isJumboEmoji('')).toBe(false);
  });
  test('emoji categories and recents', () => {
    expect(EMOJI_CATEGORIES.length).toBe(7);
    expect(categoryEmoji('recent', ['😀'])).toEqual(['😀']);
    expect(categoryEmoji('food', []).length).toBeGreaterThan(10);
  });
  test('wallpapers have dark + light variants; unknown id = default', () => {
    expect(wallpaperFor(undefined, false)).toBeNull();
    expect(wallpaperFor('nope', true)).toBeNull();
    const w = WALLPAPERS[1]!;
    expect(wallpaperFor(w.id, true)?.bg).not.toBe(wallpaperFor(w.id, false)?.bg);
  });
  test('status colours and age', () => {
    expect(statusColor(99)).toBe(STATUS_COLORS[0]);
    expect(statusColor(3)).toBe(STATUS_COLORS[3]);
    expect(statusAgeLabel(T0, T0 + 5 * 60_000, '{n} min ago', '{n} h ago')).toBe('5 min ago');
    expect(statusAgeLabel(T0, T0 + 3 * 3_600_000, '{n} min ago', '{n} h ago')).toBe('3 h ago');
  });
});

describe('stores', () => {
  test('pin max 3, archive unpins, drafts, block keys, recent emoji', () => {
    const s = useChatPrefsStore.getState();
    expect(s.togglePinChat('a')).toBe('pinned');
    s.togglePinChat('b');
    s.togglePinChat('c');
    expect(useChatPrefsStore.getState().togglePinChat('d')).toBe('full');
    useChatPrefsStore.getState().setArchived('a', true);
    expect(useChatPrefsStore.getState().pinnedChats).toEqual(['c', 'b']); // newest pin on top (WhatsApp)
    expect(useChatPrefsStore.getState().archived.a).toBe(true);
    useChatPrefsStore.getState().setDraft('t1', 'hello');
    expect(useChatPrefsStore.getState().drafts.t1).toBe('hello');
    useChatPrefsStore.getState().setDraft('t1', '   ');
    expect(useChatPrefsStore.getState().drafts.t1).toBeUndefined();
    useChatPrefsStore.getState().setBlocked('g1', 1002, true);
    expect(isBlocked(useChatPrefsStore.getState().blocked, 'g1', 1002)).toBe(true);
    expect(isBlocked(useChatPrefsStore.getState().blocked, 'g2', 1002)).toBe(false);
    expect(blockKey(undefined, 5)).toBe('-:5');
    for (let i = 0; i < 40; i++) useChatPrefsStore.getState().pushRecentEmoji(i % 2 ? '😀' : '🙏');
    expect(useChatPrefsStore.getState().recentEmoji.slice(0, 2)).toEqual(['😀', '🙏']);
  });
  test('statuses expire after 24 h and seen-by is deduped', () => {
    const st = useStatusStore.getState();
    st.upsert({ sid: 'st_1', from: 1001, name: 'A', txt: 'hi', bg: 0, at: T0 }, T0);
    st.upsert({ sid: 'st_old', from: 1002, name: 'B', txt: 'old', bg: 0, at: T0 - 25 * 3_600_000 }, T0);
    expect(useStatusStore.getState().items.map((i) => i.sid)).toEqual(['st_1']);
    st.addSeenBy('st_1', 1003);
    st.addSeenBy('st_1', 1003);
    expect(useStatusStore.getState().seenBy.st_1).toEqual([1003]);
    expect(freshStatuses(useStatusStore.getState().items, T0 + 24 * 3_600_000)).toEqual([]);
  });
});

describe('chat i18n', () => {
  const keys = Object.keys(chat_en) as Array<keyof typeof chat_en>;
  const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  test('all 26 languages have every key with the same placeholders', () => {
    expect(Object.keys(CHAT_DICT)).toHaveLength(26);
    for (const [lang, dict] of Object.entries(CHAT_DICT)) {
      for (const k of keys) {
        expect(typeof dict[k]).toBe('string');
        expect(dict[k].trim().length).toBeGreaterThan(0);
        if (ph(dict[k]) !== ph(chat_en[k])) throw new Error(`${lang}.${k} placeholders`);
      }
    }
  });
  test('non-Latin locales do not leak English sentences', () => {
    const nonLatin = ['ar', 'ur', 'fa', 'ps', 'sd', 'bn', 'ru', 'zh', 'hi', 'ta', 'ml', 'kk'] as const;
    const longKeys = keys.filter((k) => chat_en[k].split(' ').length >= 4);
    for (const lang of nonLatin) {
      const d = CHAT_DICT[lang];
      const same = longKeys.filter((k) => d[k] === chat_en[k]);
      if (same.length) throw new Error(`${lang}: untranslated ${same.join(',')}`);
      for (const k of longKeys) {
        const latinWords = d[k].replace(/Hajj & Umrah Offline Chat|RoamMesh|Wi-Fi\/Nearby|Wi-Fi|Nearby|MB|mesh/g, '').match(/[A-Za-z]{4,}/g) ?? [];
        if (latinWords.length > 1) throw new Error(`${lang}.${k}: ${latinWords.join(' ')}`);
      }
    }
  });
  test('chatT and fill', () => {
    expect(chatT('ar').send).toBe('إرسال');
    expect(fill(chatT('en').pinnedBy, { name: 'Omar' })).toBe('Pinned by Omar');
    expect(fill('{a} {b}', { a: 1 })).toBe('1 {b}');
  });
});
