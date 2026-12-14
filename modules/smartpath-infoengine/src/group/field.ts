// SmartPath Apps — confidential. The `_ie` body field (IeFieldV1, section 4.3) and the body rules of section 4.4.
import { fromBase64, toBase64 } from '../engine';
import { utf8Encode } from './bytes';
import { IE_BODY_BUDGET_BYTES, IE_EPOCH_BYTES, IE_MAX_SEQUENCE, IE_MAX_WIRE_BYTES } from './constants';

export interface IeFieldV1 {
  e: string;
  q: number;
  w: string;
}

const MIN_WIRE_BYTES = 17; // one byte of packet plus the 16-byte tag
const MAX_WIRE_CHARS = Math.ceil(IE_MAX_WIRE_BYTES / 3) * 4;

/** toBase64(fromBase64(s)) === s with the wrapper's own codec: rejects bad length, alphabet, misplaced '=' and tail bits. */
export function isCanonicalBase64(s: string): boolean {
  if (typeof s !== 'string') return false;
  try {
    return toBase64(fromBase64(s)) === s;
  } catch {
    return false;
  }
}

function isSequence(q: unknown): q is number {
  return typeof q === 'number' && Number.isSafeInteger(q) && q >= 1 && q <= IE_MAX_SEQUENCE;
}

/** Throws RangeError on an epoch that is not 15 bytes, a sequence outside 1..2^53-1 or a wire outside 17..4176 bytes. */
export function encodeIeField(epoch: Uint8Array, seq: number, wire: Uint8Array): IeFieldV1 {
  if (!(epoch instanceof Uint8Array) || epoch.length !== IE_EPOCH_BYTES) throw new RangeError('_ie: epoch must be 15 bytes');
  if (!isSequence(seq)) throw new RangeError('_ie: sequence out of range');
  if (!(wire instanceof Uint8Array) || wire.length < MIN_WIRE_BYTES || wire.length > IE_MAX_WIRE_BYTES) throw new RangeError('_ie: wire size out of range');
  return { e: toBase64(epoch), q: seq, w: toBase64(wire) };
}

/** Strict parse: a plain object with exactly e, q, w; canonical base64; null on any violation. */
export function parseIeField(v: unknown): { epoch: Uint8Array; seq: number; wire: Uint8Array } | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const proto = Object.getPrototypeOf(v) as unknown;
  if (proto !== Object.prototype && proto !== null) return null;
  const keys = Object.keys(v);
  if (keys.length !== 3 || Object.getOwnPropertySymbols(v).length !== 0) return null;
  const o = v as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(o, 'e') || !Object.prototype.hasOwnProperty.call(o, 'q') || !Object.prototype.hasOwnProperty.call(o, 'w')) return null;
  const { e, q, w } = o;
  if (typeof e !== 'string' || e.length !== 20 || !isCanonicalBase64(e)) return null;
  if (!isSequence(q)) return null;
  if (typeof w !== 'string' || w.length > MAX_WIRE_CHARS || !isCanonicalBase64(w)) return null;
  const epoch = fromBase64(e);
  const wire = fromBase64(w);
  if (epoch.length !== IE_EPOCH_BYTES || wire.length < MIN_WIRE_BYTES || wire.length > IE_MAX_WIRE_BYTES) return null;
  return { epoch, seq: q, wire };
}

/** 1..96 characters, each printable ASCII 0x21..0x7e. */
export function isValidBodyId(id: unknown): id is string {
  if (typeof id !== 'string' || id.length < 1 || id.length > 96) return false;
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i);
    if (c < 0x21 || c > 0x7e) return false;
  }
  return true;
}

/** utf8(JSON.stringify(body incl. _ie)).length + 32 <= 12,000. False when the body cannot be serialised. */
export function fitsIeBudget(bodyWithIe: Record<string, unknown>): boolean {
  let json: string | undefined;
  try {
    json = JSON.stringify(bodyWithIe);
  } catch {
    return false;
  }
  if (typeof json !== 'string') return false;
  return utf8Encode(json).length + 32 <= IE_BODY_BUDGET_BYTES;
}
