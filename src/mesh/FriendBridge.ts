/**
 * 1.4.0 / 11.9.0 (t577u, field bug "online by internet, nothing passes"): private friend messages used to travel only
 * over the Nearby radio, so a friend who was online but out of radio range never received them (single tick forever).
 * They now ALSO go through the internet bridge, in the same end-to-end sealed form, on a private rendezvous tag that only
 * the two friends can compute (X25519 shared secret of their direct keys). The relay server only ever sees an opaque
 * 32-hex tag and ciphertext. Pure rules here; the wiring is in nearbyFriends.ts and P2PMeshBridge.ts.
 */
import { x25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { routingTagFor, utcDayIndex } from './InternetBridge';

/** A friend heard on the radio inside this window is "nearby": the first send does not need the internet. */
export const FRIEND_NEARBY_WINDOW_MS = 60_000;
/** Upper bound of friend tags polled (2 per friend: today and yesterday). */
export const FRIEND_BRIDGE_MAX_TAGS = 200;

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s);
}
function unb64(str: string): Uint8Array {
  const s = atob(str);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Symmetric pair key: the same on both phones, independent of member ids (which change on restore). null = bad key. */
export function deriveFriendBridgeKey(myPrivate: Uint8Array, theirPublicB64: string): string | null {
  try {
    const their = unb64(theirPublicB64);
    if (their.length !== 32 || myPrivate.length !== 32) return null;
    const shared = x25519.getSharedSecret(myPrivate, their);
    return b64(sha256(new Uint8Array([...utf8ToBytes('smartpath-friend-bridge-v1'), ...shared])));
  } catch {
    return null;
  }
}

/** Rendezvous tag for one UTC day (a different namespace from group tags, so a group tag can never collide with it). */
export function friendTagFor(keyB64: string, day: number): string {
  return routingTagFor(`friend-bridge-v1|${keyB64}`, day);
}

/** Today's and yesterday's tag (a message sent just before midnight UTC is still picked up). */
export function friendTagsFor(keyB64: string, nowMs: number): [string, string] {
  const d = utcDayIndex(nowMs);
  return [friendTagFor(keyB64, d), friendTagFor(keyB64, d - 1)];
}

export interface BridgeRouteInput {
  /** The internet bridge is on, configured and online right now. */
  bridgeUsable: boolean;
  /** How many times this item was already sent (0 = first send). */
  tries: number;
  /** When a frame from this friend was last received over the radio (null = never). */
  lastNearbyMs: number | null;
  now: number;
}

/**
 * Should this send ALSO go through the internet bridge?
 * yes when the bridge is usable and: the friend is not reachable nearby, or a previous nearby send was not confirmed yet.
 * A friend heard nearby a moment ago gets the radio only on the first try (no data used); any retry adds the bridge.
 */
export function bridgeRouteWanted(i: BridgeRouteInput): boolean {
  if (!i.bridgeUsable) return false;
  if (i.tries >= 1) return true;
  if (i.lastNearbyMs === null) return true;
  return i.now - i.lastNearbyMs > FRIEND_NEARBY_WINDOW_MS;
}

/** Short hex fingerprint of a tag set (change detection only). */
export function tagSetSignature(tags: readonly string[]): string {
  return bytesToHex(sha256(utf8ToBytes([...tags].sort().join(',')))).slice(0, 16);
}
