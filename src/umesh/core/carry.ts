/**
 * Store-carry-forward queue. Holds this device's own outgoing packets and — only when the user opted in — sealed
 * packets carried for others. Strictly bounded in count and bytes; packets for others are evicted before own ones,
 * bulk before messages, and a share stays reserved for emergency (SOS-class) packets.
 */
import { toB64u, fromB64u } from './bytes';
import { type DataPacket, type Packet, type ReceiptPacket, FLAG_EMERGENCY, KIND_DATA, KIND_RECEIPT, PRIO_EMERGENCY, expiresMs, parsePacket } from './envelope';

export interface CarryEntry {
  packet: Packet;
  /** Originated on this device (never evicted for space by foreign traffic; kept until receipt or expiry). */
  own: boolean;
  /** Short id of the neighbour that handed it over ('' for own / from the internet). */
  from: string;
  /** That neighbour was a paired device (decides "friends only" bridging later). Own packets: true. */
  fromFriend: boolean;
  addedMs: number;
  /** Copies this device may still hand out (binary spray token count). */
  copies: number;
  /** Neighbours that already have it (peer ids), so it is never offered twice or handed back. */
  holders: Set<string>;
  /** Uplink to the hub: when it was last tried, how often, and whether the hub accepted it. */
  uplinkTries: number;
  uplinkNextMs: number;
  uplinked: boolean;
  /** Successful uploads so far, and when the next one is due while a receipt is still missing (0 = none planned). */
  uplinkOk: number;
  reuploadAtMs: number;
  /** An upload of this entry is in flight. */
  uplinkBusy: boolean;
}

export interface CarryLimits {
  maxOwnPackets: number;
  maxOwnBytes: number;
  maxForeignPackets: number;
  /** Fraction of the foreign allowance (count and bytes) only emergency packets may use. */
  emergencyReserve: number;
  maxUnverifiedReceipts: number;
}

export const DEFAULT_CARRY_LIMITS: Readonly<CarryLimits> = Object.freeze({
  maxOwnPackets: 200,
  maxOwnBytes: 4 * 1024 * 1024,
  maxForeignPackets: 400,
  emergencyReserve: 0.2,
  maxUnverifiedReceipts: 64,
});

export type AdmitResult = { ok: true; evicted: number } | { ok: false; reason: 'storage_full' | 'duplicate' | 'expired' | 'too_many_receipts' };

function isEmergency(p: Packet): boolean {
  return p.kind === KIND_DATA && ((p.flags & FLAG_EMERGENCY) !== 0 || p.prio === PRIO_EMERGENCY);
}

function prioOf(p: Packet): number {
  return p.kind === KIND_RECEIPT ? 0 : p.prio; // receipts are tiny and free storage elsewhere: send them first
}

export interface CarrySnapshot {
  v: 1;
  items: Array<{ raw: string; own: boolean; from: string; added: number; copies: number; up: boolean; fr?: boolean }>;
}

export class CarryStore {
  private entries = new Map<string, CarryEntry>();
  private foreignBytesNow = 0;
  private ownBytesNow = 0;
  private readonly limits: CarryLimits;

  constructor(limits: Partial<CarryLimits> = {}) {
    this.limits = { ...DEFAULT_CARRY_LIMITS, ...limits };
  }

  /** Entries are known by packet key (a digest of the content), never by message id alone: see envelope.ts. */
  private key(p: Packet): string {
    return p.key;
  }

  get(key: string): CarryEntry | undefined {
    return this.entries.get(key);
  }
  /** Every data packet held under one message id. Normally one; more if someone sent look-alikes. */
  dataWithId(id: string): CarryEntry[] {
    const out: CarryEntry[] = [];
    for (const e of this.entries.values()) if (e.packet.kind === KIND_DATA && e.packet.id === id) out.push(e);
    return out;
  }
  has(p: Packet): boolean {
    return this.entries.has(this.key(p));
  }
  get foreignBytes(): number {
    return this.foreignBytesNow;
  }
  get ownBytes(): number {
    return this.ownBytesNow;
  }
  counts(): { own: number; foreign: number } {
    let own = 0;
    let foreign = 0;
    for (const e of this.entries.values()) e.own ? own++ : foreign++;
    return { own, foreign };
  }

