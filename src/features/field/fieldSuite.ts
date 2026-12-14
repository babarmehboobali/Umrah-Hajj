/**
 * 1.3.0 / 11.8.0 field toolkit (pure, unit-tested). Clean-room rewrite of the Gemini batch-2 P2/P3 drafts:
 *  - signed broadcasts: Ed25519 over a length-prefixed canonical encoding (the draft joined fields with ':' — two
 *    different broadcasts could sign the same bytes), with freshness + replay checks;
 *  - incident reports: strict validation;
 *  - offline map packs: size + SHA-256 check before use;
 *  - Morse SOS timings for torch/siren;
 *  - SOS SMS: only a `smsto:` URI that OPENS the user's SMS app pre-filled — nothing is ever sent automatically;
 *  - safety numbers: order-independent, 30 digits (6×5) from SHA-256 of both stable identities;
 *  - battery telemetry throttle for crowded groups (≥5 % change, every 15 min, or at once under 20 %).
 */
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, fromBase64, hexToBytes, toBase64, utf8ToBytes } from '@/crypto/bytes';

/* ------------------------------ signed broadcasts ------------------------------ */
export type BroadcastSeverity = 'info' | 'warning' | 'critical';
export interface SignedBroadcast {
  id: string;
  senderUserId: string;
  senderEd25519Hex: string;
  severity: BroadcastSeverity;
  title: string;
  body: string;
  ts: number;
  sig: string;
}
export const BROADCAST_MAX_AGE_MS = 24 * 3600_000;
export const BROADCAST_MAX_TITLE = 80;
export const BROADCAST_MAX_BODY = 600;

function lp(parts: (string | number)[]): Uint8Array {
  return utf8ToBytes(parts.map((p) => `${String(p).length}:${String(p)}`).join('|'));
}
function broadcastBytes(b: Omit<SignedBroadcast, 'sig'>): Uint8Array {
  return lp(['smartpath-bcast-v1', b.id, b.senderUserId, b.senderEd25519Hex.toLowerCase(), b.severity, b.ts, b.title, b.body]);
}
export function signBroadcast(draft: Omit<SignedBroadcast, 'sig'>, ed25519Priv32: Uint8Array): SignedBroadcast {
  return { ...draft, sig: toBase64(ed25519.sign(broadcastBytes(draft), ed25519Priv32)) };
}
export type BroadcastVerdict = 'ok' | 'bad_sig' | 'stale' | 'future' | 'replay' | 'invalid';
export function verifyBroadcast(b: SignedBroadcast, now: number, seenIds: ReadonlySet<string> = new Set()): BroadcastVerdict {
  try {
    if (!b || typeof b.id !== 'string' || !b.id || b.id.length > 64) return 'invalid';
    if (!['info', 'warning', 'critical'].includes(b.severity)) return 'invalid';
    if (typeof b.title !== 'string' || b.title.length > BROADCAST_MAX_TITLE || typeof b.body !== 'string' || b.body.length > BROADCAST_MAX_BODY) return 'invalid';
    if (!/^[0-9a-f]{64}$/i.test(b.senderEd25519Hex)) return 'invalid';
    if (b.ts - now > 10 * 60_000) return 'future';
    if (now - b.ts > BROADCAST_MAX_AGE_MS) return 'stale';
    if (seenIds.has(b.id)) return 'replay';
    return ed25519.verify(fromBase64(b.sig), broadcastBytes(b), hexToBytes(b.senderEd25519Hex)) ? 'ok' : 'bad_sig';
  } catch {
    return 'bad_sig';
  }
}

