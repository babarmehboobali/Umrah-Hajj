/**
 * Foreign-mesh adapter layer (v11.4 interop, feature-flagged OFF by default).
 *
 * A ForeignMeshAdapter speaks ONE open third-party BLE mesh protocol from its published spec. The InteropGateway
 * (gateway.ts) sits beside our relay and translates PUBLIC/broadcast traffic only:
 *   foreign radio  --ingest-->  labelled UI message + opaque "tunnel" body carried inside OUR sealed mesh frames
 *   our mesh tunnel --reemit--> the ORIGINAL foreign bytes (signature intact) on the far side's foreign radio
 *   our user (explicit "post to nearby public chat") --> a foreign public message signed by a separate gateway key
 * Our group/private traffic is NEVER translated out; foreign private (encrypted) traffic is never decrypted.
 */
export type ForeignNetwork = 'bitchat';

export interface ForeignPublicMessage {
  network: ForeignNetwork;
  /** Stable dedup id (hex) — the same id at every gateway that sees this message. */
  foreignId: string;
  senderId: string; // foreign peer id (hex)
  senderNick: string;
  text: string;
  timestampMs: number;
  /** True only if the foreign signature verified against a key we learned from a verified announce. */
  verified: boolean;
}

export type AdapterEvent =
  | { kind: 'message'; msg: ForeignPublicMessage; tunnel: ForeignTunnelBody | null }
  | { kind: 'peer'; network: ForeignNetwork; senderId: string; nick: string; tunnel: ForeignTunnelBody | null }
  | { kind: 'ignored'; reason: string };

/** Rides INSIDE our normal sealed+signed mesh envelope on channel 'interop' (so our encryption is unchanged). */
export interface ForeignTunnelBody {
  k: 'ftun';
  net: ForeignNetwork;
  /** dedup id */
  fid: string;
  /** original foreign packet bytes, base64 (≤ TUNNEL_MAX_RAW_BYTES) */
  raw: string;
  /** foreign hops left when we captured it (already decremented for the capture hop) */
  hl: number;
  /** our member ids of gateways that already injected this into a foreign radio (loop prevention) */
  gw: number[];
}

export const TUNNEL_MAX_RAW_BYTES = 2048;

export interface ForeignMeshAdapter {
  readonly network: ForeignNetwork;
  /** Short factual UI label, e.g. "via BitChat". Never used as our branding. */
  readonly label: string;
  /** Raw bytes received on the foreign GATT characteristic. Never throws. */
  ingest(raw: Uint8Array, nowMs: number): AdapterEvent[];
  /** Decode a tunnel body into frames ready to write to the foreign radio (null = refuse). */
  reemit(body: ForeignTunnelBody, nowMs: number): Uint8Array[] | null;
  /** Our presence on the foreign mesh. */
  buildAnnounce(nickname: string, nowMs: number): Uint8Array[];
  /** User-initiated public post. Returns frames for the radio plus a tunnel body for far gateways. */
  buildPublicMessage(text: string, nowMs: number): { frames: Uint8Array[]; tunnel: ForeignTunnelBody } | null;
}

export function isForeignTunnelBody(x: unknown): x is ForeignTunnelBody {
  if (!x || typeof x !== 'object') return false;
  const b = x as Record<string, unknown>;
  return (
    b.k === 'ftun' &&
    b.net === 'bitchat' &&
    typeof b.fid === 'string' &&
    /^[0-9a-f]{32}$/.test(b.fid) &&
    typeof b.raw === 'string' &&
    b.raw.length <= Math.ceil(TUNNEL_MAX_RAW_BYTES / 3) * 4 &&
    typeof b.hl === 'number' &&
    Number.isInteger(b.hl) &&
    b.hl >= 0 &&
    b.hl <= 7 &&
    Array.isArray(b.gw) &&
    b.gw.length <= 16 &&
    b.gw.every((g) => typeof g === 'number' && Number.isInteger(g))
  );
}
