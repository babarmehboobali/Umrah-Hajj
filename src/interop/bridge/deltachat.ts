/**
 * Delta Chat / e-mail link. Delta Chat is ordinary e-mail plus a `Chat-Version: 1.0` header (public spec:
 * github.com/chatmail/core/blob/main/spec.md). Outbound uses Cloudflare Email Workers' send_email binding (only to
 * VERIFIED destination addresses the user adds — this keeps it from becoming a spam relay); inbound uses Email Routing
 * to the Worker's email() handler. SMTP/IMAP to arbitrary providers is NOT implemented (see INTEROP_DESIGN.md §6.7).
 * Messages are plain (no Autocrypt) — Delta Chat shows them as unencrypted, which the UI must state.
 */
import type { LinkInbound, LinkOutbound } from './linkProtocol';
import { renderForMirror } from './linkProtocol';

const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function encodeHeaderWord(s: string): string {
  // RFC 2047 B-encoding for non-ASCII subjects/names
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `=?UTF-8?B?${btoaSafe(bin)}?=`;
}

function btoaSafe(bin: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bin.length; i += 3) {
    const a = bin.charCodeAt(i);
    const b = i + 1 < bin.length ? bin.charCodeAt(i + 1) : 0;
    const c = i + 2 < bin.length ? bin.charCodeAt(i + 2) : 0;
    const t = (a << 16) | (b << 8) | c;
    out += chars[(t >> 18) & 63]! + chars[(t >> 12) & 63]! + (i + 1 < bin.length ? chars[(t >> 6) & 63]! : '=') + (i + 2 < bin.length ? chars[t & 63]! : '=');
  }
  return out;
}

export function buildDeltaChatEmail(fromAddr: string, toAddr: string, m: Pick<LinkOutbound, 'kind' | 'from' | 'text' | 'msgId'>, date: Date): string {
  if (!EMAIL.test(fromAddr) || !EMAIL.test(toAddr)) throw new Error('deltachat: bad address');
  const body = renderForMirror(m).replace(/\r?\n/g, '\r\n');
  const b64 = btoaSafe(Array.from(new TextEncoder().encode(body), (x) => String.fromCharCode(x)).join('')).replace(/.{76}/g, '$&\r\n');
  const domain = fromAddr.split('@')[1];
  return [
    `From: ${encodeHeaderWord('Hajj & Umrah Offline Chat')} <${fromAddr}>`,
    `To: <${toAddr}>`,
    `Subject: ${encodeHeaderWord(m.kind === 'sos' ? 'SOS' : 'Message from your group')}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${m.msgId}@${domain}>`,
    'Chat-Version: 1.0',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64,
    '',
  ].join('\r\n');
}

/** Minimal inbound parse for the Worker email() handler (text/plain, 7bit/8bit/base64/quoted-printable bodies). */
export function parseInboundEmail(raw: string, fromAddr: string, mirror: string, mkMsgId: (ext: string) => string): LinkInbound | null {
  const sep = raw.search(/\r?\n\r?\n/);
  if (sep < 0) return null;
  const head = raw.slice(0, sep).replace(/\r?\n[ \t]+/g, ' ');
  const bodyRaw = raw.slice(sep).replace(/^\r?\n\r?\n/, '');
  const h = (name: string) => new RegExp(`^${name}:\\s*(.*)$`, 'im').exec(head)?.[1]?.trim();
  const ctype = h('Content-Type') ?? 'text/plain';
  if (!/^text\/plain/i.test(ctype)) return null; // multipart/HTML/Autocrypt-encrypted: not handled (design §6.7)
  const cte = (h('Content-Transfer-Encoding') ?? '7bit').toLowerCase();
  let text = bodyRaw;
  if (cte === 'base64') {
    const bin = atobSafe(bodyRaw.replace(/\s+/g, ''));
    text = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  } else if (cte === 'quoted-printable') {
    const bytes = bodyRaw.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, x: string) => String.fromCharCode(parseInt(x, 16)));
    text = new TextDecoder().decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)));
  }
  const msgIdHeader = h('Message-ID') ?? `${fromAddr}:${text.length}`;
  return { v: 1, net: 'deltachat', extId: msgIdHeader.slice(0, 256), msgId: mkMsgId(msgIdHeader), mirror, fromName: fromAddr.slice(0, 64), text: text.trim().slice(0, 4096), ts: Date.parse(h('Date') ?? '') || Date.now() };
}

function atobSafe(b64: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < b64.length; i += 4) {
    const n = [0, 1, 2, 3].map((k) => (b64[i + k] === '=' || b64[i + k] === undefined ? 0 : chars.indexOf(b64[i + k]!)));
    const t = (n[0]! << 18) | (n[1]! << 12) | (n[2]! << 6) | n[3]!;
    out += String.fromCharCode((t >> 16) & 255);
    if (b64[i + 2] !== '=' && b64[i + 2] !== undefined) out += String.fromCharCode((t >> 8) & 255);
    if (b64[i + 3] !== '=' && b64[i + 3] !== undefined) out += String.fromCharCode(t & 255);
  }
  return out;
}
