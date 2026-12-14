/**
 * Device identity for the unified mesh.
 *
 * One 32-byte master secret per install (kept in the platform secure store by the app). Everything else is derived:
 *   - a long-term Ed25519 signing key  → the stable, self-certifying deviceId (first 16 bytes of a hash of the key)
 *   - a long-term X25519 key           → sealed delivery to this device, pairwise secrets with contacts
 *   - one Ed25519 pseudonym key per UTC day → signs relayed packets, so strangers cannot follow a device across days
 *   - an inbox seed (shared with contacts only) → the daily inbox address contacts post to
 *
 * The device identity is NOT the user identity: it carries no name, phone number, group or friend list, and each
 * application keeps its own profiles, friends and groups exactly as before.
 */
import { Reader, UmeshFormatError, Writer, concat, ctEqual, fromB64u, toB64u, toHex, utf8 } from './bytes';
import { UmeshCryptoError, dh, dhPublicKey, hkdf, hmacSha256, randomBytes, sha256, sign, signPublicKey, verify } from './crypto';

/** Application namespaces (one byte on the wire). 128–254 are reserved for authorised SDK adopters. */
export const APP_ROAMMESH = 1;
export const APP_HAJJ = 2;
export const APP_SDK_FIRST = 128;

export function isKnownApp(app: number): boolean {
  return app === APP_ROAMMESH || app === APP_HAJJ || (app >= APP_SDK_FIRST && app <= 254);
}

export const MS_PER_DAY = 86_400_000;
export function utcDay(ms: number): number {
  return Math.floor(ms / MS_PER_DAY);
}

const KDF_SALT = 'umesh-v1';

export function deviceIdFromSignPk(signPk: Uint8Array): string {
  return toHex(sha256(utf8('umesh-device-v1'), signPk).subarray(0, 16));
}

