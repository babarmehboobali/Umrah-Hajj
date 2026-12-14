/**
 * How unified-mesh link bytes ride on the existing native "mesh" channel.
 *
 * The channel carries JSON text. A unified-mesh frame is the JSON object {"um":1,"d":"<base64url>"}; the legacy
 * parser (parseFrame in src/mesh/MeshProtocol.ts) requires `v === 2` and therefore drops it, so phones running an
 * older version — of either application — ignore these frames safely.
 */
import { fromB64u, toB64u } from './core/bytes';

const MAX_TEXT = 96 * 1024;

export function encodeLinkFrame(bytes: Uint8Array): string {
  return `{"um":1,"d":"${toB64u(bytes)}"}`;
}

/** Returns the link bytes, or null when the text is not a unified-mesh frame (the caller then treats it as legacy). */
export function decodeLinkFrame(text: string): Uint8Array | null {
  if (typeof text !== 'string' || text.length > MAX_TEXT || !text.startsWith('{"um":1,')) return null;
  try {
    const o = JSON.parse(text) as { um?: unknown; d?: unknown };
    if (o.um !== 1 || typeof o.d !== 'string') return null;
    return fromB64u(o.d);
  } catch {
    return null;
  }
}