/* ------------------------------ incidents ------------------------------ */
export type IncidentCategory = 'medical' | 'hazard' | 'missing_person' | 'security' | 'fire' | 'lost_item';
export interface IncidentReport {
  id: string;
  category: IncidentCategory;
  severity: 1 | 2 | 3 | 4;
  lat?: number;
  lon?: number;
  summary: string;
  peopleAffected: number;
  ts: number;
}
const CATS: IncidentCategory[] = ['medical', 'hazard', 'missing_person', 'security', 'fire', 'lost_item'];
export function validateIncident(r: unknown): IncidentReport | null {
  const x = r as IncidentReport;
  if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || x.id.length > 64) return null;
  if (!CATS.includes(x.category) || ![1, 2, 3, 4].includes(x.severity)) return null;
  if (typeof x.summary !== 'string' || !x.summary.trim() || x.summary.length > 500) return null;
  if (!Number.isInteger(x.peopleAffected) || x.peopleAffected < 0 || x.peopleAffected > 100_000) return null;
  if (!Number.isFinite(x.ts)) return null;
  const hasLoc = x.lat !== undefined || x.lon !== undefined;
  if (hasLoc && !(Number.isFinite(x.lat) && Number.isFinite(x.lon) && Math.abs(x.lat!) <= 90 && Math.abs(x.lon!) <= 180)) return null;
  return { ...x, summary: x.summary.trim() };
}

/* ------------------------------ offline map packs ------------------------------ */
export interface OfflineMapPack {
  packId: string;
  regionName: string;
  format: 'pmtiles' | 'mbtiles';
  bounds: [number, number, number, number];
  sha256Hex: string;
  sizeBytes: number;
}
export function verifyOfflineMapPack(bytes: Uint8Array, m: OfflineMapPack): boolean {
  return bytes.length === m.sizeBytes && bytesToHex(sha256(bytes)) === m.sha256Hex.toLowerCase();
}

/* ------------------------------ Morse SOS ------------------------------ */
const DOT = 200;
/** [on, off, on, off, …] ms for ··· ––– ··· then a word gap. */
export const MORSE_SOS_TIMINGS_MS: readonly number[] = [
  DOT, DOT, DOT, DOT, DOT, DOT * 3,
  DOT * 3, DOT, DOT * 3, DOT, DOT * 3, DOT * 3,
  DOT, DOT, DOT, DOT, DOT, DOT * 7,
];

/* ------------------------------ SOS SMS (user sends it) ------------------------------ */
export function buildSosSmsText(o: { name: string; lat?: number; lon?: number; batteryPct?: number; note?: string }): string {
  const loc = Number.isFinite(o.lat) && Number.isFinite(o.lon) ? `https://maps.google.com/?q=${o.lat!.toFixed(5)},${o.lon!.toFixed(5)}` : 'GPS unavailable';
  const bat = o.batteryPct !== undefined && Number.isFinite(o.batteryPct) ? ` Bat:${Math.round(o.batteryPct)}%` : '';
  const note = o.note ? ` ${o.note.replace(/\s+/g, ' ').trim().slice(0, 45)}` : '';
  return `SOS ${o.name.replace(/\s+/g, ' ').trim().slice(0, 20)} ${loc}${bat}${note}`.slice(0, 160);
}
/** `smsto:` URI: opens the SMS app with the text filled in. The user presses Send. Never SEND_SMS. */
export function buildSosSmsUri(phone: string, text: string): string | null {
  const clean = phone.replace(/[^\d+]/g, '');
  if (!/^\+?\d{3,15}$/.test(clean)) return null;
  return `smsto:${clean}?body=${encodeURIComponent(text)}`;
}

/* ------------------------------ safety numbers ------------------------------ */
export function safetyNumber(a: { userId: string; ed25519Hex: string }, b: { userId: string; ed25519Hex: string }): string {
  const pair = [`${a.userId}:${a.ed25519Hex.toLowerCase()}`, `${b.userId}:${b.ed25519Hex.toLowerCase()}`].sort();
  const d = sha256(utf8ToBytes(`smartpath-safety-v1|${pair[0]}|${pair[1]}`));
  const groups: string[] = [];
  for (let i = 0; i < 6; i++) {
    let v = 0;
    for (let k = 0; k < 5; k++) v = v * 256 + d[i * 5 + k]!;
    groups.push(String(v % 100000).padStart(5, '0'));
  }
  return groups.join(' ');
}

/* ------------------------------ battery telemetry throttle ------------------------------ */
export function shouldSendBattery(prev: { pct: number; at: number } | null, pct: number, now: number): boolean {
  if (!prev) return true;
  if (pct < 20 && prev.pct >= 20) return true;
  if (Math.abs(pct - prev.pct) >= 5) return true;
  return now - prev.at >= 15 * 60_000;
}
