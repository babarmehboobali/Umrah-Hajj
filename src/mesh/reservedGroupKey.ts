/**
 * The RoamMesh public Nearby room uses a well-known group key (SHA-256 of a fixed label).
 * Hajj phones must never accept that key as a private group (invite / QR / create) and must
 * never offer those frames to the internet bridge. Radio community-relay of the opaque
 * ciphertext may continue, with a short TTL.
 *
 * Wire compatible with RoamMesh `nearbyChannelKeyBase64` / `isReservedGroupKey`.
 */
import { sha256 } from '@noble/hashes/sha256';

export const PUBLIC_NEARBY_LABEL = 'roammesh-public-nearby-v1';
/** Public frames hop at most this far (private groups keep 4, SOS 6). */
export const PUBLIC_NEARBY_TTL = 3;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '=') + (i + 2 < bytes.length ? B64[n & 63]! : '=');
  }
  return out;
}

/** 32-byte channel key = SHA-256("roammesh-public-nearby-v1"), base64 (same format as every group key). */
export function nearbyChannelKeyBase64(label: string = PUBLIC_NEARBY_LABEL): string {
  return toBase64(sha256(new TextEncoder().encode(label)));
}

/** The Nearby key is public: it must never be accepted as a private group key (invite, QR or manual entry). */
export function isReservedGroupKey(keyBase64: string | null | undefined): boolean {
  if (!keyBase64) return false;
  return keyBase64.trim() === nearbyChannelKeyBase64() || keyBase64.trim() === nearbyChannelKeyBase64('smartpath-friend-carry-v1');
}

/** True when a join/QR deep link carries the well-known RoamMesh public Nearby key. */
export function inviteCarriesReservedKey(url: string): boolean {
  try {
    const qIndex = url.indexOf('?');
    if (qIndex < 0) return false;
    const k = new URLSearchParams(url.slice(qIndex + 1)).get('k');
    return Boolean(k && isReservedGroupKey(k));
  } catch {
    return false;
  }
}

