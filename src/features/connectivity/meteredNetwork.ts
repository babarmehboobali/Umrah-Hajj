/**
 * B3.3 item 10: the network class the volunteer ledger counts against, without a fail-open race.
 *
 * - Every network event applies a conservative class at once (cellular, or 'unknown', which the ledger counts as
 *   metered) before the native ConnectivityManager read returns. Only that read can make a network unmetered.
 * - Each read carries the generation of the event that started it; a slower read from an earlier network is dropped,
 *   so an old 'unmetered' answer can never land after a newer metered one.
 * - A reading whose transport disagrees with the event (a hand-over in progress) never counts as unmetered.
 * - The per-user 'Treat Wi-Fi as metered' switch (hotspots and pocket MiFi that Android reports as unmetered) makes
 *   every Wi-Fi metered.
 * - recheck() re-reads the last network: on the native capability-change event and when the switch changes.
 */
import type { NetClass } from '@/mesh/relayAccounting/relayAccounting';

export type MeteredNetType = 'wifi' | 'cellular' | 'other' | 'none';

export interface MeteredReading {
  known: boolean;
  metered: boolean;
  transport: string;
}

function readingType(transport: string): MeteredNetType {
  if (transport === 'wifi' || transport === 'ethernet') return 'wifi';
  if (transport === 'cellular') return 'cellular';
  if (transport === 'none') return 'none';
  return 'other';
}

export function classifyMeteredReading(type: MeteredNetType, online: boolean, reading: MeteredReading | null, treatWifiAsMetered: boolean): NetClass {
  if (!online || type === 'none') return 'unknown';
  if (type === 'cellular') return 'cellular';
  if (!reading || !reading.known) return 'unknown';
  const seen = readingType(reading.transport);
  if (seen === 'cellular') return 'cellular';
  if (type !== 'wifi' || seen !== 'wifi') return 'unknown';
  if (treatWifiAsMetered) return 'metered_wifi';
  return reading.metered === false ? 'unmetered_wifi' : 'metered_wifi';
}

export interface MeteredTrackerDeps {
  read: () => Promise<MeteredReading | null>;
  apply: (c: NetClass) => void;
  treatWifiAsMetered: () => boolean;
}

export class MeteredNetworkTracker {
  private generation = 0;
  private last: { type: MeteredNetType; online: boolean } | null = null;

  constructor(private readonly deps: MeteredTrackerDeps) {}

  note(type: MeteredNetType, online: boolean): void {
    this.last = { type, online };
    const gen = ++this.generation;
    const treat = (): boolean => {
      try {
        return this.deps.treatWifiAsMetered() === true;
      } catch {
        return true;
      }
    };
    this.deps.apply(classifyMeteredReading(type, online, null, treat()));
    if (!online || type === 'none' || type === 'cellular') return;
    let p: Promise<MeteredReading | null>;
    try {
      p = this.deps.read();
    } catch {
      return;
    }
    p.then(
      (r) => {
        if (gen !== this.generation) return;
        this.deps.apply(classifyMeteredReading(type, online, r, treat()));
      },
      () => {
        if (gen === this.generation) this.deps.apply('unknown');
      },
    );
  }

  /** Re-read the last network (capability change, the switch, a periodic check). */
  recheck(): void {
    if (this.last) this.note(this.last.type, this.last.online);
  }
}
