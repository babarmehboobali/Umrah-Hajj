/**
 * QA 2026-12-01 (thread notices left in English in ar/ur): system notices are saved as plain text when they arrive,
 * so a notice received while the phone was in English ("QA_Alpha joined via invite link") and the built-in welcome
 * notice (always English) stayed English after switching language. They are re-rendered in the reader's language at
 * display time; anything not recognised is shown exactly as stored.
 */
import { ALL_SUPPORTED_LANGUAGES, t, type TranslationStrings } from '@/i18n/translations';
import { EN_WELCOME_NOTICE, qaPolish } from '@/i18n/qaPolish1201';
import { dmNoticeText } from '@/mesh/dmReceipt';

type JoinKey = 'joinedViaQrNotice' | 'joinedViaCodeNotice' | 'joinedViaInviteNotice';
const JOIN_KEYS: JoinKey[] = ['joinedViaQrNotice', 'joinedViaCodeNotice', 'joinedViaInviteNotice'];

export interface NoticeLike {
  id: string;
  type?: string;
  text?: string;
  senderName?: string;
}

function joinKindOf(text: string, name: string): JoinKey | null {
  for (const lang of ALL_SUPPORTED_LANGUAGES) {
    const dict: TranslationStrings = t(lang);
    for (const k of JOIN_KEYS) {
      const tpl = dict[k];
      if (typeof tpl === 'string' && tpl.replace('{name}', name) === text) return k;
    }
  }
  return null;
}

export function localizeSystemNotice(m: NoticeLike, language: string): string {
  const text = m.text ?? '';
  if (m.id === 'welcome-sys' && text === EN_WELCOME_NOTICE) return qaPolish(language).welcomeNotice;
  // B3.3: notices for a private message that could not be opened (no sender key yet / keys changed).
  if (m.id.startsWith('nopk_')) return dmNoticeText('no_sender_key', m.senderName ?? '', language);
  if (m.id.startsWith('nokey_')) return dmNoticeText('keys_changed', m.senderName ?? '', language);
  if (m.id.startsWith('join_') && m.senderName) {
    const kind = joinKindOf(text, m.senderName);
    if (kind) return t(language)[kind].replace('{name}', m.senderName);
  }
  return text;
}
