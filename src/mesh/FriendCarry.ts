/** SmartPath local courier v1 — shared by both apps. Public routing wrapper, NOT endpoint authentication.
 * Only encrypted ratchet envelopes and sealed receipts are eligible. Endpoint crypto remains authoritative.
 * No Internet, public room, SOS, media, requests, or third-party gateway traffic is accepted here.
 */
export const FRIEND_CARRY_CHANNEL = 'friend_carry' as const;
export const FRIEND_CARRY_LABEL = 'smartpath-friend-carry-v1';
export const FRIEND_CARRY_TTL = 6;
export const FRIEND_CARRY_MAX_AGE_MS = 20 * 60_000;
export const FRIEND_CARRY_FUTURE_MS = 2 * 60_000;
export const FRIEND_CARRY_MAX_CIPHERTEXT = 16_384;
export const FRIEND_CARRY_MAX_CACHE = 8;
export const FRIEND_CARRY_MAX_BODY_BYTES = 11_000;
const B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
function b64(x: unknown, min: number, max: number): x is string {
  return typeof x === 'string' && x.length >= min && x.length <= max && B64.test(x);
}
function record(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}
function keys(x: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(x).every(k => allowed.includes(k));
}
function id(x: unknown): x is string {
  return typeof x === 'string' && x.length > 0 && x.length <= 64 && /^[A-Za-z0-9:_-]+$/.test(x);
}
function num(x: unknown, min: number, max: number): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
}
function sealed(x: unknown, max: number): boolean {
  return record(x) && keys(x, ['v','n','c','m']) && x.v === 2 && b64(x.n,16,16) && b64(x.c,4,max) && b64(x.m,24,24);
}
function ratchet(x: unknown): boolean {
  return record(x) && keys(x,['v','dh','n','pn','nonce','ct','x']) && x.v === 3 &&
    b64(x.dh,44,44) && b64(x.nonce,16,16) && b64(x.ct,24,12000) &&
    num(x.n,0,1e9) && num(x.pn,0,1e9) && (x.x === undefined || (record(x.x) &&
    keys(x.x,['ek','sid','g']) && b64(x.x.ek,44,44) && num(x.x.sid,0,999999) &&
    (x.x.g === undefined || num(x.x.g,1,0x7fffffff))));
}
/** Strict shape only; a relay cannot authenticate the encrypted capability or the peer. */
export function isFriendCarryBody(raw: unknown, now: number): raw is Record<string, unknown> {
  if (!record(raw) || raw.pub !== 1 || !id(raw.from) || !id(raw.to) || raw.from === raw.to ||
      !id(raw.id) || !num(raw.fm,1,65535) || (raw.tm !== undefined && !num(raw.tm,1,65535)) || !sealed(raw.cs,512)) return false;
  if (raw.fdm === 1 && keys(raw,['pub','fdm','to','from','fm','id','ts','tm','r','cs'])) {
    if (!num(raw.ts,0,Number.MAX_SAFE_INTEGER) || raw.ts > now + 10 * 60_000 || now - raw.ts > 73 * 3600_000 || !ratchet(raw.r)) return false;
  } else if (raw.fdr === 1 && keys(raw,['pub','fdr','to','from','fm','id','tm','s','cs'])) {
    if (!sealed(raw.s,128)) return false;
  } else return false;
  try { return new TextEncoder().encode(JSON.stringify(raw)).length <= FRIEND_CARRY_MAX_BODY_BYTES; } catch { return false; }
}
export function isFriendCarryFresh(timestamp: unknown, now: number): boolean {
  return typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp <= now + FRIEND_CARRY_FUTURE_MS && now - timestamp < FRIEND_CARRY_MAX_AGE_MS;
}
/** Do not make old peers depend on a new wire channel. Periodic legacy retries also tolerate rollback. */
export function preferFriendCarry(supported: boolean, tries: number): boolean {
  return supported && Number.isInteger(tries) && tries >= 1 && tries % 3 !== 0;
}
