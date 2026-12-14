/**
 * Telegram Bot API helpers (public docs: core.telegram.org/bots/api). Run INSIDE the Worker: the bot token is the
 * Worker secret TELEGRAM_BOT_TOKEN and never reaches the app. Inbound uses a webhook protected by
 * setWebhook(secret_token) → header X-Telegram-Bot-Api-Secret-Token, compared in constant time.
 */
import type { LinkInbound, LinkOutbound } from './linkProtocol';
import { renderForMirror } from './linkProtocol';

export const TELEGRAM_API = 'https://api.telegram.org';
export const TELEGRAM_TEXT_MAX = 4096;

export function telegramSendMessage(token: string, chatId: string | number, m: Pick<LinkOutbound, 'kind' | 'from' | 'text'>) {
  if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) throw new Error('telegram: bad token format');
  return {
    url: `${TELEGRAM_API}/bot${token}/sendMessage`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: renderForMirror(m).slice(0, TELEGRAM_TEXT_MAX), disable_web_page_preview: true }),
    },
  };
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** Parses a webhook Update into our inbound model; ignores bots, edits, non-text and chats not mapped to a mirror. */
export function parseTelegramUpdate(update: unknown, chatToMirror: (chatId: string) => string | undefined, mkMsgId: (ext: string) => string): LinkInbound | null {
  if (!update || typeof update !== 'object') return null;
  const msg = (update as { message?: Record<string, unknown> }).message;
  if (!msg || typeof msg.text !== 'string' || !msg.chat || typeof msg.message_id !== 'number') return null;
  const from = (msg.from ?? {}) as { is_bot?: boolean; first_name?: string; username?: string };
  if (from.is_bot) return null;
  const chatId = String((msg.chat as { id?: number | string }).id ?? '');
  const mirror = chatToMirror(chatId);
  if (!mirror) return null;
  const extId = `${chatId}:${msg.message_id}`;
  return {
    v: 1,
    net: 'telegram',
    extId,
    msgId: mkMsgId(extId),
    mirror,
    fromName: (from.first_name || from.username || 'Telegram').slice(0, 64),
    text: msg.text.slice(0, 4096),
    ts: typeof msg.date === 'number' ? msg.date * 1000 : Date.now(),
  };
}
