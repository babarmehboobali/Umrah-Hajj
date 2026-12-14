/**
 * v11.2 wire control channel (`chat_ctrl`) + rich `chat` metadata parsers.
 * PURE logic — zero React Native imports, safe for older v11.1/v11.2 & sister worldwide chat apps.
 */

export const EDIT_WINDOW_MS = 15 * 60_000;
export const DELETE_WINDOW_MS = 24 * 3600_000;

export const MAX_EDIT_TEXT_LEN = 2000;
export const MAX_REACTION_LEN = 12;
export const MAX_MENTIONS = 20;
export const MAX_FILE_DATA_B64_LEN = 48_000;

export interface ChatEditCtrl {
  k: 'edit';
  id: string;
  tid: string;
  txt: string;
  at: number;
  to?: number;
}

export interface ChatDeleteCtrl {
  k: 'del';
  id: string;
  tid: string;
  at: number;
  to?: number;
  /** t605u admin delete: group id, admin public key (hex) and Ed25519 signature (hex); see AdminDelete.ts. */
  gid?: string;
  apk?: string;
  asig?: string;
}

export interface ChatReactCtrl {
  k: 'react';
  id: string;
  tid: string;
  em: string;
  rm?: boolean;
  at: number;
  to?: number;
}

export type ChatCtrlBody = ChatEditCtrl | ChatDeleteCtrl | ChatReactCtrl;

export interface OriginalMessageMeta {
  senderId: number;
  ts: number;
}

export interface ChatLocationMeta {
  lat: number;
  lng: number;
  label?: string;
}

export interface ChatContactMeta {
  memberId: number;
  name: string;
  userId?: string;
  pk?: string;
}

export interface ChatFileMeta {
  name: string;
  mime: string;
  size: number;
  dataB64: string;
}

export type ValidExpirySec = 0 | 86400 | 604800;

export interface ParsedChatMeta {
  fwd?: boolean;
  mentions?: number[];
  expSec?: ValidExpirySec;
  loc?: ChatLocationMeta;
  contact?: ChatContactMeta;
  file?: ChatFileMeta;
}

export interface OfflineUrlMatch {
  raw: string;
  url: string;
  host: string;
}

function isValidMemberId(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 0xffff;
}

function isValidId(s: unknown): s is string {
  return typeof s === 'string' && s.length >= 4 && s.length <= 96;
}

function isValidTimestamp(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

/**
 * Validates and normalizes an incoming `chat_ctrl` decrypted payload.
 * Returns null for malformed or unknown future control subtypes without throwing.
 */
export function isChatCtrlBody(raw: unknown): raw is ChatCtrlBody {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.k !== 'string') return false;
  if (!isValidId(obj.id) || !isValidId(obj.tid)) return false;
  if (!isValidTimestamp(obj.at)) return false;
  if (obj.to !== undefined && !isValidMemberId(obj.to)) return false;

  if (obj.k === 'edit') {
    return typeof obj.txt === 'string';
  }

  if (obj.k === 'del') {
    return true;
  }

  if (obj.k === 'react') {
    if (typeof obj.em !== 'string') return false;
    const trimmed = obj.em.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_REACTION_LEN) return false;
    if (obj.rm !== undefined && typeof obj.rm !== 'boolean') return false;
    return true;
  }

  return false;
}

/** Safe parser wrapper that clones & clamps `txt` without mutating caller input if frozen. */
export function parseChatCtrlBody(raw: unknown): ChatCtrlBody | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  if (!isValidId(src.id) || !isValidId(src.tid) || !isValidTimestamp(src.at)) return null;
  const to = isValidMemberId(src.to) ? src.to : undefined;
  if (src.to !== undefined && to === undefined) return null;

  if (src.k === 'edit') {
    if (typeof src.txt !== 'string') return null;
    const txt = src.txt.length > MAX_EDIT_TEXT_LEN ? src.txt.slice(0, MAX_EDIT_TEXT_LEN) : src.txt;
    return to !== undefined
      ? { k: 'edit', id: src.id, tid: src.tid, txt, at: src.at, to }
      : { k: 'edit', id: src.id, tid: src.tid, txt, at: src.at };
  }

  if (src.k === 'del') {
    const out: ChatDeleteCtrl = { k: 'del', id: src.id, tid: src.tid, at: src.at };
    if (to !== undefined) out.to = to;
    if (typeof src.gid === 'string' && src.gid.length > 0 && src.gid.length <= 128) out.gid = src.gid;
    if (typeof src.apk === 'string' && /^[0-9a-f]{64}$/i.test(src.apk)) out.apk = src.apk.toLowerCase();
    if (typeof src.asig === 'string' && /^[0-9a-f]{128}$/i.test(src.asig)) out.asig = src.asig.toLowerCase();
    return out;
  }

  if (src.k === 'react') {
    if (typeof src.em !== 'string') return null;
    const em = src.em.trim();
    if (em.length === 0 || em.length > MAX_REACTION_LEN) return null;
    if (src.rm !== undefined && typeof src.rm !== 'boolean') return null;
    const out: ChatReactCtrl = { k: 'react', id: src.id, tid: src.tid, em, at: src.at };
    if (src.rm !== undefined) out.rm = src.rm;
    if (to !== undefined) out.to = to;
    return out;
  }

  return null;
}

/** Authorizes an edit control frame against the original message author and 15-minute window. */
export function canApplyEdit(orig: OriginalMessageMeta, senderId: number, editedAtMs: number): boolean {
  if (!isValidMemberId(senderId) || !isValidMemberId(orig.senderId)) return false;
  if (senderId !== orig.senderId) return false;
  if (!isValidTimestamp(orig.ts) || !isValidTimestamp(editedAtMs)) return false;
  const delta = editedAtMs - orig.ts;
  return delta >= -60_000 && delta <= EDIT_WINDOW_MS;
}

