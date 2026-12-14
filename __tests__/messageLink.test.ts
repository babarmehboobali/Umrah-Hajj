jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
import { buildMessageLink, isMessageLink, openMessageLink, MESSAGE_LINK_MAX_AGE_MS } from '../src/features/share/messageLink';

const G = { groupId: 'ab12cd34', groupKeyBase64: Buffer.from('k'.repeat(32)).toString('base64') };
const OTHER = { groupId: 'ab12cd34', groupKeyBase64: Buffer.from('z'.repeat(32)).toString('base64') };
const msg = { id: 'm-1', senderId: 4242, senderName: 'Qadeer', text: 'Meet at gate 79 after Asr 🕌', timestampMs: Date.now() };

describe('share-a-message link (unmocked crypto)', () => {
  it('round-trips for a member of the group', async () => {
    const link = await buildMessageLink(G, msg);
    expect(link && isMessageLink(link)).toBe(true);
    expect(link).not.toContain('gate'); // text is sealed, not readable in the link
    const r = await openMessageLink(link!, [G]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.message.text).toBe(msg.text);
      expect(r.message.senderId).toBe(4242);
      expect(r.message.thread).toBe('g:ab12cd34');
      expect(r.message.id).toBe('m-1');
    }
  });

  it('rejects non-members, wrong keys, tampering, old links and junk', async () => {
    const link = (await buildMessageLink(G, msg))!;
    expect((await openMessageLink(link, [])).ok).toBe(false);
    const wrong = await openMessageLink(link, [OTHER]);
    expect(wrong.ok === false && wrong.reason).toBe('tampered');
    const e = link.split('&e=')[1]!;
    const flipped = link.replace(e, e.slice(0, 20) + (e[20] === 'A' ? 'B' : 'A') + e.slice(21));
    expect((await openMessageLink(flipped, [G])).ok).toBe(false);
    const old = await openMessageLink(link, [G], Date.now() + MESSAGE_LINK_MAX_AGE_MS + 60_000);
    expect(old.ok === false && old.reason).toBe('expired');
    expect((await openMessageLink('umrahoffline://msg?g=x&e=%%%', [G])).ok).toBe(false);
    expect((await openMessageLink('https://evil.example/msg', [G])).ok).toBe(false);
  });

  it('refuses empty or overlong text', async () => {
    expect(await buildMessageLink(G, { ...msg, text: '   ' })).toBeNull();
    expect(await buildMessageLink(G, { ...msg, text: 'x'.repeat(501) })).toBeNull();
  });
});
