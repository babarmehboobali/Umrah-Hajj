/** 1.1.3 WhatsApp-parity chat: wire parsers, authority rules, graceful fallback text. */
import {
  RICH_VERSION, VIEW_ONCE_MAX_B64, LIVE_MAX_MS, applyBallot, bulkFallbackText, canApplyLiveUpdate, canApplyPin,
  canReportViewOnceOpened, formatBytes, isLiveActive, isStatusFresh, isValidCoord, normaliseBallot, parseBulkMeta,
  parseLiveMeta, parsePollMeta, parseRichCtrl, parseStickerId, parseViewOnce, pollFallbackText, shouldServeMediaRequest,
  tallyPoll, STATUS_TTL_MS,
} from '@/mesh/ChatRich';
import { parseChatCtrlBody, parseChatMeta } from '@/mesh/ChatControl';

const KEY = 'A'.repeat(43) + '=';
const T0 = 1_780_000_000_000;

describe('polls', () => {
  test('parsePollMeta trims, dedupes options, needs a question and 2 options', () => {
    expect(parsePollMeta({ q: ' Lunch? ', o: ['Rice', 'rice', 'Bread', ''] })).toEqual({ q: 'Lunch?', o: ['Rice', 'Bread'] });
    expect(parsePollMeta({ q: 'x', o: ['only'] })).toBeNull();
    expect(parsePollMeta({ q: '', o: ['a', 'b'] })).toBeNull();
    expect(parsePollMeta({ q: 'm', o: ['a', 'b'], multi: true })?.multi).toBe(true);
    expect(parsePollMeta({ q: 'm', o: Array.from({ length: 30 }, (_, i) => `o${i}`) })?.o).toHaveLength(12);
    expect(parsePollMeta('nope')).toBeNull();
  });

  test('fallback text lists numbered options for older apps', () => {
    expect(pollFallbackText({ q: 'Where?', o: ['Gate A', 'Gate B'] })).toBe('📊 Where?\n1. Gate A\n2. Gate B');
  });

  test('ballots: single choice enforced, out-of-range rejected, one ballot per voter, empty withdraws', () => {
    expect(normaliseBallot([1], 3, false)).toEqual([1]);
    expect(normaliseBallot([0, 2], 3, false)).toBeNull();
    expect(normaliseBallot([2, 0, 2], 3, true)).toEqual([0, 2]);
    expect(normaliseBallot([3], 3, true)).toBeNull();
    expect(normaliseBallot('1', 3, true)).toBeNull();
    let v = applyBallot(undefined, 1001, [0]);
    v = applyBallot(v, 1002, [1]);
    v = applyBallot(v, 1001, [1]);
    expect(tallyPoll(3, v)).toEqual({ counts: [0, 2, 0], voters: 2, leaders: [1] });
    v = applyBallot(v, 1002, []);
    expect(tallyPoll(3, v).voters).toBe(1);
    expect(tallyPoll(2, {}).leaders).toEqual([]);
  });
});

describe('view once', () => {
  test('accepts small base64 only', () => {
    expect(parseViewOnce({ b64: 'QUJDREVGR0hJSktMTU5PUA==', w: 640, h: 480 })).toEqual({ b64: 'QUJDREVGR0hJSktMTU5PUA==', w: 640, h: 480 });
    expect(parseViewOnce({ b64: 'A'.repeat(VIEW_ONCE_MAX_B64 + 4) })).toBeNull();
    expect(parseViewOnce({ b64: '<script>alert(1)</script>' })).toBeNull();
  });
  test('only the recipient can report it opened, only to the author', () => {
    const orig = { senderId: 1001, toId: 1002 };
    expect(canReportViewOnceOpened(orig, 1002, 1001)).toBe(true);
    expect(canReportViewOnceOpened(orig, 1003, 1001)).toBe(false);
    expect(canReportViewOnceOpened(orig, 1001, 1001)).toBe(false);
    expect(canReportViewOnceOpened(orig, 1002, 1009)).toBe(false);
  });
});

describe('live location', () => {
  test('duration is capped at 8 h', () => {
    expect(parseLiveMeta({ until: T0 + 60 * 60_000 }, T0)).toEqual({ until: T0 + 3_600_000 });
    expect(parseLiveMeta({ until: T0 + LIVE_MAX_MS + 10 * 60_000 }, T0)).toBeNull();
    expect(parseLiveMeta({ until: T0 - 1 }, T0)).toBeNull();
  });
  test('only the author can move or stop it, and not after expiry', () => {
    const orig = { senderId: 1001, liveUntil: T0 + 3_600_000 };
    expect(canApplyLiveUpdate(orig, 1001, T0 + 60_000)).toBe(true);
    expect(canApplyLiveUpdate(orig, 1002, T0 + 60_000)).toBe(false);
    expect(canApplyLiveUpdate(orig, 1001, T0 + 3 * 3_600_000)).toBe(false);
    expect(canApplyLiveUpdate({ ...orig, ended: true }, 1001, T0 + 1)).toBe(false);
    expect(isLiveActive({ until: T0 + 10 }, T0)).toBe(true);
    expect(isLiveActive({ until: T0 + 10, ended: true }, T0)).toBe(false);
    expect(isValidCoord(21.42, 39.82)).toBe(true);
    expect(isValidCoord(91, 0)).toBe(false);
    expect(isValidCoord(NaN, 0)).toBe(false);
  });
});

