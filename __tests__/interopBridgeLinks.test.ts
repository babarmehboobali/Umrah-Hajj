/**
 * Internet bridge link helpers (run in the Worker). No real tokens anywhere: the strings below are obviously fake.
 * Briar event fixture copied from briar-headless/README.md (public API documentation).
 */
import { buildLinkSend, isLinkOutbound, isLinkInbound, renderForMirror, type LinkOutbound } from '@/interop/bridge/linkProtocol';
import { signBridgeRequest } from '@/mesh/InternetBridge';
import { telegramSendMessage, parseTelegramUpdate, constantTimeEqual } from '@/interop/bridge/telegram';
import { matrixSendText, parseMatrixSync, matrixSyncUrl } from '@/interop/bridge/matrix';
import { buildDeltaChatEmail, parseInboundEmail } from '@/interop/bridge/deltachat';
import { briarSendMessage, parseBriarEvent } from '@/interop/bridge/briar';

const FAKE_TG = '123456:FAKE_TOKEN_FOR_TESTS_ONLY_xxxxxxxx';
const msg: LinkOutbound = { v: 1, net: 'telegram', msgId: 'msg_000000001', kind: 'text', from: 'Ali', text: 'At Bab al-Salam', mirror: 'grp_abcd', ts: 1 };
const mk = (ext: string) => `x_${ext.length}`;

describe('link protocol', () => {
  test('validation', () => {
    expect(isLinkOutbound(msg)).toBe(true);
    expect(isLinkOutbound({ ...msg, net: 'sms' })).toBe(false);
    expect(isLinkOutbound({ ...msg, text: '' })).toBe(false);
    expect(isLinkOutbound({ ...msg, text: 'x'.repeat(1001) })).toBe(false);
    expect(isLinkOutbound({ ...msg, msgId: 'a b' })).toBe(false);
    expect(isLinkOutbound({ ...msg, mirror: '../x' })).toBe(false);
    expect(isLinkInbound({ v: 1, net: 'matrix', extId: '$e', msgId: 'm', mirror: 'g', fromName: 'a', text: 't', ts: 1 })).toBe(true);
  });
  test('SOS is prefixed', () => {
    expect(renderForMirror({ kind: 'sos', from: 'Ali', text: 'lost' })).toBe('🆘 SOS — Ali: lost');
    expect(renderForMirror({ kind: 'text', from: 'Ali', text: 'ok' })).toBe('Ali: ok');
  });
  test('signed request uses the existing /v1 HMAC scheme', () => {
    const r = buildLinkSend(msg, 'test-key-not-real', 'inst1', 1000);
    expect(r.path).toBe('/v1/links/telegram/send');
    expect(r.headers['x-umb-sig']).toBe(signBridgeRequest('test-key-not-real', 'POST', '/v1/links/telegram/send', {}, 1000, 'inst1', r.body));
    expect(() => buildLinkSend({ ...msg, text: '' }, 'k', 'i', 1)).toThrow();
  });
});

describe('Telegram', () => {
  test('sendMessage request', () => {
    const r = telegramSendMessage(FAKE_TG, -100123, msg);
    expect(r.url).toBe(`https://api.telegram.org/bot${FAKE_TG}/sendMessage`);
    expect(JSON.parse(r.init.body)).toEqual({ chat_id: -100123, text: 'Ali: At Bab al-Salam', disable_web_page_preview: true });
    expect(() => telegramSendMessage('nope', 1, msg)).toThrow();
  });
  test('webhook update parsing', () => {
    const upd = { update_id: 1, message: { message_id: 9, date: 1700000000, chat: { id: -100123 }, from: { id: 5, is_bot: false, first_name: 'Fatima' }, text: 'Where are you?' } };
    const map = (c: string) => (c === '-100123' ? 'grp_abcd' : undefined);
    expect(parseTelegramUpdate(upd, map, mk)).toEqual({ v: 1, net: 'telegram', extId: '-100123:9', msgId: 'x_9', mirror: 'grp_abcd', fromName: 'Fatima', text: 'Where are you?', ts: 1700000000000 });
    expect(parseTelegramUpdate({ ...upd, message: { ...upd.message, from: { id: 1, is_bot: true } } }, map, mk)).toBeNull();
    expect(parseTelegramUpdate({ ...upd, message: { ...upd.message, chat: { id: 1 } } }, map, mk)).toBeNull();
    expect(parseTelegramUpdate({ edited_message: upd.message }, map, mk)).toBeNull();
  });
  test('constant-time compare', () => {
    expect(constantTimeEqual('abc', 'abc')).toBe(true);
    expect(constantTimeEqual('abc', 'abd')).toBe(false);
    expect(constantTimeEqual('abc', 'ab')).toBe(false);
  });
});

