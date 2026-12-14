/**
 * Fetch delegation — how a device WITHOUT internet lets a nearby gateway collect its waiting (sealed) messages.
 *
 * The owner signs a short-lived permission naming one inbox address, one gateway (by the pseudonym key the gateway
 * showed on the link) and a packet limit. The hub checks the owner's signature and that the inbox address belongs
 * to the signing key, and the gateway must prove it holds the named pseudonym key. The gateway receives ciphertext
 * only; it cannot open, delete or re-address anything, and the permission dies after a few minutes.
 *
 * Privacy note: the permission shows the gateway the owner's long-term signing key. The node therefore asks only
 * paired devices by default (`delegatedFetch: 'friends'`).
 *
 *   "UD" ver=1 | inboxId[16] | daySecret[32] | ownerSignPk[32] | gatewayPnPk[32] | expMs[6] | maxPackets[1] | sig[64]
 */
import { Reader, UmeshFormatError, Writer, concat, fromHex, toHex, utf8 } from './bytes';
import { sha256, verify } from './crypto';
import { type DeviceIdentity, inboxIdFrom } from './identity';

export const DELEGATION_BYTES = 186;
export const DELEGATION_MAX_TTL_MS = 15 * 60_000;
export const DELEGATION_MAX_PACKETS = 50;
const LABEL = utf8('umesh-delegate-v1');
/**
 * What the gateway signs (with the pseudonym key named in the delegation) when it presents a delegation to a hub.
 * `audience` is that hub's host name, so a hub cannot reuse the proof at another hub.
 */
export function fetchProofMessage(audience: string, delegation: Uint8Array): Uint8Array {
  return concat(utf8(`umesh-fetch-v1|${audience}|`), sha256(delegation));
}

export function buildDelegation(owner: DeviceIdentity, day: number, gatewayPnPk: Uint8Array, nowMs: number, ttlMs = 10 * 60_000, maxPackets = 20): Uint8Array {
  const body = new Writer()
    .raw(utf8('UD'))
    .u8(1)
    .fixed(fromHex(owner.inboxId(day)), 16)
    .fixed(owner.inboxDaySecret(day), 32)
    .fixed(owner.signPk, 32)
    .fixed(gatewayPnPk, 32)
    .u48(nowMs + Math.min(DELEGATION_MAX_TTL_MS, Math.max(30_000, ttlMs)))
    .u8(Math.max(1, Math.min(DELEGATION_MAX_PACKETS, maxPackets)))
    .done();
  return concat(body, owner.sign(concat(LABEL, body)));
}

export interface Delegation {
  inboxId: string;
  daySecret: Uint8Array;
  ownerSignPk: Uint8Array;
  gatewayPnPk: Uint8Array;
  expMs: number;
  maxPackets: number;
}

export type DelegationResult = { ok: true; delegation: Delegation } | { ok: false; reason: string };

export function parseDelegation(raw: Uint8Array, nowMs: number): DelegationResult {
  try {
    if (raw.length !== DELEGATION_BYTES) return { ok: false, reason: 'bad_length' };
    const body = raw.subarray(0, DELEGATION_BYTES - 64);
    const r = new Reader(body);
    const magic = r.bytes(2);
    if (magic[0] !== 0x55 || magic[1] !== 0x44) return { ok: false, reason: 'bad_magic' };
    if (r.u8() !== 1) return { ok: false, reason: 'unsupported_version' };
    const inboxId = toHex(r.bytes(16));
    const daySecret = r.bytes(32);
    const ownerSignPk = r.bytes(32);
    const gatewayPnPk = r.bytes(32);
    const expMs = r.u48();
    const maxPackets = r.u8();
    r.end();
    if (nowMs >= expMs) return { ok: false, reason: 'expired' };
    if (expMs - nowMs > DELEGATION_MAX_TTL_MS + 2 * 60_000) return { ok: false, reason: 'ttl_too_long' };
    if (maxPackets < 1 || maxPackets > DELEGATION_MAX_PACKETS) return { ok: false, reason: 'bad_limit' };
    if (inboxIdFrom(ownerSignPk, daySecret) !== inboxId) return { ok: false, reason: 'not_the_owner' };
    if (!verify(ownerSignPk, concat(LABEL, body), raw.subarray(DELEGATION_BYTES - 64))) return { ok: false, reason: 'bad_signature' };
    return { ok: true, delegation: { inboxId, daySecret, ownerSignPk, gatewayPnPk, expMs, maxPackets } };
  } catch (e) {
    if (e instanceof UmeshFormatError) return { ok: false, reason: 'malformed' };
    throw e;
  }
}
