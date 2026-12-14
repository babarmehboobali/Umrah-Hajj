import {
  DELETE_WINDOW_MS,
  EDIT_WINDOW_MS,
  canApplyDeleteForAll,
  canApplyEdit,
  extractOfflineUrls,
  isChatCtrlBody,
  parseChatCtrlBody,
  parseChatMeta,
  parseMentionTokens,
} from '@/mesh/ChatControl';
import { DtnRelayCache, MAX_DTN_FRAMES } from '@/mesh/DtnRelayCache';
import { ACKED_CHANNELS, DEFAULT_TTL, makeFrame, type WireFrame } from '@/mesh/MeshProtocol';
import { channelPriority } from '@/mesh/RelayPolicy';

describe('chat_ctrl wire helpers', () => {
  const orig = { senderId: 1001, ts: 1_000_000 };

  test('edit and delete are sender-verified and windowed', () => {
    expect(canApplyEdit(orig, 1001, orig.ts + 60_000)).toBe(true);
    expect(canApplyEdit(orig, 1001, orig.ts + EDIT_WINDOW_MS)).toBe(true);
    expect(canApplyEdit(orig, 1001, orig.ts + EDIT_WINDOW_MS + 1)).toBe(false);
    expect(canApplyEdit(orig, 2002, orig.ts + 1_000)).toBe(false);
    expect(canApplyDeleteForAll(orig, 1001, orig.ts + DELETE_WINDOW_MS)).toBe(true);
    expect(canApplyDeleteForAll(orig, 1001, orig.ts + DELETE_WINDOW_MS + 1)).toBe(false);
    expect(canApplyDeleteForAll(orig, 2002, orig.ts + 1_000)).toBe(false);
  });

  test('isChatCtrlBody and parseChatCtrlBody accept k=edit|del|react and ignore unknown types', () => {
    const raw = { k: 'edit', id: 'ctrl_ab12', tid: 'msg_hello', txt: 'updated', at: orig.ts + 10 };
    expect(isChatCtrlBody(raw)).toBe(true);
    expect(parseChatCtrlBody(raw)).toEqual({ k: 'edit', id: 'ctrl_ab12', tid: 'msg_hello', txt: 'updated', at: orig.ts + 10 });
    expect(isChatCtrlBody({ k: 'del', id: 'ctrl_del1', tid: 'msg_hello', at: orig.ts + 10 })).toBe(true);
    expect(isChatCtrlBody({ k: 'react', id: 'ctrl_r001', tid: 'msg_hello', em: '👍', at: orig.ts + 10 })).toBe(true);
    expect(parseChatCtrlBody({ k: 'pin', id: 'ctrl_x001', tid: 'msg_hello', at: orig.ts + 10 })).toBeNull();
    expect(isChatCtrlBody({ k: 'edit', id: 'x', tid: 'y', txt: 'z', at: 1 })).toBe(false);
    const long = { k: 'edit', id: 'ctrl_ab13', tid: 'msg_hello', txt: 'x'.repeat(2500), at: orig.ts };
    expect(isChatCtrlBody(long)).toBe(true);
    expect(long.txt.length).toBe(2500); // type guard must not mutate
    const parsed = parseChatCtrlBody(long);
    expect(parsed?.k).toBe('edit');
    expect(parsed && parsed.k === 'edit' ? parsed.txt.length : 0).toBe(2000);
  });

  test('parseChatMeta keeps optional rich fields and drops junk', () => {
    const meta = parseChatMeta({
      fwd: true,
      mentions: [1001, 1001, 0, 2002],
      expSec: 86400,
      loc: { lat: 21.4225, lng: 39.8262, label: 'Kaaba' },
      contact: { memberId: 1001, name: 'Ali' },
      file: { name: 'note.txt', mime: 'text/plain', size: 12, dataB64: 'aGVsbG8=' },
      extra: 'ignore',
    });
    expect(meta.fwd).toBe(true);
    expect(meta.mentions).toEqual([1001, 2002]);
    expect(meta.expSec).toBe(86400);
    expect(meta.loc).toEqual({ lat: 21.4225, lng: 39.8262, label: 'Kaaba' });
    expect(meta.contact?.name).toBe('Ali');
    expect(meta.file?.name).toBe('note.txt');
    expect(parseChatMeta({ expSec: 123 }).expSec).toBeUndefined();
    expect(parseChatMeta({ loc: { lat: 200, lng: 0 } }).loc).toBeUndefined();
  });

  test('extractOfflineUrls is pure and parseMentionTokens is unique and ordered', () => {
    const urls = extractOfflineUrls('See www.example.com/hajj and https://smartpathapps.com/app. Thanks.');
    expect(urls.map((u) => u.host)).toEqual(['www.example.com', 'smartpathapps.com']);
    expect(urls[0]?.url.startsWith('https://')).toBe(true);
    expect(parseMentionTokens('Hello @Ali and @sara and @Ali again')).toEqual(['Ali', 'sara']);
  });

  test('chat_ctrl is an acked default-TTL channel with chat relay priority', () => {
    expect(ACKED_CHANNELS.has('chat_ctrl')).toBe(true);
    expect(makeFrame('frame_ctrl_0001', 7, 'chat_ctrl', {}).ttl).toBe(DEFAULT_TTL);
    expect(channelPriority('chat_ctrl')).toBe(channelPriority('chat'));
  });
});

describe('DtnRelayCache', () => {
  const frame = (id: string, ch: WireFrame['ch'] = 'chat', ttl = 3): WireFrame =>
    makeFrame(id.padEnd(16, '0'), 42, ch, { sealed: true }, ttl);

  test('skips heavy/ephemeral foreign frames, evicts oldest non-SOS first, and honors flush cooldown', () => {
    const cache = new DtnRelayCache();
    const now = 5_000_000;
    expect(cache.add(frame('typing_1', 'typing'), true, now)).toBe(false);
    expect(cache.add(frame('voice__1', 'voice'), true, now)).toBe(false);
    expect(cache.add(frame('chat___1', 'chat'), true, now)).toBe(true);
    expect(cache.add(frame('voice__2', 'voice'), false, now)).toBe(true);
    expect(cache.size).toBe(2);

    for (let i = 0; i < MAX_DTN_FRAMES; i++) {
      cache.add(frame(`f${String(i).padStart(15, '0')}`, i === 0 ? 'sos' : 'chat'), false, now + i);
    }
    expect(cache.size).toBe(MAX_DTN_FRAMES);
    const due = cache.due(now + 100, 12);
    expect(due[0]?.frame.ch).toBe('sos');
    cache.markFlushed(due[0]!.frame.id, now + 100);
    expect(cache.due(now + 100 + 1_000, 12).some((d) => d.frame.id === due[0]!.frame.id)).toBe(false);
    expect(cache.due(now + 100 + 15_000, 12).some((d) => d.frame.id === due[0]!.frame.id)).toBe(true);
  });
});