describe('Matrix', () => {
  test('send + sync', () => {
    const r = matrixSendText('https://matrix.example.org/', 'tok', '!room:example.org', 'txn1', { ...msg, kind: 'sos' });
    expect(r.url).toBe('https://matrix.example.org/_matrix/client/v3/rooms/!room%3Aexample.org/send/m.room.message/txn1');
    expect(r.init.method).toBe('PUT');
    expect(JSON.parse(r.init.body)).toEqual({ msgtype: 'm.notice', body: '🆘 SOS — Ali: At Bab al-Salam' });
    expect(() => matrixSendText('http://x', 't', '!r:x', '1', msg)).toThrow();
    expect(matrixSyncUrl('https://m.org', 's1', 0)).toBe('https://m.org/_matrix/client/v3/sync?timeout=0&since=s1');
    const sync = {
      next_batch: 's2',
      rooms: {
        join: {
          '!room:example.org': {
            timeline: {
              events: [
                { type: 'm.room.message', sender: '@bot:example.org', event_id: '$a', content: { msgtype: 'm.text', body: 'echo' } },
                { type: 'm.room.message', sender: '@zaid:example.org', event_id: '$b', origin_server_ts: 5, content: { msgtype: 'm.text', body: 'hello' } },
                { type: 'm.room.message', sender: '@zaid:example.org', event_id: '$c', content: { msgtype: 'm.image', body: 'x.png' } },
                { type: 'm.reaction', sender: '@zaid:example.org', event_id: '$d', content: {} },
              ],
            },
          },
          '!other:example.org': { timeline: { events: [{ type: 'm.room.message', sender: '@q:x', event_id: '$e', content: { msgtype: 'm.text', body: 'no' } }] } },
        },
      },
    };
    const r2 = parseMatrixSync(sync, '@bot:example.org', (id) => (id === '!room:example.org' ? 'grp_abcd' : undefined), mk);
    expect(r2.next).toBe('s2');
    expect(r2.messages).toEqual([{ v: 1, net: 'matrix', extId: '$b', msgId: 'x_2', mirror: 'grp_abcd', fromName: '@zaid:example.org', text: 'hello', ts: 5 }]);
    expect(parseMatrixSync(null, '', () => 'g', mk)).toEqual({ next: null, messages: [] });
  });
});

describe('Delta Chat / e-mail', () => {
  test('RFC 5322 message with Chat-Version header round-trips through the inbound parser', () => {
    const raw = buildDeltaChatEmail('link@umrah.example', 'family@example.com', { ...msg, kind: 'sos', text: 'مدد چاہیے' }, new Date(Date.UTC(2026, 10, 24, 12)));
    expect(raw).toContain('\r\nChat-Version: 1.0\r\n');
    expect(raw).toContain('Message-ID: <msg_000000001@umrah.example>');
    expect(raw).toContain('Date: Tue, 24 Nov 2026 12:00:00 +0000');
    expect(raw).toContain('Content-Transfer-Encoding: base64');
    const parsed = parseInboundEmail(raw, 'link@umrah.example', 'grp_abcd', mk)!;
    expect(parsed.text).toBe('🆘 SOS — Ali: مدد چاہیے');
    expect(parsed.ts).toBe(Date.UTC(2026, 10, 24, 12));
    expect(() => buildDeltaChatEmail('bad', 'family@example.com', msg, new Date())).toThrow();
  });
  test('inbound quoted-printable and rejects html/multipart', () => {
    const qp = 'From: a@b.co\r\nMessage-ID: <1@b.co>\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nSalam =\r\nalaikum =E2=9C=94\r\n';
    expect(parseInboundEmail(qp, 'a@b.co', 'g', mk)!.text).toBe('Salam alaikum ✔');
    expect(parseInboundEmail('Content-Type: text/html\r\n\r\n<b>x</b>', 'a@b.co', 'g', mk)).toBeNull();
    expect(parseInboundEmail('no body separator', 'a@b.co', 'g', mk)).toBeNull();
  });
});

describe('Briar headless gateway', () => {
  test('send request', () => {
    const r = briarSendMessage('https://briar-gw.example/', 'tok', 1, msg);
    expect(r.url).toBe('https://briar-gw.example/v1/messages/1');
    expect(JSON.parse(r.init.body)).toEqual({ text: 'Ali: At Bab al-Salam' });
    expect(r.init.headers.authorization).toBe('Bearer tok');
    expect(() => briarSendMessage('http://127.0.0.1:7000', 't', 1, msg)).toThrow();
    expect(() => briarSendMessage('https://x', 't', 0, msg)).toThrow();
  });
  test('README websocket event', () => {
    const readmeEvent = JSON.stringify({
      data: { contactId: 1, groupId: 'oRRvCri85UE2XGcSloAKt/u8JDcMkmDc26SOMouxr4U=', id: 'JBc+ogQIok/yr+7XtxN2iQgNfzw635mHikNaP5QOEVs=', local: false, read: false, seen: false, sent: false, text: 'Test Message', timestamp: 1537389146088, type: 'PrivateMessage' },
      name: 'ConversationMessageReceivedEvent',
      type: 'event',
    });
    expect(parseBriarEvent(readmeEvent, (c) => (c === 1 ? 'grp_abcd' : undefined), mk)).toEqual({
      v: 1, net: 'briar', extId: 'JBc+ogQIok/yr+7XtxN2iQgNfzw635mHikNaP5QOEVs=', msgId: 'x_44', mirror: 'grp_abcd', fromName: 'Briar #1', text: 'Test Message', ts: 1537389146088,
    });
    expect(parseBriarEvent(readmeEvent.replace('"local":false', '"local":true'), () => 'g', mk)).toBeNull();
    expect(parseBriarEvent(readmeEvent, () => undefined, mk)).toBeNull();
    expect(parseBriarEvent('{', () => 'g', mk)).toBeNull();
  });
});
