/**
 * B3.3 (device G7): a DM carried through the gateway arrived on C as 'could not be opened (keys changed)' while the
 * sender A showed Delivered: the delivery ack was sent before the DM was opened.
 *
 * Cause of 'keys changed': the DM key is derived from the sender's public key, which is learned only from 'hello'
 * frames. 'hello' is radio-only (not a bridge channel), so a member heard only through the internet bridge has no key
 * on this phone; the lookup returned nothing and the phone reported a key change that never happened.
 *
 * Fix: the ack leaves only after the DM was opened; a DM whose sender key is not known yet is shown honestly (it opens
 * by itself on a later resend, after the phones have been in range), and a real key mismatch keeps its notice. Neither
 * sends an ack, so the sender keeps 'Sent' instead of a false 'Delivered'. Notices render in en/ar/ur.
 */
import * as fs from 'fs';
import * as path from 'path';
import { openSealedDm, dmNoticeId, DM_NOTICE_NO_SENDER_KEY_EN, DM_NOTICE_KEYS_CHANGED_EN } from '@/mesh/dmReceipt';
import { localizeSystemNotice } from '@/i18n/systemNotices';

const sealed = { v: 1, n: 'x', c: 'y' } as never;

describe('opening a sealed DM decides the ack', () => {
  it('no sender key on this phone: not opened, no ack, honest notice (not "keys changed")', () => {
    const open = jest.fn(() => 'never');
    const r = openSealedDm(sealed, undefined, open);
    expect(r).toEqual({ kind: 'no_sender_key' });
    expect(open).not.toHaveBeenCalled();
    expect(dmNoticeId(r, 'm1')).toBe('nopk_m1');
  });

  it('a key that does not open it: keys changed, no ack', () => {
    const r = openSealedDm(sealed, 'PK', () => null);
    expect(r).toEqual({ kind: 'keys_changed' });
    expect(dmNoticeId(r, 'm1')).toBe('nokey_m1');
  });

  it('opened: ack allowed', () => {
    expect(openSealedDm(sealed, 'PK', () => '{"text":"hi"}')).toEqual({ kind: 'opened', plain: '{"text":"hi"}' });
  });
});

describe('engine order', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8');
  const deliver = src.slice(src.indexOf('const msgId = typeof body.id'), src.indexOf('const thread = threadFor(from, to, selfId);'));
  it('the delivery ack is sent after the DM was opened, never before', () => {
    expect(deliver).toContain('openPrivateGroupBody(');
    expect(deliver.indexOf('audienceAck: msgId')).toBeGreaterThan(deliver.indexOf('openPrivateGroupBody('));
    expect(deliver.indexOf('audienceAck: msgId')).toBeGreaterThan(deliver.indexOf('if (!opened) return'));
  });
  it('the notice does not mark the message as seen (a later resend that opens is still shown)', () => {
    const block = deliver.slice(deliver.indexOf('openPrivateGroupBody('), deliver.indexOf('audienceAck: msgId'));
    expect(block).not.toContain('seenMessages.add');
  });
});

describe('notices in the reader\'s language', () => {
  it('en / ar / ur, with the sender name', () => {
    const m = { id: 'nopk_m1', type: 'system', text: DM_NOTICE_NO_SENDER_KEY_EN, senderName: 'Ali' };
    expect(localizeSystemNotice(m, 'en')).toContain('Ali');
    expect(localizeSystemNotice(m, 'ar')).toMatch(/[؀-ۿ]/);
    expect(localizeSystemNotice(m, 'ar')).toContain('Ali');
    expect(localizeSystemNotice(m, 'ur')).toMatch(/[؀-ۿ]/);
    const k = { id: 'nokey_m1', type: 'system', text: DM_NOTICE_KEYS_CHANGED_EN, senderName: 'Ali' };
    expect(localizeSystemNotice(k, 'ar')).toMatch(/[؀-ۿ]/);
    expect(localizeSystemNotice(k, 'ur')).toMatch(/[؀-ۿ]/);
    expect(localizeSystemNotice(k, 'en')).toBe(DM_NOTICE_KEYS_CHANGED_EN);
  });
});
