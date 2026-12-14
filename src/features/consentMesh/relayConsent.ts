import * as Crypto from 'expo-crypto';
import { bytesToHex, deriveUserIdFromPublicKeyHex, profileIdentity } from '@/engines/ProfileIdentity';
import type { SignedMeshEnvelope } from '@/engines/ZeroTrustSecurity';
import { isFriendVerified, useFriendsStore } from '@/store/useFriendsStore';
import { secureGetEncryptedItem, secureSetEncryptedItem } from '@/store/secureKv';
import { consentMeshRelayEnabled } from './flags';
import { verifyConsentMeshSignature } from './invitationWire';

export const RELAY_DAILY_BYTES = 64 * 1024;
export const RELAY_BATTERY_FLOOR = 40;
export const RELAY_TTL_MS = 60 * 60_000;
const DAY = 24 * RELAY_TTL_MS;
const HEX_SIGNATURE = /^[0-9a-f]{128}$/;
const STORAGE_PREFIX = 'smartpath-cm3-relay/';
const SCOPE = 'nearby-one-hop-private-text-receipts-pair';

export type RelayGrant = Readonly<{
  owner: string;
  peer: string;
  partner: string;
  session: string;
  issuedAt: number;
  expiresAt: number;
  signature: string;
}>;

let active: RelayGrant | null = null;
let generation = 0;
let queue = Promise.resolve<unknown>(undefined);
const listeners = new Set<() => void>();

function update(grant: RelayGrant | null) {
  active = grant;
  for (const listener of listeners) listener();
}

export function subscribeRelayConsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function currentRelayConsent(): RelayGrant | null {
  return active;
}

function serial<T>(action: () => Promise<T>): Promise<T> {
  const run = queue.then(action, action);
  queue = run.catch(() => {});
  return run;
}

function grantPayload(grant: Omit<RelayGrant, 'signature'>): string {
  return 'smartpath-consentmesh-relay-grant-v3\n' + JSON.stringify([
    grant.owner, grant.peer, grant.partner, grant.session, grant.issuedAt, grant.expiresAt, SCOPE,
    RELAY_DAILY_BYTES, RELAY_BATTERY_FLOOR, 0, // No queued ciphertext storage.
  ]);
}

function verifiedFriend(key: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(key)) return false;
  const friends = useFriendsStore.getState();
  if (!useFriendsStore.persist.hasHydrated()) return false;
  const userId = deriveUserIdFromPublicKeyHex(key);
  const peer = friends.friends.find(row => row.userId === userId && row.ed25519PublicKeyHex === key);
  return !!peer && isFriendVerified(peer) && !friends.isBlocked(peer.userId, peer.memberId) &&
    !friends.isSessionBlocked(peer.userId);
}

type Budget = { day: number; bytes: number };

async function readBudget(key: string, now: number): Promise<Budget> {
  const raw = await secureGetEncryptedItem(key);
  const day = Math.floor(now / DAY);
  if (!raw) return { day, bytes: 0 };
  const previous: Budget = JSON.parse(raw).budget;
  if (!previous || !Number.isSafeInteger(previous.day) || previous.day > day ||
      !Number.isSafeInteger(previous.bytes) || previous.bytes < 0 || previous.bytes > RELAY_DAILY_BYTES) {
    throw new Error('The relay budget could not be verified.');
  }
  return previous.day === day ? previous : { day, bytes: 0 };
}