function u32be(v: number): Uint8Array {
  return Uint8Array.of((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}

/** Per-day value contacts and the owner can both compute; it is what the owner shows the hub to claim the inbox. */
export function inboxDaySecret(inboxSeed: Uint8Array, day: number): Uint8Array {
  return sha256(utf8('umesh-inbox-day-v1'), inboxSeed, u32be(day));
}

/**
 * Daily inbox address (32 hex). It commits to the owner's signing key: knowing it lets a contact POST, but only the
 * holder of that signing key can attach as the owner (the hub checks id = H(signPk ‖ daySecret) and the key).
 */
export function inboxIdFrom(signPk: Uint8Array, daySecret: Uint8Array): string {
  return toHex(sha256(utf8('umesh-inbox-id-v1'), signPk, daySecret).subarray(0, 16));
}

export interface Pseudonym {
  readonly day: number;
  readonly pk: Uint8Array;
  sign(message: Uint8Array): Uint8Array;
}

export interface Contact {
  deviceId: string;
  app: number;
  caps: number;
  signPk: Uint8Array;
  dhPk: Uint8Array;
  inboxSeed: Uint8Array;
  inboxGen: number;
}

export function contactInboxId(c: Pick<Contact, 'signPk' | 'inboxSeed'>, day: number): string {
  return inboxIdFrom(c.signPk, inboxDaySecret(c.inboxSeed, day));
}

export class DeviceIdentity {
  readonly deviceId: string;
  readonly signPk: Uint8Array;
  readonly dhPk: Uint8Array;
  private readonly master: Uint8Array;
  private readonly signSeed: Uint8Array;
  private readonly dhPriv: Uint8Array;
  private inboxGeneration: number;
  private pseudonyms = new Map<number, Pseudonym>();
  private pairKeys = new Map<string, Uint8Array>();
  private pairOrigins = new Map<string, Pseudonym>();

  private constructor(master: Uint8Array, inboxGeneration: number) {
    if (master.length !== 32) throw new UmeshCryptoError('master secret must be 32 bytes');
    this.master = master.slice();
    this.signSeed = hkdf(this.master, KDF_SALT, 'device-sign', 32);
    this.dhPriv = hkdf(this.master, KDF_SALT, 'device-dh', 32);
    this.signPk = signPublicKey(this.signSeed);
    this.dhPk = dhPublicKey(this.dhPriv);
    this.deviceId = deviceIdFromSignPk(this.signPk);
    this.inboxGeneration = inboxGeneration;
  }

  static create(): DeviceIdentity {
    return new DeviceIdentity(randomBytes(32), 0);
  }

  /** Restores from the value returned by exportSecret() (kept in the secure store; never logged, never sent). */
  static fromSecret(secret: Uint8Array): DeviceIdentity {
    if (secret.length !== 34) throw new UmeshCryptoError('bad identity secret');
    return new DeviceIdentity(secret.subarray(0, 32), (secret[32]! << 8) | secret[33]!);
  }

  exportSecret(): Uint8Array {
    return concat(this.master, Uint8Array.of(this.inboxGeneration >> 8, this.inboxGeneration & 0xff));
  }

  sign(message: Uint8Array): Uint8Array {
    return sign(this.signSeed, message);
  }

  /** X25519 with the long-term key (sealed delivery). */
  dh(peerPublic: Uint8Array): Uint8Array {
    return dh(this.dhPriv, peerPublic);
  }

  /** Symmetric key shared with one contact (both sides derive the same 32 bytes). */
  pairKey(contactDhPk: Uint8Array): Uint8Array {
    const id = toHex(contactDhPk);
    let k = this.pairKeys.get(id);
    if (!k) {
      k = hkdf(this.dh(contactDhPk), KDF_SALT, 'pair', 32);
      this.pairKeys.set(id, k);
      if (this.pairKeys.size > 1024) this.pairKeys.delete(this.pairKeys.keys().next().value as string);
    }
    return k;
  }

  pseudonym(day: number): Pseudonym {
    let p = this.pseudonyms.get(day);
    if (!p) {
      const seed = hkdf(this.master, KDF_SALT, `pseudonym|${day}`, 32);
      const pk = signPublicKey(seed);
      p = { day, pk, sign: (m: Uint8Array) => sign(seed, m) };
      this.pseudonyms.set(day, p);
      if (this.pseudonyms.size > 8) this.pseudonyms.delete(this.pseudonyms.keys().next().value as number);
    }
    return p;
  }

  /**
   * The key that signs packets between this device and one contact on one day ('out': sent by this device,
   * 'in': sent to it). Both ends derive the same key pair from their pair key. So a recipient knows in advance
   * which origin keys its contacts will use — which is what lets the hub keep a share of the mailbox for each of
   * them (inbox.js) — while to everybody else the key is random and differs per contact, direction and day: a relay
   * cannot tell that two packets to different people come from one device.
   *
   * Because the recipient could sign with it as well, this key says nothing about who sent a packet. That is the
   * job of the certificate inside the seal, which names the recipient (envelope.ts).
   */
  pairOrigin(contact: Pick<Contact, 'signPk' | 'dhPk'>, day: number, direction: 'out' | 'in'): Pseudonym {
    const cacheKey = `${direction}|${day}|${toHex(contact.signPk)}`;
    let p = this.pairOrigins.get(cacheKey);
    if (!p) {
      const from = direction === 'out' ? this.signPk : contact.signPk;
      const to = direction === 'out' ? contact.signPk : this.signPk;
      const seed = hkdf(this.pairKey(contact.dhPk), KDF_SALT, concat(utf8('pair-origin|'), u32be(day), from, to), 32);
      const pk = signPublicKey(seed);
      p = { day, pk, sign: (m: Uint8Array) => sign(seed, m) };
      this.pairOrigins.set(cacheKey, p);
      if (this.pairOrigins.size > 4096) this.pairOrigins.delete(this.pairOrigins.keys().next().value as string);
    }
    return p;
  }

  /** Secret filler bytes, for padding lists whose length would otherwise tell how many contacts this device has. */
  filler(label: string, length: number): Uint8Array {
    return hkdf(this.master, KDF_SALT, `filler|${label}`, length);
  }

  get inboxGen(): number {
    return this.inboxGeneration;
  }

  inboxSeed(): Uint8Array {
    return hkdf(this.master, KDF_SALT, `inbox-seed|${this.inboxGeneration}`, 32);
  }

  /** Start a new inbox seed (after removing a contact). Remaining contacts must receive a fresh card. */
  rotateInboxSeed(): void {
    if (this.inboxGeneration >= 0xffff) throw new UmeshCryptoError('inbox generation exhausted');
    this.inboxGeneration += 1;
  }

  inboxDaySecret(day: number): Uint8Array {
    return inboxDaySecret(this.inboxSeed(), day);
  }

  inboxId(day: number): string {
    return inboxIdFrom(this.signPk, this.inboxDaySecret(day));
  }

  /** Inbox ids this device should collect from: `retentionDays` back, plus tomorrow near midnight (sender clock skew). */
  inboxIdsToWatch(nowMs: number, retentionDays: number): string[] {
    const today = utcDay(nowMs);
    const out: string[] = [];
    const msIntoDay = nowMs - today * MS_PER_DAY;
    if (MS_PER_DAY - msIntoDay <= 15 * 60_000) out.push(this.inboxId(today + 1));
    for (let d = today; d >= today - Math.max(0, retentionDays); d--) out.push(this.inboxId(d));
    return out;
  }

  asContact(app: number, caps: number): Contact {
    return { deviceId: this.deviceId, app, caps, signPk: this.signPk, dhPk: this.dhPk, inboxSeed: this.inboxSeed(), inboxGen: this.inboxGeneration };
  }
}

// ------------------------------------------------------------------ contact cards
const CARD_PREFIX = 'UMC1:';
const CARD_LABEL = utf8('umesh-card-v1');
/** Cards older than this are refused at pairing time (a stale screenshot of a QR code should not pair). */
export const CARD_MAX_AGE_MS = 30 * MS_PER_DAY;

/**
 * A contact card is what two devices exchange when their users pair (QR code, or through the app's existing
 * authenticated friend channel). It contains the inbox seed, so it is as sensitive as a friend invite: show it only
 * to the person being paired.
 */
export function encodeContactCard(id: DeviceIdentity, app: number, caps: number, nowMs: number): string {
  const body = new Writer()
    .raw(utf8('UC'))
    .u8(1)
    .u8(app)
    .u32(caps >>> 0)
    .fixed(id.signPk, 32)
    .fixed(id.dhPk, 32)
    .fixed(id.inboxSeed(), 32)
    .u16(id.inboxGen)
    .u48(nowMs)
    .done();
  return CARD_PREFIX + toB64u(concat(body, id.sign(concat(CARD_LABEL, body))));
}

export type CardResult = { ok: true; contact: Contact; issuedMs: number } | { ok: false; reason: string };

export function decodeContactCard(text: string, nowMs: number): CardResult {
  try {
    if (typeof text !== 'string' || !text.startsWith(CARD_PREFIX) || text.length > 600) return { ok: false, reason: 'not_a_card' };
    const raw = fromB64u(text.slice(CARD_PREFIX.length));
    if (raw.length !== 112 + 64) return { ok: false, reason: 'bad_length' };
    const body = raw.subarray(0, 112);
    const sig = raw.subarray(112);
    const r = new Reader(body);
    const magic = r.bytes(2);
    if (magic[0] !== 0x55 || magic[1] !== 0x43) return { ok: false, reason: 'bad_magic' };
    if (r.u8() !== 1) return { ok: false, reason: 'unsupported_version' };
    const app = r.u8();
    const caps = r.u32();
    const signPk = r.bytes(32);
    const dhPk = r.bytes(32);
    const inboxSeed = r.bytes(32);
    const inboxGen = r.u16();
    const issuedMs = r.u48();
    r.end();
    if (!isKnownApp(app)) return { ok: false, reason: 'unknown_app' };
    if (!verify(signPk, concat(CARD_LABEL, body), sig)) return { ok: false, reason: 'bad_signature' };
    if (issuedMs > nowMs + 10 * 60_000 || nowMs - issuedMs > CARD_MAX_AGE_MS) return { ok: false, reason: 'stale_card' };
    return { ok: true, issuedMs, contact: { deviceId: deviceIdFromSignPk(signPk), app, caps, signPk, dhPk, inboxSeed, inboxGen } };
  } catch (e) {
    if (e instanceof UmeshFormatError) return { ok: false, reason: 'malformed' };
    throw e;
  }
}

// ------------------------------------------------------------------ friend recognition without disclosure
export const FRIEND_HINT_BYTES = 8;

/**
 * A hint lets two devices that hold each other's card recognise one another inside a link handshake without telling
 * a stranger who they are: it is a MAC under the pair key over the handshake transcript. The role byte stops a
 * stranger from simply echoing the hints it was sent.
 */
export function friendHint(pairKey: Uint8Array, transcript: Uint8Array, role: 'I' | 'R'): Uint8Array {
  return hmacSha256(pairKey, utf8(`umesh-friend-v1|${role}|`), transcript).subarray(0, FRIEND_HINT_BYTES);
}

export function matchFriendHint(
  id: DeviceIdentity,
  contacts: readonly Contact[],
  peerHints: readonly Uint8Array[],
  transcript: Uint8Array,
  peerRole: 'I' | 'R',
): Contact | null {
  if (peerHints.length === 0) return null;
  for (const c of contacts) {
    let expected: Uint8Array;
    try {
      expected = friendHint(id.pairKey(c.dhPk), transcript, peerRole);
    } catch {
      continue;
    }
    for (const h of peerHints) if (ctEqual(h, expected)) return c;
  }
  return null;
}
