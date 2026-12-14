/**
 * §99 step 3, A20 (U035): "Listen" on the long-press menu of a received message, read aloud with the phone's own
 * text-to-speech through the existing speakNow(buildTtsText(...)). Never automatic, never in quiet mode, never for my
 * own messages, deleted messages or messages without text; a phone without TTS gets a clear message.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { MeshMessage } from '@/types';
import { canOfferListen, listenToMessage } from '@/features/chat/listenAction';
import { step3Strings } from '@/i18n/step3Strings';

const SELF = 1001;
const msg = (m: Partial<MeshMessage>) => ({ id: 'm1', type: 'text', senderId: 1002, senderName: 'Ahmed', timestampMs: 1, text: 'Meet at Gate 79', ...m }) as MeshMessage;

describe('A20: which messages offer Listen', () => {
  it('a received text message (or a voice note with its text) does', () => {
    expect(canOfferListen(msg({}), SELF)).toBe(true);
    expect(canOfferListen(msg({ type: 'voice', text: 'caption' }), SELF)).toBe(true);
  });
  it('my own, deleted, system or empty messages do not', () => {
    expect(canOfferListen(msg({ senderId: SELF }), SELF)).toBe(false);
    expect(canOfferListen(msg({ deletedForAll: true }), SELF)).toBe(false);
    expect(canOfferListen(msg({ type: 'system' }), SELF)).toBe(false);
    expect(canOfferListen(msg({ text: '   ' }), SELF)).toBe(false);
    expect(canOfferListen(msg({ text: undefined }), SELF)).toBe(false);
    expect(canOfferListen(msg({ viewOnce: { w: 1, h: 1 } }), SELF)).toBe(false);
  });
});

describe('A20: listenToMessage', () => {
  const template = 'Message from {name}: {text}';
  it('speaks "Message from {name}: {text}" with links and emoji removed', async () => {
    const speak = jest.fn(async () => true);
    const r = await listenToMessage({ m: msg({ text: 'Gate 79 🙂 https://x.y/z' }), template, quiet: false, speak });
    expect(r).toBe('started');
    expect(speak).toHaveBeenCalledWith('Message from Ahmed: Gate 79');
  });
  it('quiet mode: nothing is spoken', async () => {
    const speak = jest.fn(async () => true);
    expect(await listenToMessage({ m: msg({}), template, quiet: true, speak })).toBe('quiet_mode');
    expect(speak).not.toHaveBeenCalled();
  });
  it('empty text after cleaning: nothing is spoken', async () => {
    const speak = jest.fn(async () => true);
    expect(await listenToMessage({ m: msg({ text: 'https://only.link/x 🙂' }), template, quiet: false, speak })).toBe('empty_text');
    expect(speak).not.toHaveBeenCalled();
  });
  it('no text-to-speech on the phone: reported, not thrown', async () => {
    expect(await listenToMessage({ m: msg({}), template, quiet: false, speak: async () => false })).toBe('tts_unavailable');
    expect(await listenToMessage({ m: msg({}), template, quiet: false, speak: async () => { throw new Error('x'); } })).toBe('tts_unavailable');
  });
});

describe('A20: wiring and strings', () => {
  it('the thread long-press menu offers Listen through the helper and speakNow', () => {
    const src = fs.readFileSync(path.join(__dirname, '../app/(modals)/thread.tsx'), 'utf8');
    expect(src).toMatch(/canOfferListen\(m, selfId\)/);
    expect(src).toMatch(/key: 'listen'/);
    expect(src).toMatch(/elderlyAnnouncer\.speakNow\(/);
    expect(src).toMatch(/useAppStore\.getState\(\)\.quietMode/);
  });
  it('en/ar/ur strings exist and differ', () => {
    for (const k of ['listen', 'listenUnavailable', 'listenQuiet'] as const) {
      const v = ['en', 'ar', 'ur'].map((l) => step3Strings(l)[k]);
      for (const x of v) expect(x.trim().length).toBeGreaterThan(0);
      expect(new Set(v).size).toBe(3);
    }
  });
});
