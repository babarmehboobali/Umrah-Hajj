/**
 * §99 step 3, A19 (U027): receiver storage check for the bulk lane (videos, documents).
 *
 * Before asking for a file (mreq) and before keeping the chunks of a file the sender streams unasked, the receiver
 * checks free space. Below about 2 × the file size plus a margin it defers: nothing is requested, no partial file is
 * written, and the card says "Not enough storage". The sender learns nothing (accept or defer only, never a number).
 * An unknown free-space figure (API missing or failing) allows the transfer: the existing save failure path still
 * marks a failed save, so an unreadable figure never blocks receiving.
 */

/** Head-room kept on top of 2 × the file size (the sealed blob in memory, the saved copy, the OS). */
export const BULK_STORAGE_MARGIN_BYTES = 8 * 1024 * 1024;

/** Pure: is there room for a received bulk file of `size` bytes? NaN / unknown free space counts as room. */
export function hasRoomForBulk(freeBytes: number, size: number): boolean {
  if (!Number.isFinite(freeBytes) || freeBytes < 0) return true;
  if (!Number.isFinite(size) || size <= 0) return true;
  return freeBytes >= 2 * size + BULK_STORAGE_MARGIN_BYTES;
}

/** Free bytes on the app's storage, or NaN when the platform cannot say. Never throws. */
export async function freeDiskBytes(): Promise<number> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('expo-file-system/legacy') as { getFreeDiskStorageAsync?: () => Promise<number> };
    if (typeof fs.getFreeDiskStorageAsync !== 'function') return Number.NaN;
    const n = await fs.getFreeDiskStorageAsync();
    return typeof n === 'number' ? n : Number.NaN;
  } catch {
    return Number.NaN;
  }
}