export function activateRelayConsent(peer: string, partner: string): Promise<RelayGrant> {
  const operation = ++generation;
  update(null);
  return serial(async () => {
    if (!consentMeshRelayEnabled || peer === partner || !verifiedFriend(peer) || !verifiedFriend(partner)) {
      throw new Error('Choose two different verified friends.');
    }
    const { publicKeyHex: owner } = await profileIdentity.ensure();
    if (peer === owner || partner === owner) throw new Error('Choose two other verified accounts.');
    const now = Date.now();
    const unsigned = { owner, peer, partner, session: bytesToHex(Crypto.getRandomBytes(16)),
      issuedAt: now, expiresAt: now + RELAY_TTL_MS };
    const signature = profileIdentity.signDetached(grantPayload(unsigned));
    if (!signature) throw new Error('The account signing key is unavailable.');
    const grant: RelayGrant = Object.freeze({ ...unsigned, signature });
    const key = STORAGE_PREFIX + owner;
    const snapshot = JSON.stringify({ grant, budget: await readBudget(key, now) });
    await secureSetEncryptedItem(key, snapshot);
    if (await secureGetEncryptedItem(key) !== snapshot || operation !== generation || !verifiedFriend(peer) || !verifiedFriend(partner) ||
        profileIdentity.publicKeyHex() !== owner || Date.now() >= grant.expiresAt) {
      throw new Error('Consent is no longer current.');
    }
    update(grant);
    return grant;
  });
}

export function revokeRelayConsent(): Promise<void> {
  const owner = profileIdentity.publicKeyHex();
  ++generation;
  update(null);
  return serial(async () => {
    if (!owner) return;
    const key = STORAGE_PREFIX + owner;
    const now = Date.now();
    await secureSetEncryptedItem(key, JSON.stringify({ grant: null, revokedAt: now, budget: await readBudget(key, now) }));
  });
}

export function relayConsentCurrent(grant: RelayGrant, battery: number | null | undefined, now = Date.now()): boolean {
  return consentMeshRelayEnabled && active === grant && now >= grant.issuedAt && now < grant.expiresAt &&
    battery != null && battery >= RELAY_BATTERY_FLOOR && profileIdentity.publicKeyHex() === grant.owner &&
    verifiedFriend(grant.peer) && verifiedFriend(grant.partner);
}

export function relayOriginPayload(env: SignedMeshEnvelope): string {
  // The TTL may decrease en route. All immutable envelope fields remain covered.
  return 'smartpath-consentmesh-courier-origin-v3\n' + JSON.stringify([
    env.nonceHex, env.senderId, env.timestampMs, env.ciphertextBase64, env.signatureHex,
  ]);
}

export function relayDestinationKey(grant: RelayGrant, recipient: unknown): string | null {
  if (recipient === deriveUserIdFromPublicKeyHex(grant.peer)) return grant.peer;
  if (recipient === deriveUserIdFromPublicKeyHex(grant.partner)) return grant.partner;
  return null;
}

export function authorizeRelayOrigin(grant: RelayGrant, env: SignedMeshEnvelope, signature: string | undefined,
  body: { from?: unknown; to?: unknown }, battery: number | null | undefined): boolean {
  if (!relayConsentCurrent(grant, battery) || typeof signature !== 'string' || !HEX_SIGNATURE.test(signature)) return false;
  const first = deriveUserIdFromPublicKeyHex(grant.peer);
  const second = deriveUserIdFromPublicKeyHex(grant.partner);
  const signer = body.from === first && body.to === second ? grant.peer
    : body.from === second && body.to === first ? grant.partner : null;
  return !!signer && verifyConsentMeshSignature(relayOriginPayload(env), signature, signer);
}

export function spendRelayConsent(grant: RelayGrant, bytes: number, stillAllowed: () => boolean): Promise<boolean> {
  return serial(async () => {
    try {
      if (active !== grant || !stillAllowed() || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > RELAY_DAILY_BYTES ||
          !verifyConsentMeshSignature(grantPayload(grant), grant.signature, grant.owner)) return false;
      const key = STORAGE_PREFIX + grant.owner;
      const budget = await readBudget(key, Date.now());
      if (budget.bytes + bytes > RELAY_DAILY_BYTES || active !== grant || !stillAllowed()) return false;
      // Charge before handoff. A rejected native send never creates extra allowance.
      const snapshot = JSON.stringify({ grant, budget: { day: budget.day, bytes: budget.bytes + bytes } });
      await secureSetEncryptedItem(key, snapshot);
      return active === grant && stillAllowed() && await secureGetEncryptedItem(key) === snapshot &&
        active === grant && stillAllowed();
    } catch {
      return false;
    }
  });
}