describe('stickers, big media, statuses', () => {
  test('sticker ids are short safe slugs', () => {
    expect(parseStickerId('wave')).toBe('wave');
    expect(parseStickerId('../etc')).toBeNull();
    expect(parseStickerId('A'.repeat(30))).toBeNull();
  });
  test('bulk announce enforces the 3 MB cap, key format and video mime', () => {
    const ok = { k: 'video', name: 'clip.mp4', mime: 'video/mp4', size: 2_000_000, n: 200, key: KEY, dur: 20 };
    expect(parseBulkMeta(ok)).toMatchObject({ k: 'video', size: 2_000_000, n: 200, dur: 20 });
    expect(parseBulkMeta({ ...ok, size: 4 * 1024 * 1024 })).toBeNull();
    expect(parseBulkMeta({ ...ok, key: 'short' })).toBeNull();
    expect(parseBulkMeta({ ...ok, mime: 'application/pdf' })).toBeNull();
    expect(parseBulkMeta({ ...ok, k: 'doc', mime: 'application/pdf', name: 'a.pdf' })?.k).toBe('doc');
    expect(parseBulkMeta({ ...ok, n: 5000 })).toBeNull();
  });
  test('fallback text carries the sender-language hint', () => {
    expect(formatBytes(2_097_152)).toBe('2.0 MB');
    expect(bulkFallbackText({ k: 'doc', name: 'visa.pdf', size: 52_000 }, 'تحديث')).toBe('📎 visa.pdf · 51 KB\nتحديث');
  });
  test('status freshness is 24 h and future timestamps beyond skew are rejected', () => {
    expect(isStatusFresh(T0, T0 + STATUS_TTL_MS - 1)).toBe(true);
    expect(isStatusFresh(T0, T0 + STATUS_TTL_MS)).toBe(false);
    expect(isStatusFresh(T0 + 10 * 60_000, T0)).toBe(false);
  });
  test('media re-send requests are rate limited to once a minute', () => {
    expect(shouldServeMediaRequest(undefined, T0)).toBe(true);
    expect(shouldServeMediaRequest(T0, T0 + 30_000)).toBe(false);
    expect(shouldServeMediaRequest(T0, T0 + 60_000)).toBe(true);
  });
});

describe('rich chat_ctrl kinds', () => {
  test('parses each kind and rejects junk', () => {
    expect(parseRichCtrl({ k: 'vote', id: 'ctrl_1', tid: 'msg_1', ch: [1, 1, 0], at: T0, rv: RICH_VERSION })).toEqual({ k: 'vote', id: 'ctrl_1', tid: 'msg_1', ch: [1, 0], at: T0 });
    expect(parseRichCtrl({ k: 'pin', id: 'ctrl_1', tid: 'msg_1', rm: true, at: T0 })).toMatchObject({ rm: true });
    expect(parseRichCtrl({ k: 'live', id: 'ctrl_1', tid: 'msg_1', lat: 21.4, lng: 39.8, at: T0 })).toMatchObject({ lat: 21.4 });
    expect(parseRichCtrl({ k: 'live', id: 'ctrl_1', tid: 'msg_1', lat: 200, lng: 39.8, at: T0 })).toBeNull();
    expect(parseRichCtrl({ k: 'status', id: 'ctrl_1', sid: 'st_1', txt: ' hi ', bg: 99, at: T0 })).toMatchObject({ txt: 'hi', bg: 0 });
    expect(parseRichCtrl({ k: 'status', id: 'ctrl_1', sid: 'st_1', rm: true, at: T0 })).toMatchObject({ rm: true });
    expect(parseRichCtrl({ k: 'st_seen', id: 'ctrl_1', sid: 'st_1', at: T0 })).toMatchObject({ k: 'st_seen' });
    expect(parseRichCtrl({ k: 'vote', id: 'ctrl_1', tid: 'msg_1', ch: [99], at: T0 })).toBeNull();
    expect(parseRichCtrl({ k: 'rm_rf', id: 'ctrl_1', tid: 'msg_1', at: T0 })).toBeNull();
    expect(parseRichCtrl({ k: 'pin', id: 'ctrl_1', tid: 'msg_1', at: T0, rv: 1 })).toBeNull();
    expect(parseRichCtrl(null)).toBeNull();
  });

  test('older parsers ignore the new kinds and the new meta fields (graceful degradation)', () => {
    // The 1.1.2 chat_ctrl parser returns null for unknown k — old phones simply drop these frames.
    for (const k of ['vote', 'pin', 'live', 'vo_open', 'mreq', 'status', 'st_seen']) {
      expect(parseChatCtrlBody({ k, id: 'ctrl_1', tid: 'msg_1', sid: 'st_1', at: T0 })).toBeNull();
    }
    // Rich `chat` payload keys are unknown extras for the 1.1.2 meta parser: it must not throw.
    expect(() => parseChatMeta({ poll: { q: 'x', o: ['a', 'b'] }, vo: { b64: 'x' }, live: { until: T0 }, stk: 'wave', bulk: { k: 'video' } })).not.toThrow();
  });

  test('pin-for-everyone authority', () => {
    expect(canApplyPin({ isGroup: false, participants: [1001, 1002] }, 1002)).toBe(true);
    expect(canApplyPin({ isGroup: false, participants: [1001, 1002] }, 1003)).toBe(false);
    expect(canApplyPin({ isGroup: true, admins: [1001] }, 1002)).toBe(false);
    expect(canApplyPin({ isGroup: true, admins: [1001] }, 1001)).toBe(true);
    expect(canApplyPin({ isGroup: true, admins: [] }, 1002)).toBe(true);
  });
});
