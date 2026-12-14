// SmartPath Apps — confidential. MX1 associated data, the layout of ie_c_api.h / ie_session.hpp (section 5.4):
// "MX1" 0x00 ‖ direction ‖ u64be(sequence) ‖ len(sid) ‖ sid.
import { concatBytes, readU64be, u64be } from './bytes';
import { IE_MAX_SEQUENCE } from './constants';

const PREFIX = Uint8Array.of(0x4d, 0x58, 0x31, 0x00);
const MAX_SEQ = BigInt(IE_MAX_SEQUENCE);

/** Throws RangeError for direction > 1, sequence < 0 or > 2^53-1, or a session id over 255 bytes. */
export function mx1AssociatedData(sessionId: Uint8Array, direction: 0 | 1, sequence: bigint): Uint8Array {
  if (direction !== 0 && direction !== 1) throw new RangeError('mx1: direction must be 0 or 1');
  if (typeof sequence !== 'bigint' || sequence < 0n || sequence > MAX_SEQ) throw new RangeError('mx1: sequence out of range');
  if (!(sessionId instanceof Uint8Array) || sessionId.length > 255) throw new RangeError('mx1: session id over 255 bytes');
  return concatBytes(PREFIX, Uint8Array.of(direction), u64be(sequence), Uint8Array.of(sessionId.length), sessionId);
}

/** Inverse of mx1AssociatedData; null for anything mx1AssociatedData cannot produce. */
export function parseMx1AssociatedData(ad: Uint8Array): { direction: 0 | 1; sequence: bigint; sessionId: Uint8Array } | null {
  if (!(ad instanceof Uint8Array) || ad.length < 14) return null;
  for (let i = 0; i < 4; i++) if (ad[i] !== PREFIX[i]) return null;
  const direction = ad[4];
  if (direction !== 0 && direction !== 1) return null;
  const sequence = readU64be(ad, 5);
  if (sequence > MAX_SEQ) return null;
  const len = ad[13]!;
  if (ad.length !== 14 + len) return null;
  return { direction, sequence, sessionId: ad.slice(14) };
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}
