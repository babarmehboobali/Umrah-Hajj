/**
 * BitChat fragmentation (type 0x20) — clean-room from public-domain iOS sources
 * bitchat/Services/BLE/BLEOutboundFragmentPlanner.swift and BLEFragmentAssemblyBuffer.swift @ 04995f68.
 *
 * Fragment payload: fragmentID(8) index(2,BE) total(2,BE) originalType(1) chunk(...)
 * The chunks are slices of the FULL encoded original packet. Fragment packets copy sender, timestamp, ttl, route
 * from the original, carry no signature, and are reassembled per (sender, fragmentID).
 */
import { BITCHAT_DEFAULT_FRAGMENT_SIZE, BitchatType } from './constants';
import { BitchatPacket, decodePacket, encodePacket } from './packet';

export const FRAGMENT_HEADER_SIZE = 13;
export const MAX_FRAGMENTS = 256; // deployed Android receive ceiling (BLEOutboundFragmentPlanner.privateMediaV1MaxFragments)
export const REASSEMBLY_TIMEOUT_MS = 30_000;
export const MAX_CONCURRENT_ASSEMBLIES = 128;
export const MAX_ASSEMBLY_BYTES = 1024 * 1024;

export function fragmentPacket(
  original: BitchatPacket,
  fragmentID: Uint8Array,
  chunkSize = BITCHAT_DEFAULT_FRAGMENT_SIZE,
  padding = false,
): BitchatPacket[] {
  if (fragmentID.length !== 8) throw new Error('bitchat: fragmentID must be 8 bytes');
  const size = Math.max(64, chunkSize);
  const full = encodePacket(original, padding);
  const total = Math.ceil(full.length / size);
  if (total > MAX_FRAGMENTS) throw new Error('bitchat: too many fragments');
  const out: BitchatPacket[] = [];
  for (let i = 0; i < total; i++) {
    const chunk = full.subarray(i * size, Math.min(full.length, (i + 1) * size));
    const payload = new Uint8Array(FRAGMENT_HEADER_SIZE + chunk.length);
    payload.set(fragmentID, 0);
    payload[8] = (i >> 8) & 0xff;
    payload[9] = i & 0xff;
    payload[10] = (total >> 8) & 0xff;
    payload[11] = total & 0xff;
    payload[12] = original.type;
    payload.set(chunk, FRAGMENT_HEADER_SIZE);
    out.push({
      version: original.version,
      type: BitchatType.fragment,
      senderID: original.senderID,
      recipientID: original.recipientID,
      timestamp: original.timestamp,
      payload,
      ttl: original.ttl,
      route: original.route,
      isRSR: original.isRSR,
    });
  }
  return out;
}

export interface FragmentHeader {
  key: string;
  index: number;
  total: number;
  originalType: number;
  data: Uint8Array;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export function parseFragment(p: BitchatPacket): FragmentHeader | null {
  if (p.type !== BitchatType.fragment || p.payload.length < FRAGMENT_HEADER_SIZE) return null;
  const pl = p.payload;
  const index = (pl[8]! << 8) | pl[9]!;
  const total = (pl[10]! << 8) | pl[11]!;
  if (total <= 0 || total > 10_000 || index >= total) return null;
  return { key: `${hex(p.senderID)}:${hex(pl.subarray(0, 8))}`, index, total, originalType: pl[12]!, data: pl.slice(FRAGMENT_HEADER_SIZE) };
}

interface Assembly {
  total: number;
  originalType: number;
  parts: Map<number, Uint8Array>;
  bytes: number;
  startedMs: number;
}

/** Bounded reassembler: 128 concurrent sets, 30 s timeout, 1 MiB per set, fragment count ≤ 256. */
export class FragmentReassembler {
  private sets = new Map<string, Assembly>();

  constructor(private readonly maxFragments = MAX_FRAGMENTS) {}

  get pending(): number {
    return this.sets.size;
  }

  prune(nowMs: number): void {
    for (const [k, a] of this.sets) if (nowMs - a.startedMs > REASSEMBLY_TIMEOUT_MS) this.sets.delete(k);
  }

  /** Returns the decoded original packet once every fragment has arrived; null otherwise (or on any violation). */
  add(fragment: BitchatPacket, nowMs: number): BitchatPacket | null {
    const h = parseFragment(fragment);
    if (!h || h.total > this.maxFragments) return null;
    this.prune(nowMs);
    let a = this.sets.get(h.key);
    if (!a) {
      if (this.sets.size >= MAX_CONCURRENT_ASSEMBLIES) {
        const oldest = this.sets.keys().next().value;
        if (oldest !== undefined) this.sets.delete(oldest);
      }
      a = { total: h.total, originalType: h.originalType, parts: new Map(), bytes: 0, startedMs: nowMs };
      this.sets.set(h.key, a);
    }
    if (a.total !== h.total || a.originalType !== h.originalType) {
      this.sets.delete(h.key);
      return null;
    }
    if (!a.parts.has(h.index)) {
      a.bytes += h.data.length;
      if (a.bytes > MAX_ASSEMBLY_BYTES) {
        this.sets.delete(h.key);
        return null;
      }
      a.parts.set(h.index, h.data);
    }
    if (a.parts.size < a.total) return null;
    this.sets.delete(h.key);
    const full = new Uint8Array(a.bytes);
    let o = 0;
    for (let i = 0; i < a.total; i++) {
      const part = a.parts.get(i)!;
      full.set(part, o);
      o += part.length;
    }
    const pkt = decodePacket(full);
    if (!pkt || pkt.type !== a.originalType) return null;
    return pkt;
  }
}
