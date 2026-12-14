jest.mock('expo-speech', () => ({ speak: jest.fn((_t: string, o: { onDone?: () => void }) => o?.onDone?.()), stop: jest.fn() }), { virtual: true });
import {
  AnnounceQueue,
  ANNOUNCE_MAX_QUEUE,
  REMINDER_INTERVAL_MS,
  REMINDER_WINDOW_MS,
  buildTtsText,
  elderlyAnnouncer,
  shouldRemind,
  ttsLanguageTag,
} from '../src/engines/ElderlyAnnouncer';

describe('v11.2.0 elderly listening', () => {
  it('builds a clean spoken line', () => {
    expect(buildTtsText('Message from {name}: {text}', 'Ahmed', 'Meet at gate 79 🙂 https://x.y/z')).toBe('Message from Ahmed: Meet at gate 79');
    const long = buildTtsText('{name}: {text}', 'A', 'x'.repeat(500), 50);
    expect(long.length).toBeLessThanOrEqual(53);
    expect(long.endsWith('…')).toBe(true);
  });
  it('queue dedupes, ignores empty text and drops text before voice when full', () => {
    const q = new AnnounceQueue();
    expect(q.enqueue({ kind: 'voice', id: 'v1', senderName: 'A' })).toBe(true);
    expect(q.enqueue({ kind: 'voice', id: 'v1', senderName: 'A' })).toBe(false);
    expect(q.enqueue({ kind: 'text', id: 't0', senderName: 'A', text: '  ' })).toBe(false);
    for (let i = 0; i < ANNOUNCE_MAX_QUEUE + 5; i++) q.enqueue({ kind: 'text', id: `t${i + 1}`, senderName: 'A', text: 'hi' });
    expect(q.size).toBe(ANNOUNCE_MAX_QUEUE);
    expect(q.next()?.id).toBe('v1');
  });
  it('reminds every 30 s for at most 3 minutes', () => {
    const t0 = 1_000_000;
    expect(shouldRemind(null, 0, t0)).toBe(false);
    expect(shouldRemind(t0, 0, t0)).toBe(true);
    expect(shouldRemind(t0, t0, t0 + REMINDER_INTERVAL_MS - 1)).toBe(false);
    expect(shouldRemind(t0, t0, t0 + REMINDER_INTERVAL_MS)).toBe(true);
    expect(shouldRemind(t0, t0, t0 + REMINDER_WINDOW_MS + 1)).toBe(false);
  });
  it('maps languages to speech voices', () => {
    expect(ttsLanguageTag('ur')).toBe('ur-PK');
    expect(ttsLanguageTag('xx')).toBe('en-US');
  });
  it('respects elderly off, quiet mode and the read-aloud switch', async () => {
    const speech = require('expo-speech');
    const env = { enabled: () => true, autoPlayVoice: () => true, readAloud: () => true, quiet: () => false, busy: () => false, language: () => 'en' as const, template: () => 'Message from {name}: {text}', markPlayed: jest.fn() };
    elderlyAnnouncer.configure({ ...env, quiet: () => true });
    elderlyAnnouncer.offerText({ kind: 'text', id: 'q1', senderName: 'A', text: 'hello' });
    elderlyAnnouncer.configure({ ...env, readAloud: () => false });
    elderlyAnnouncer.offerText({ kind: 'text', id: 'q2', senderName: 'A', text: 'hello' });
    expect(speech.speak).not.toHaveBeenCalled();
    elderlyAnnouncer.configure(env);
    elderlyAnnouncer.offerText({ kind: 'text', id: 'q3', senderName: 'Bilal', text: 'Gate 79' });
    await new Promise((r) => setTimeout(r, 10));
    expect(speech.speak).toHaveBeenCalledWith('Message from Bilal: Gate 79', expect.objectContaining({ language: 'en-US' }));
  });
});