  private put(e: CarryEntry): void {
    this.entries.set(this.key(e.packet), e);
    if (e.own) this.ownBytesNow += e.packet.raw.length;
    else this.foreignBytesNow += e.packet.raw.length;
  }

  remove(key: string): CarryEntry | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    this.entries.delete(key);
    if (e.own) this.ownBytesNow -= e.packet.raw.length;
    else this.foreignBytesNow -= e.packet.raw.length;
    return e;
  }

  /** Queues a packet this device originated (data or its own receipt). Oldest own bulk goes first when full. */
  addOwn(packet: Packet, nowMs: number, copies = packet.copiesLeft): AdmitResult {
    if (this.has(packet)) return { ok: false, reason: 'duplicate' };
    if (nowMs >= expiresMs(packet)) return { ok: false, reason: 'expired' };
    let evicted = 0;
    const size = packet.raw.length;
    while (this.counts().own >= this.limits.maxOwnPackets || this.ownBytesNow + size > this.limits.maxOwnBytes) {
      const victim = this.pickVictim(true, isEmergency(packet));
      if (!victim) return { ok: false, reason: 'storage_full' };
      this.remove(victim);
      evicted++;
    }
    this.put({ packet, own: true, from: '', fromFriend: true, addedMs: nowMs, copies, holders: new Set(), uplinkTries: 0, uplinkNextMs: 0, uplinked: false, uplinkOk: 0, reuploadAtMs: 0, uplinkBusy: false });
    return { ok: true, evicted };
  }

  /**
   * Takes custody of a packet for someone else. `maxForeignBytes` comes from the user's storage setting; the caller
   * has already applied the participation policy and rate budgets.
   */
  admitForeign(packet: Packet, from: string, nowMs: number, maxForeignBytes: number, verifiedReceipt = false, fromFriend = false): AdmitResult {
    if (this.has(packet)) return { ok: false, reason: 'duplicate' };
    if (nowMs >= expiresMs(packet)) return { ok: false, reason: 'expired' };
    if (packet.kind === KIND_RECEIPT && !verifiedReceipt) {
      let n = 0;
      for (const e of this.entries.values()) if (!e.own && e.packet.kind === KIND_RECEIPT) n++;
      if (n >= this.limits.maxUnverifiedReceipts) return { ok: false, reason: 'too_many_receipts' };
    }
    const size = packet.raw.length;
    const emergency = isEmergency(packet);
    const reserve = emergency ? 0 : this.limits.emergencyReserve;
    const byteCap = Math.floor(maxForeignBytes * (1 - reserve));
    const countCap = Math.floor(this.limits.maxForeignPackets * (1 - reserve));
    if (size > byteCap) return { ok: false, reason: 'storage_full' };
    let evicted = 0;
    while (this.usage(emergency).bytes + size > byteCap || this.usage(emergency).count + 1 > countCap) {
      const victim = this.pickVictim(false, emergency, prioOf(packet));
      if (!victim) return { ok: false, reason: 'storage_full' };
      this.remove(victim);
      evicted++;
    }
    this.put({ packet, own: false, from, fromFriend, addedMs: nowMs, copies: packet.copiesLeft, holders: new Set(from ? [from] : []), uplinkTries: 0, uplinkNextMs: 0, uplinked: false, uplinkOk: 0, reuploadAtMs: 0, uplinkBusy: false });
    return { ok: true, evicted };
  }

  /** Foreign usage counted against the cap: everything for an emergency packet, non-emergency only otherwise. */
  private usage(forEmergency: boolean): { bytes: number; count: number } {
    if (forEmergency) return { bytes: this.foreignBytesNow, count: this.counts().foreign };
    let bytes = 0;
    let count = 0;
    for (const e of this.entries.values()) {
      if (e.own || isEmergency(e.packet)) continue;
      bytes += e.packet.raw.length;
      count++;
    }
    return { bytes, count };
  }

  /**
   * Eviction order: lowest priority class first, then the one closest to expiring. An incoming packet never evicts
   * a packet of a more important class, and only an emergency packet may evict another emergency packet.
   */
  private pickVictim(own: boolean, incomingEmergency: boolean, incomingPrio = 0): string | null {
    let bestKey: string | null = null;
    let bestPrio = -1;
    let bestExp = Number.POSITIVE_INFINITY;
    for (const [k, e] of this.entries) {
      if (e.own !== own) continue;
      if (isEmergency(e.packet) && !incomingEmergency) continue;
      const pr = prioOf(e.packet);
      if (!own && pr < incomingPrio) continue;
      const ex = expiresMs(e.packet);
      if (pr > bestPrio || (pr === bestPrio && ex < bestExp)) {
        bestKey = k;
        bestPrio = pr;
        bestExp = ex;
      }
    }
    return bestKey;
  }

  /** Drops what expired. Returns the removed entries so the node can report "expired" for its own messages. */
  expire(nowMs: number): CarryEntry[] {
    const gone: CarryEntry[] = [];
    for (const [k, e] of this.entries) {
      if (nowMs >= expiresMs(e.packet)) {
        this.remove(k);
        gone.push(e);
      }
    }
    return gone;
  }

  /** Removes every packet carried for others (consent revoked). Own packets stay. */
  clearForeign(): number {
    let n = 0;
    for (const [k, e] of this.entries) {
      if (!e.own) {
        this.remove(k);
        n++;
      }
    }
    return n;
  }

  /** Entries in sending order: priority class, then earliest deadline, then smallest. */
  ordered(): CarryEntry[] {
    return Array.from(this.entries.values()).sort((a, b) => {
      const pa = prioOf(a.packet);
      const pb = prioOf(b.packet);
      if (pa !== pb) return pa - pb;
      const ea = expiresMs(a.packet);
      const eb = expiresMs(b.packet);
      if (ea !== eb) return ea - eb;
      return a.packet.raw.length - b.packet.raw.length;
    });
  }

  ids(): string[] {
    return Array.from(this.entries.keys());
  }

  snapshot(): CarrySnapshot {
    return {
      v: 1,
      items: Array.from(this.entries.values()).map((e) => ({ raw: toB64u(e.packet.raw), own: e.own, from: e.from, added: e.addedMs, copies: e.copies, up: e.uplinked, fr: e.fromFriend })),
    };
  }

  /**
   * Restores after a restart. Every packet is parsed and verified again, so a corrupted or tampered store cannot
   * inject anything; neighbour bookkeeping is not restored (peer ids change, and offering again is harmless).
   */
  restore(raw: unknown, nowMs: number, maxForeignBytes: number): { restored: number; dropped: number } {
    const snap = raw as Partial<CarrySnapshot> | null;
    let restored = 0;
    let dropped = 0;
    if (!snap || snap.v !== 1 || !Array.isArray(snap.items)) return { restored, dropped };
    for (const it of snap.items) {
      try {
        const parsed = parsePacket(fromB64u(String(it.raw)), nowMs);
        if (!parsed.ok) {
          dropped++;
          continue;
        }
        const p: DataPacket | ReceiptPacket = parsed.packet;
        const res = it.own === true ? this.addOwn(p, nowMs, Math.max(1, Math.min(p.copyLimit, Number(it.copies) || 1))) : this.admitForeign(p, '', nowMs, maxForeignBytes, false, it.fr === true);
        if (!res.ok) {
          dropped++;
          continue;
        }
        const e = this.entries.get(this.key(p));
        if (e) {
          e.copies = Math.max(1, Math.min(p.copyLimit, Number(it.copies) || 1));
          e.uplinked = it.up === true;
          e.holders.clear();
        }
        restored++;
      } catch {
        dropped++;
      }
    }
    return { restored, dropped };
  }
}
