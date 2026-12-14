/**
 * B3.3 (device G7): honest delivery acks for private messages. The 'delivered' ack is the recipient phone's answer,
 * so it may leave only after the DM was opened. A DM whose sender key this phone has not learned yet (keys come from
 * radio 'hello' frames; a member heard only through the internet bridge has none) is not a key change: it is shown as
 * waiting and opens by itself on a later resend once the key is known. Neither case acks, so the sender's message
 * stays 'Sent' instead of a false 'Delivered', and the sender keeps resending (the gateway uploads a resend once per
 * window: relayUplinkDedupe).
 */
import type { DmSealed } from './DirectCrypto';

export type DmOpenOutcome = { kind: 'opened'; plain: string } | { kind: 'no_sender_key' } | { kind: 'keys_changed' };

export function openSealedDm(sealed: DmSealed, senderPk: string | undefined, open: (pk: string) => string | null): DmOpenOutcome {
  if (typeof senderPk !== 'string' || senderPk === '') return { kind: 'no_sender_key' };
  let plain: string | null = null;
  try {
    plain = open(senderPk);
  } catch {
    plain = null;
  }
  return plain === null ? { kind: 'keys_changed' } : { kind: 'opened', plain };
}

/** Id of the thread notice for a DM that could not be opened (never the message id itself). */
export function dmNoticeId(outcome: DmOpenOutcome, msgId: string): string {
  return `${outcome.kind === 'no_sender_key' ? 'nopk_' : 'nokey_'}${msgId}`;
}

/** Stored English text (re-rendered in the reader's language by localizeSystemNotice). */
export const DM_NOTICE_KEYS_CHANGED_EN = '🔒 A private message could not be opened on this phone (keys changed). Ask them to send it again.';
export const DM_NOTICE_NO_SENDER_KEY_EN =
  '🔒 A private message from {name} is waiting: this phone does not have their key yet. It opens by itself once your phones have been in range of each other.';

const NOTICES: Record<'en' | 'ar' | 'ur', { keysChanged: string; noSenderKey: string }> = {
  en: { keysChanged: DM_NOTICE_KEYS_CHANGED_EN, noSenderKey: DM_NOTICE_NO_SENDER_KEY_EN },
  ar: {
    keysChanged: '🔒 تعذّر فتح رسالة خاصة على هذا الهاتف (تغيّرت المفاتيح). اطلب منه إرسالها مرة أخرى.',
    noSenderKey: '🔒 رسالة خاصة من {name} بانتظار الفتح: لا يملك هذا الهاتف مفتاحه بعد. ستُفتح تلقائيًا بعد أن يصبح هاتفاكما في نطاق بعضهما.',
  },
  ur: {
    keysChanged: '🔒 یہ نجی پیغام اس فون پر نہیں کھل سکا (کلیدیں بدل گئیں)۔ ان سے دوبارہ بھیجنے کو کہیں۔',
    noSenderKey: '🔒 {name} کا ایک نجی پیغام منتظر ہے: اس فون کے پاس ابھی ان کی کلید نہیں ہے۔ جب آپ کے فون ایک دوسرے کی رینج میں آ جائیں گے تو یہ خود کھل جائے گا۔',
  },
};

export function dmNoticeText(kind: 'no_sender_key' | 'keys_changed', name: string, language: string): string {
  const lang = language === 'ar' || language === 'ur' ? language : 'en';
  const n = NOTICES[lang];
  return kind === 'no_sender_key' ? n.noSenderKey.replace('{name}', name) : n.keysChanged;
}