/** Authorizes a delete-for-everyone control frame against the original author and 24-hour window. */
export function canApplyDeleteForAll(orig: OriginalMessageMeta, senderId: number, deletedAtMs: number): boolean {
  if (!isValidMemberId(senderId) || !isValidMemberId(orig.senderId)) return false;
  if (senderId !== orig.senderId) return false;
  if (!isValidTimestamp(orig.ts) || !isValidTimestamp(deletedAtMs)) return false;
  const delta = deletedAtMs - orig.ts;
  return delta >= -60_000 && delta <= DELETE_WINDOW_MS;
}

/**
 * Extracts optional rich `chat` metadata fields (`fwd`, `mentions`, `expSec`, `loc`, `contact`, `file`)
 * from a parsed chat body object or JSON string. Ignores invalid/unknown fields gracefully.
 */
export function parseChatMeta(body: unknown): ParsedChatMeta {
  let obj: unknown = body;
  if (typeof body === 'string') {
    try {
      obj = JSON.parse(body);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object') return {};
  const b = obj as Record<string, unknown>;
  const meta: ParsedChatMeta = {};

  if (b.fwd === true) {
    meta.fwd = true;
  }

  if (Array.isArray(b.mentions)) {
    const uniq: number[] = [];
    const seen = new Set<number>();
    for (const item of b.mentions) {
      if (isValidMemberId(item) && !seen.has(item)) {
        seen.add(item);
        uniq.push(item);
        if (uniq.length >= MAX_MENTIONS) break;
      }
    }
    if (uniq.length > 0) meta.mentions = uniq;
  }

  if (b.expSec === 0 || b.expSec === 86400 || b.expSec === 604800) {
    meta.expSec = b.expSec;
  }

  if (b.loc && typeof b.loc === 'object') {
    const loc = b.loc as Record<string, unknown>;
    if (
      typeof loc.lat === 'number' &&
      Number.isFinite(loc.lat) &&
      loc.lat >= -90 &&
      loc.lat <= 90 &&
      typeof loc.lng === 'number' &&
      Number.isFinite(loc.lng) &&
      loc.lng >= -180 &&
      loc.lng <= 180
    ) {
      const parsedLoc: ChatLocationMeta = { lat: loc.lat, lng: loc.lng };
      if (typeof loc.label === 'string' && loc.label.trim().length > 0) {
        parsedLoc.label = loc.label.trim().slice(0, 120);
      }
      meta.loc = parsedLoc;
    }
  }

  if (b.contact && typeof b.contact === 'object') {
    const c = b.contact as Record<string, unknown>;
    if (isValidMemberId(c.memberId) && typeof c.name === 'string' && c.name.trim().length > 0) {
      const parsedContact: ChatContactMeta = {
        memberId: c.memberId,
        name: c.name.trim().slice(0, 80),
      };
      if (typeof c.userId === 'string' && c.userId.trim().length > 0) {
        parsedContact.userId = c.userId.trim().slice(0, 80);
      }
      if (typeof c.pk === 'string' && c.pk.trim().length > 0) {
        parsedContact.pk = c.pk.trim().slice(0, 256);
      }
      meta.contact = parsedContact;
    }
  }

  if (b.file && typeof b.file === 'object') {
    const f = b.file as Record<string, unknown>;
    if (
      typeof f.name === 'string' &&
      f.name.trim().length > 0 &&
      typeof f.mime === 'string' &&
      f.mime.trim().length > 0 &&
      typeof f.size === 'number' &&
      Number.isFinite(f.size) &&
      f.size >= 0 &&
      typeof f.dataB64 === 'string' &&
      f.dataB64.length > 0 &&
      f.dataB64.length <= MAX_FILE_DATA_B64_LEN
    ) {
      meta.file = {
        name: f.name.trim().slice(0, 140),
        mime: f.mime.trim().slice(0, 100),
        size: Math.floor(f.size),
        dataB64: f.dataB64,
      };
    }
  }

  return meta;
}

const URL_REGEX = /\b((?:https?:\/\/|www\.)[^\s<>"'()[\]{}]+)/gi;

/**
 * Pure offline URL extractor with zero network calls.
 * Normalizes `www.` links to `https://` and extracts lowercase hostnames safely.
 */
export function extractOfflineUrls(text: string): OfflineUrlMatch[] {
  if (!text || typeof text !== 'string') return [];
  const results: OfflineUrlMatch[] = [];
  const seen = new Set<string>();
  URL_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = URL_REGEX.exec(text)) !== null) {
    const captured = match[1];
    if (!captured) continue;
    // Strip trailing sentence punctuation while preserving valid path chars
    const raw = captured.replace(/[.,;:!?]+$/, '');
    if (raw.length < 4) continue;
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const hostMatch = normalized.match(/^https?:\/\/([^/:?#]+)/i);
    const hostRaw = hostMatch?.[1];
    if (!hostRaw || !hostRaw.includes('.')) continue;
    const host = hostRaw.toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    results.push({ raw, url: normalized, host });
  }

  return results;
}

const MENTION_TOKEN_REGEX = /(?:^|[\s([{"'])@([a-zA-Z0-9_.-]{1,32})\b/g;

/**
 * Extracts unique `@handle` mention tokens from message text in order of appearance.
 */
export function parseMentionTokens(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  const tokens: string[] = [];
  const seen = new Set<string>();
  MENTION_TOKEN_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = MENTION_TOKEN_REGEX.exec(text)) !== null) {
    const token = match[1];
    if (!token) continue;
    const lower = token.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    tokens.push(token);
    if (tokens.length >= MAX_MENTIONS) break;
  }

  return tokens;
}
