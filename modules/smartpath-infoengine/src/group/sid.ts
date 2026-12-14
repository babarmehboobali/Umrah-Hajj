// SmartPath Apps — confidential. Group session id (section 5.2):
// sid = 0x01 ‖ u16be(memberId) ‖ u48be(epochMs) ‖ rand[9]; the epoch is sid[3..18] (15 bytes).
import { concatBytes, isMemberId, readU48be, toHex, u16be, u48be } from './bytes';
import { IE_EPOCH_BYTES, IE_SID_BYTES, IE_SID_VERSION } from './constants';

export interface GroupSid {
  readonly version: 1;
  readonly memberId: number;
  readonly epochMs: number;
  readonly epoch: Uint8Array;
  readonly bytes: Uint8Array;
  readonly hex: string;
}

const MAX_U48 = 2 ** 48 - 1;

/** 15 bytes: u48be(nowMs) ‖ 9 random bytes. Throws if nowMs is not an integer in 0..2^48-1 or the RNG misbehaves. */
export function newEpoch(nowMs: number, randomBytes: (n: number) => Uint8Array): Uint8Array {
  if (!Number.isInteger(nowMs) || nowMs < 0 || nowMs > MAX_U48) throw new RangeError('sid: epoch time out of range');
  const r = randomBytes(9);
  if (!(r instanceof Uint8Array) || r.length !== 9) throw new Error('sid: randomBytes did not return 9 bytes');
  return concatBytes(u48be(nowMs), r);
}

/** Throws RangeError when memberId ∉ 1..65535 or epoch.length ≠ 15. */
export function groupSid(memberId: number, epoch: Uint8Array): GroupSid {
  if (!isMemberId(memberId)) throw new RangeError('sid: memberId must be 1..65535');
  if (!(epoch instanceof Uint8Array) || epoch.length !== IE_EPOCH_BYTES) throw new RangeError('sid: epoch must be 15 bytes');
  const bytes = concatBytes(Uint8Array.of(IE_SID_VERSION), u16be(memberId), epoch);
  return Object.freeze({ version: 1 as const, memberId, epochMs: readU48be(bytes, 3), epoch: bytes.slice(3), bytes, hex: toHex(bytes) });
}

export function parseGroupSid(bytes: Uint8Array): GroupSid | null {
  if (!(bytes instanceof Uint8Array) || bytes.length !== IE_SID_BYTES || bytes[0] !== IE_SID_VERSION) return null;
  const memberId = (bytes[1]! << 8) | bytes[2]!;
  if (!isMemberId(memberId)) return null;
  return groupSid(memberId, bytes.slice(3));
}
