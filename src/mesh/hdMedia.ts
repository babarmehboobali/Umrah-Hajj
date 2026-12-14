/**
 * v11.4.2 — WhatsApp-style HD photos and voice that follow the link, with a normal fallback
 * so older Hajj and RoamMesh builds still receive a usable clip.
 *
 * Default (normal) stays 640 px JPEG under MAX_PHOTO_B64 and 25 s Opus.
 * Fast direct links (Nearby / Wi-Fi Direct / LAN) may carry an HD upgrade: photo up to 1600 px
 * (~400 KB) or voice up to 60 s at a higher bitrate, chunked on the native "live" channel
 * (BLE GATT is skipped). Bluetooth-only HD is a smaller 960 px upgrade within a safe BLE budget.
 * Relays, the internet bridge, DTN and foreign groups never carry HD. Receivers cap decodes.
 */
import type { MeshLinks } from '@modules/umrah-p2p-bridge';

export const HD_PHOTO_FAST_SIDE = 1600;
/** Binary cap for a fast-link HD JPEG ("about 400 KB"). */
export const HD_PHOTO_FAST_MAX_BYTES = 400 * 1024;
export const HD_PHOTO_FAST_MAX_B64 = Math.ceil((HD_PHOTO_FAST_MAX_BYTES * 4) / 3);
export const HD_PHOTO_BLE_SIDE = 960;
/** Safe BLE budget for a direct-only HD upgrade (base64 chars, chunked). */
export const HD_PHOTO_BLE_MAX_B64 = 140_000;
export const HD_VOICE_NORMAL_SEC = 25;
export const HD_VOICE_FAST_SEC = 60;
export const HD_VOICE_NORMAL_BITRATE = 16_000;
export const HD_VOICE_FAST_BITRATE = 24_000;
export const HD_VOICE_FAST_MAX_B64 = 400_000;
export const HD_CHUNK_CHARS = 10_000;
export const HD_MAX_CHUNKS = 60;
export const HD_ASSEMBLE_TTL_MS = 2 * 60_000;
export const HD_KIND = 'hd' as const;

export const HD_PHOTO_FAST_LADDER: ReadonlyArray<readonly [number, number]> = [
  [1600, 0.7],
  [1280, 0.65],
  [1024, 0.6],
  [960, 0.55],
];
export const HD_PHOTO_BLE_LADDER: ReadonlyArray<readonly [number, number]> = [
  [960, 0.55],
  [800, 0.5],
  [640, 0.5],
];

export type HdMediaKind = 'photo' | 'voice';
export type HdSendPlan = 'normal' | 'hd_fast' | 'hd_ble' | 'hd_wait_for_fast';

export interface HdMediaChunk {
  k: typeof HD_KIND;
  mid: string;
  kind: HdMediaKind;
  i: number;
  n: number;
  d: string;
  w?: number;
  h?: number;
  dur?: number;
}

export interface HdAssembled {
  mid: string;
  kind: HdMediaKind;
  b64: string;
  w?: number;
  h?: number;
  dur?: number;
}

export function hasFastMediaLink(links: MeshLinks | null | undefined): boolean {
  if (!links || !links.running) return false;
  if ((links.nearby?.length ?? 0) > 0) return true;
  if ((links.udpPeers ?? 0) > 0) return true;
  if (links.hotspotActive || links.hotspotJoined) return true;
  if (links.wifiAwareActive && (links.udpPeers ?? 0) > 0) return true;
  return false;
}

export function planHdPhoto(opts: {
  hdRequested: boolean;
  hasFastLink: boolean;
  relayOnly?: boolean;
}): Exclude<HdSendPlan, 'hd_wait_for_fast'> | 'hd_ble' {
  if (!opts.hdRequested || opts.relayOnly) return 'normal';
  return opts.hasFastLink ? 'hd_fast' : 'hd_ble';
}

export function planHdVoice(opts: {
  hdRequested: boolean;
  hasFastLink: boolean;
  durationSec: number;
  relayOnly?: boolean;
}): HdSendPlan {
  if (!opts.hdRequested || opts.relayOnly) return 'normal';
  if (opts.hasFastLink) return 'hd_fast';
  // Bluetooth cannot usefully carry a longer/higher-rate clip; offer to wait or send normal.
  if (opts.durationSec > HD_VOICE_NORMAL_SEC) return 'hd_wait_for_fast';
  return 'normal';
}

