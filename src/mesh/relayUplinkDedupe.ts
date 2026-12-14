/**
 * B3.3 (device: retry amplification). A sender retries a message every 15-20 s until every recipient acks, and each
 * retry is sealed again (a new frame id), so a gateway uploaded and counted every retry while a recipient was
 * unreachable (about 140 KB/h per stuck message). The gateway now uploads one LOGICAL message (channel + sender +
 * message id, which retries keep; the id is read from the group-decrypted body) once per window. One upload per window
 * is enough: the Worker keeps the frame and the recipient's own-tag backfill reaches back further than the window.
 * SOS repeats carry a fresh position and battery, so they pass once a minute. Frames without a message id (acks,
 * receipts) are not held back here; foreign frames are opaque and are bounded by the foreign relay budget instead.
 */
/** Same as the bridge's fresh window for queued uploads. */
export const UPLINK_DEDUPE_MS = 30 * 60 * 1000;
export const SOS_UPLINK_DEDUPE_MS = 60 * 1000;
const MAX_KEYS = 2000;

export class RelayUplinkDedupe {
  /** B3.4 task A: when the logical message was handed to the bridge, and as which frame (the queued copy). */
  private readonly marks = new Map<string, { at: number; frameId?: string }>();
  constructor(private readonly maxKeys: number = MAX_KEYS) {}

  private static key(ch: string, sender: number, id: string | undefined): string | null {
    if (typeof id !== 'string' || id === '' || id.length > 128) return null;
    return `${ch}|${sender}|${id}`;
  }

  private static windowFor(ch: string): number {
    return ch === 'sos' ? SOS_UPLINK_DEDUPE_MS : UPLINK_DEDUPE_MS;
  }

  /**
   * True when this logical message was handed to the bridge within its window (the retry is not uploaded again).
   * B3.4 task A (review): `holds` says whether the bridge still holds the marked frame (queued or uploaded). A queued
   * copy dropped without upload (battery dip, Stop All, allowance, overflow, expiry) ends the mark, so the sender's next
   * retry is uploaded instead of being refused for the rest of the window.
   */
  seen(ch: string, sender: number, id: string | undefined, now: number, holds?: (frameId: string) => boolean): boolean {
    const k = RelayUplinkDedupe.key(ch, sender, id);
    if (!k) return false;
    const m = this.marks.get(k);
    if (m === undefined) return false;
    if (now - m.at > RelayUplinkDedupe.windowFor(ch) || now < m.at) {
      this.marks.delete(k);
      return false;
    }
    if (holds && m.frameId !== undefined && !holds(m.frameId)) {
      this.marks.delete(k);
      return false;
    }
    return true;
  }

  /** Called when the bridge accepted the frame (a refused offer is not marked, so a later retry may go). */
  mark(ch: string, sender: number, id: string | undefined, now: number, frameId?: string): void {
    const k = RelayUplinkDedupe.key(ch, sender, id);
    if (!k) return;
    this.marks.delete(k);
    this.marks.set(k, frameId === undefined ? { at: now } : { at: now, frameId });
    while (this.marks.size > this.maxKeys) {
      const oldest = this.marks.keys().next().value;
      if (oldest === undefined) break;
      this.marks.delete(oldest);
    }
  }

  size(): number {
    return this.marks.size;
  }

  clear(): void {
    this.marks.clear();
  }
}
