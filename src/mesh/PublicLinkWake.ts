/** Coalesce native link events before waking the friend outbox. Polling covers missed callbacks. */
export class PublicLinkWake {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastWake = -Infinity;
  private readonly intervalMs = 5_000;

  constructor(private readonly wake: () => void) {}

  connected(): void {
    if (this.timer !== null) return;
    const elapsed = Date.now() - this.lastWake;
    if (elapsed >= this.intervalMs || elapsed < 0) {
      this.notify();
    } else {
      // A different peer can connect during the cooldown even if the link count stays constant.
      this.timer = setTimeout(() => {
        this.timer = null;
        this.notify();
      }, this.intervalMs - elapsed);
    }
  }

  pollGrowth(): void {
    // A poll may be the only observation of a new link. Keep one trailing wake under the same rate limit.
    this.connected();
  }

  reset(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.lastWake = -Infinity;
  }

  private notify(): void {
    this.lastWake = Date.now();
    this.wake();
  }
}