export function isWorthHdUpgrade(normalB64Len: number, hdB64Len: number, normalSide: number, hdSide: number): boolean {
  if (hdB64Len <= 0) return false;
  if (hdSide > normalSide) return true;
  return hdB64Len >= Math.round(normalB64Len * 1.15);
}

export function isHdChunk(raw: unknown): raw is HdMediaChunk {
  if (!raw || typeof raw !== 'object') return false;
  const c = raw as Record<string, unknown>;
  if (c.k !== HD_KIND) return false;
  if (typeof c.mid !== 'string' || c.mid.length < 8 || c.mid.length > 64) return false;
  if (c.kind !== 'photo' && c.kind !== 'voice') return false;
  if (typeof c.i !== 'number' || typeof c.n !== 'number' || !Number.isInteger(c.i) || !Number.isInteger(c.n)) return false;
  const i = c.i;
  const n = c.n;
  if (n < 1 || n > HD_MAX_CHUNKS || i < 0 || i >= n) return false;
  if (typeof c.d !== 'string' || c.d.length === 0 || c.d.length > HD_CHUNK_CHARS * 2) return false;
  return true;
}

export function chunkHdMedia(args: {
  mid: string;
  kind: HdMediaKind;
  b64: string;
  w?: number;
  h?: number;
  dur?: number;
}): HdMediaChunk[] {
  if (!args.b64) return [];
  const n = Math.ceil(args.b64.length / HD_CHUNK_CHARS);
  if (n < 1 || n > HD_MAX_CHUNKS) return [];
  const out: HdMediaChunk[] = [];
  for (let i = 0; i < n; i++) {
    const chunk: HdMediaChunk = {
      k: HD_KIND,
      mid: args.mid,
      kind: args.kind,
      i,
      n,
      d: args.b64.slice(i * HD_CHUNK_CHARS, (i + 1) * HD_CHUNK_CHARS),
    };
    if (i === 0) {
      if (args.w) chunk.w = args.w;
      if (args.h) chunk.h = args.h;
      if (args.dur) chunk.dur = args.dur;
    }
    out.push(chunk);
  }
  return out;
}

export function hdPayloadWithinCaps(kind: HdMediaKind, b64: string, meta: { w?: number; h?: number; dur?: number }): boolean {
  if (!b64) return false;
  if (kind === 'photo') {
    if (b64.length > HD_PHOTO_FAST_MAX_B64) return false;
    const side = Math.max(meta.w ?? 0, meta.h ?? 0);
    if (side > HD_PHOTO_FAST_SIDE) return false;
    return true;
  }
  if (b64.length > HD_VOICE_FAST_MAX_B64) return false;
  if ((meta.dur ?? 0) > HD_VOICE_FAST_SEC) return false;
  return true;
}

/** Reassembles HD upgrades. Chunks may arrive in any order; expired sets are dropped. */
export class HdMediaAssembler {
  private parts = new Map<string, { n: number; kind: HdMediaKind; got: Map<number, string>; startedMs: number; w?: number; h?: number; dur?: number }>();

  constructor(private readonly ttlMs = HD_ASSEMBLE_TTL_MS) {}

  accept(from: number, chunk: HdMediaChunk, now: number, scope = ''): HdAssembled | null {
    if (!isHdChunk(chunk)) return null;
    for (const [k, v] of this.parts) if (now - v.startedMs > this.ttlMs) this.parts.delete(k);
    const key = JSON.stringify([scope, from, chunk.mid, chunk.kind]);
    let p = this.parts.get(key);
    if (!p || p.n !== chunk.n || p.kind !== chunk.kind) {
      p = { n: chunk.n, kind: chunk.kind, got: new Map(), startedMs: now };
      this.parts.set(key, p);
    }
    if (chunk.w) p.w = chunk.w;
    if (chunk.h) p.h = chunk.h;
    if (chunk.dur) p.dur = chunk.dur;
    p.got.set(chunk.i, chunk.d);
    if (p.got.size < p.n) return null;
    const pieces: string[] = [];
    for (let i = 0; i < p.n; i++) {
      const part = p.got.get(i);
      if (part === undefined) return null;
      pieces.push(part);
    }
    this.parts.delete(key);
    const b64 = pieces.join('');
    if (!hdPayloadWithinCaps(p.kind, b64, { w: p.w, h: p.h, dur: p.dur })) return null;
    return { mid: chunk.mid, kind: p.kind, b64, w: p.w, h: p.h, dur: p.dur };
  }
}
