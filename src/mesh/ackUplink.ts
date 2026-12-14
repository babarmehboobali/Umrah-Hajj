/**
 * B3.4 task A (B3.3 device defect: retry acks on mobile data). A sender retries a message every 15-20 s until every
 * recipient acks. Each retry is acknowledged again so a sender nearby that missed the ack hears it, but the ack also
 * went to the internet bridge every time (about 20 uploads a minute while another recipient was unreachable). Over the
 * internet one ack per message and window is enough: the Worker keeps it for every member who fetches from it.
 */
export const ACK_UPLINK_REPEAT_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 2000;

export class AckUplinkLimiter {
  private readonly uploaded = new Map<string, number>();
  constructor(private readonly maxEntries: number = MAX_ENTRIES) {}

  /** The message ids whose ack may go to the internet now (not handed to the bridge within the window). */
  internetIds(ids: readonly string[], now: number): string[] {
    return ids.filter((id) => {
      const at = this.uploaded.get(id);
      return at === undefined || now < at || now - at > ACK_UPLINK_REPEAT_MS;
    });
  }

  /** The bridge took an ack carrying these ids (a refused or offline offer is not noted). */
  noteUploaded(ids: readonly string[], now: number): void {
    for (const id of ids) {
      this.uploaded.delete(id);
      this.uploaded.set(id, now);
    }
    while (this.uploaded.size > this.maxEntries) {
      const oldest = this.uploaded.keys().next().value;
      if (oldest === undefined) break;
      this.uploaded.delete(oldest);
    }
  }

  size(): number {
    return this.uploaded.size;
  }
}
