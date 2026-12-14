/**
 * Relay audit H3: foreign-thread replies are never shown as sent when nothing was transmitted, and a BitChat reply
 * (a public broadcast) is sent only after the user confirms it is public.
 */
import * as fs from 'fs';
import * as path from 'path';
import { foreignReplyMode, sendForeignReply } from '@/interop/contacts/foreignReply';
import { connectivityStrings } from '@/i18n/connectivityStrings';

const deps = (over: Partial<{ confirm: boolean; post: boolean | Error }> = {}) => {
  const sent: string[] = [];
  const posted: string[] = [];
  return {
    sent,
    posted,
    d: {
      confirmPublic: async () => over.confirm ?? true,
      postBitchat: async (t: string) => {
        posted.push(t);
        if (over.post instanceof Error) throw over.post;
        return over.post ?? true;
      },
      appendSent: (t: string) => sent.push(t),
    },
  };
};

describe('H3: honest foreign replies', () => {
  it('only BitChat can reply, and only as a public broadcast', () => {
    expect(foreignReplyMode('bitchat')).toBe('public_broadcast');
    for (const n of ['nostr', 'telegram', 'matrix', 'deltachat', 'briar'] as const) expect(foreignReplyMode(n)).toBe('unavailable');
  });

  it('a Nostr / Worker-network reply is never transmitted nor recorded as sent', async () => {
    for (const n of ['nostr', 'telegram', 'matrix', 'deltachat', 'briar'] as const) {
      const x = deps();
      expect(await sendForeignReply(n, 'salam', x.d)).toBe('unavailable');
      expect(x.sent).toEqual([]);
      expect(x.posted).toEqual([]);
    }
  });

  it('BitChat: nothing is broadcast unless the user confirms it is public', async () => {
    const x = deps({ confirm: false });
    expect(await sendForeignReply('bitchat', 'salam', x.d)).toBe('cancelled');
    expect(x.posted).toEqual([]);
    expect(x.sent).toEqual([]);
  });

  it('BitChat: a false or failed post is not shown as sent', async () => {
    const a = deps({ post: false });
    expect(await sendForeignReply('bitchat', 'salam', a.d)).toBe('not_sent');
    expect(a.sent).toEqual([]);
    const b = deps({ post: new Error('x') });
    expect(await sendForeignReply('bitchat', 'salam', b.d)).toBe('not_sent');
    expect(b.sent).toEqual([]);
  });

  it('BitChat: a confirmed, successful post is recorded once', async () => {
    const x = deps();
    expect(await sendForeignReply('bitchat', '  salam ', x.d)).toBe('sent_public');
    expect(x.posted).toEqual(['salam']);
    expect(x.sent).toEqual(['salam']);
  });

  it('the screen uses sendForeignReply and never appends before the post result', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'app/(modals)/foreign-thread.tsx'), 'utf8');
    expect(src).toMatch(/sendForeignReply\(/);
    expect(src).toMatch(/foreignReplyMode\(/);
    expect(src).not.toMatch(/await bitchatService\(\)\?\.postPublic\(text\);\s*sendOutgoing/);
  });

  it('the wording exists in en, ar and ur', () => {
    const en = connectivityStrings('en');
    for (const l of ['ar', 'ur']) {
      const s = connectivityStrings(l);
      for (const k of ['foreignPublicConfirmTitle', 'foreignPublicConfirmBody', 'foreignPublicConfirmYes', 'foreignNotSent', 'foreignReplyUnavailable', 'foreignPublicBanner', 'foreignPostedPublic'] as const) {
        expect([l, k, s[k] !== en[k] && s[k].length > 0]).toEqual([l, k, true]);
      }
    }
    expect(connectivityStrings('fr')).toBe(en);
  });
});
