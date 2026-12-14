/**
 * v11.4.2 look pass: status / SOS / delivery copy helpers, and the new strings in all 26 locales.
 */
import {
  nearbyChatState,
  connectionBadge,
  threadNearbyMembersLine,
  formatLastSeenTime,
} from '@/features/status/nearbyChatStatus';
import { formatSosProgress, sosProgress } from '@/features/status/sosProgress';
import { simpleDelivery } from '@/features/status/deliveryCopy';
import { t } from '@/i18n/translations';
import { sortMessagesNewestFirst } from '@/mesh/ChatModel';
import { floorLabel } from '@/features/status/floorLabel';
import { isolateLtrRuns } from '@/features/status/ltrIsolate';

const LANGS = ['ar','az','bn','bs','de','en','es','fa','fr','ha','hi','id','kk','ml','ms','ps','ru','sd','so','sq','sw','ta','tr','ur','uz','zh'] as const;

describe('nearby chat status', () => {
  test('three states', () => {
    expect(nearbyChatState(false, 0)).toBe('off');
    expect(nearbyChatState(false, 4)).toBe('off');
    expect(nearbyChatState(true, 0)).toBe('on_none');
    expect(nearbyChatState(true, 3)).toBe('on_count');
  });
  test('connection badge prefers connected, then last seen, else no connection', () => {
    expect(connectionBadge({ radioOn: true, connected: true, lastSeenMs: 1 })).toBe('connected');
    expect(connectionBadge({ radioOn: true, connected: false, lastSeenMs: 1_700_000_000_000 })).toBe('last_seen');
    expect(connectionBadge({ radioOn: false, connected: false })).toBe('no_connection');
  });
  test('thread header fills both counts', () => {
    expect(threadNearbyMembersLine('{nearby} nearby · {members} members', 0, 4)).toBe('0 nearby · 4 members');
  });
  test('last-seen time is HH:MM-like', () => {
    const s = formatLastSeenTime(Date.parse('2026-11-25T09:05:00+05:00'), Date.now(), 'en-GB');
    expect(s).toMatch(/\d{1,2}:\d{2}/);
  });
});

describe('SOS progress', () => {
  test('inactive → null', () => {
    expect(sosProgress({ active: false, lastLinks: 2, ackedNames: ['A'] })).toBeNull();
  });
  test('waiting / forwarded / acknowledged, no invented data', () => {
    expect(sosProgress({ active: true, lastLinks: 0, ackedNames: [] })?.kind).toBe('waiting');
    expect(sosProgress({ active: true, lastLinks: 3, ackedNames: [] })).toEqual({ kind: 'forwarded', count: 3 });
    const ack = sosProgress({ active: true, lastLinks: 3, ackedNames: ['Ayesha', 'Abba'] });
    expect(ack).toEqual({ kind: 'acknowledged', count: 2, names: ['Ayesha', 'Abba'] });
  });
  test('formats with the provided copy', () => {
    const copy = { waiting: 'Waiting for a connection', forwarded: 'Forwarded to {count} nearby phones', ack: 'Acknowledged by {name}' };
    expect(formatSosProgress({ kind: 'waiting' }, copy)).toBe('Waiting for a connection');
    expect(formatSosProgress({ kind: 'forwarded', count: 2 }, copy)).toBe('Forwarded to 2 nearby phones');
    expect(formatSosProgress({ kind: 'acknowledged', count: 1, names: ['Bilal'] }, copy)).toBe('Acknowledged by Bilal');
  });
});

describe('delivery copy', () => {
  test('pending is waiting; sent without ack is relay; only a real ack is delivered', () => {
    expect(simpleDelivery('not_sent')).toBe('waiting');
    expect(simpleDelivery('sent_waiting')).toBe('relay');
    expect(simpleDelivery('partial')).toBe('delivered');
    expect(simpleDelivery('delivered')).toBe('delivered');
    expect(simpleDelivery('expired')).toBe('expired');
  });
});

describe('chat list is newest-first (nearest the composer on an inverted list)', () => {
  test('sorts by timestamp descending', () => {
    const rows = sortMessagesNewestFirst([
      { id: 'a', timestampMs: 100 },
      { id: 'c', timestampMs: 300 },
      { id: 'b', timestampMs: 200 },
    ]);
    expect(rows.map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('look-pass strings exist in all 26 locales', () => {
  test.each(LANGS)('%s', (lang) => {
    const s = t(lang as never);
    expect(s.nearbyChatOff.trim().length).toBeGreaterThan(0);
    expect(s.nearbyChatTurnOn.trim().length).toBeGreaterThan(0);
    expect(s.sosTitle).not.toMatch(/Emergency SOS & lost card/);
    expect(s.sosStartButton.toLowerCase()).not.toMatch(/broadcast emergency sos/);
    expect(s.sosDisclaimer.trim().length).toBeGreaterThan(20);
    expect(s.chatsRequestsSub).not.toBe('');
    expect(s.emergencyHelpRow.trim().length).toBeGreaterThan(0);
    expect(s.linkedNetIntro.trim().length).toBeGreaterThan(10);
    expect(s.tawafHideOptions.trim().length).toBeGreaterThan(0);
  });
  test('English status and SOS copy match the look brief', () => {
    const s = t('en');
    expect(s.nearbyChatOff).toBe('Nearby chat is off');
    expect(s.nearbyChatTurnOn).toBe('Turn on');
    expect(s.sosTitle).toBe('Emergency help');
    expect(s.sosStartButton).toBe('Send SOS to my group');
    expect(s.sosDisclaimer).toMatch(/does not contact police/);
    expect(s.threadHeaderNearbyMembers).toBe('{nearby} nearby · {members} members');
  });
  test('Urdu Nearby label and requests subtitle', () => {
    expect(t('ur').tabRadar).toBe('آس پاس');
    expect(t('ur').chatsRequestsSub).toBe('قریبی فونز اور منسلک نیٹ ورکس کی درخواستیں قبول یا مسترد کریں');
  });
  test('chatsRequestsSub is no longer leftover English in translated locales', () => {
    for (const lang of ['ar', 'fa', 'fr', 'de', 'tr', 'id', 'hi', 'zh'] as const) {
      expect(t(lang).chatsRequestsSub).not.toBe(t('en').chatsRequestsSub);
    }
  });
});

describe('floor labels and LTR isolation', () => {
  const copy = { floorGround: 'Ground', floorN: 'Floor {n}', floorRoof: 'Roof' };
  test('G / 1F / ROOF', () => {
    expect(floorLabel('G', copy)).toBe('Ground');
    expect(floorLabel('1F', copy)).toBe('Floor 1');
    expect(floorLabel('2F', copy)).toBe('Floor 2');
    expect(floorLabel('ROOF', copy)).toBe('Roof');
  });
  test('wraps Latin and digits in LTR isolates', () => {
    const out = isolateLtrRuns('گروپ کو بتائیں: 0 of 7 rounds');
    expect(out).toContain('\u2066');
    expect(out).toContain('0');
    expect(out).toContain('7');
  });
});
