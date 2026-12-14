/**
 * 1.1.3 built-in sticker pack (emoji art, bundled — works fully offline, no downloads, no licences needed).
 * On the wire a sticker is a normal chat message whose fallback text is the emoji itself, plus `stk: <id>`,
 * so older app versions simply show the emoji.
 */
export interface Sticker {
  id: string;
  art: string;
  /** Accent ring colour for the sticker card. */
  tint: string;
}

export const STICKERS: readonly Sticker[] = [
  { id: 'wave', art: '👋😊', tint: '#F6CD5B' },
  { id: 'thanks', art: '🙏✨', tint: '#7DD3C0' },
  { id: 'love', art: '❤️‍🔥', tint: '#F59BC8' },
  { id: 'lol', art: '🤣🤣', tint: '#F0B863' },
  { id: 'ok', art: '👌😎', tint: '#7DB8F8' },
  { id: 'onmyway', art: '🚶‍♂️💨', tint: '#6FD0A0' },
  { id: 'here', art: '📍🙋', tint: '#F0B863' },
  { id: 'wait', art: '⏳✋', tint: '#B9A5FB' },
  { id: 'party', art: '🎉🥳', tint: '#F59BC8' },
  { id: 'coffee', art: '☕🙂', tint: '#C8A27A' },
  { id: 'food', art: '🍽️😋', tint: '#F6CD5B' },
  { id: 'sleep', art: '😴💤', tint: '#7DB8F8' },
  { id: 'strong', art: '💪🔥', tint: '#F0B863' },
  { id: 'sad', art: '😢💧', tint: '#7DB8F8' },
  { id: 'wow', art: '😮🤯', tint: '#B9A5FB' },
  { id: 'clap', art: '👏👏', tint: '#6FD0A0' },
  { id: 'hug', art: '🤗💞', tint: '#F59BC8' },
  { id: 'safe', art: '✅🛡️', tint: '#6FD0A0' },
  { id: 'battery', art: '🔋⚠️', tint: '#F0B863' },
  { id: 'bus', art: '🚌⌛', tint: '#7DD3C0' },
  { id: 'sun', art: '☀️😎', tint: '#F6CD5B' },
  { id: 'moon', art: '🌙✨', tint: '#B9A5FB' },
  { id: 'star', art: '⭐🤩', tint: '#F6CD5B' },
  { id: 'think', art: '🤔💭', tint: '#7DB8F8' },
];

const BY_ID = new Map(STICKERS.map((s) => [s.id, s]));

export function stickerById(id: string | undefined): Sticker | undefined {
  return id ? BY_ID.get(id) : undefined;
}

/** WhatsApp "jumbo emoji": a message that is only 1–3 emoji (no letters) renders large. */
export function isJumboEmoji(text: string | undefined): boolean {
  if (!text) return false;
  const t = text.trim();
  if (!t || t.length > 24) return false;
  if (/[\p{L}\p{N}]/u.test(t.replace(/[\u{1F1E6}-\u{1F1FF}]/gu, ''))) return false;
  const seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<unknown> } }).Segmenter;
  const count = seg ? Array.from(new seg(undefined, { granularity: 'grapheme' }).segment(t.replace(/\s+/g, ''))).length : Array.from(t.replace(/\s+/g, '')).length;
  return /\p{Extended_Pictographic}/u.test(t) && count >= 1 && count <= 3;
}
