import * as Crypto from 'expo-crypto';
import { bytesToHex, deriveUserIdFromPublicKeyHex, migrateRole, profileIdentity } from '@/engines/ProfileIdentity';
import { directKeys } from '@/engines/DirectKeys';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore, type FriendContact } from '@/store/useFriendsStore';
import { secureGetEncryptedItem } from '@/store/secureKv';
import { consentMeshEnabled } from './flags';
import {
  invitationDigest, INVITE_TTL_MS, matchesOffer, signedInvitation, verifyInvitation,
  type InvitationRecord, type InviteClaims,
} from './invitationWire';

const MAX_OUTSTANDING = 8;
const MAX_ROWS = 128;

let pending = false;

type Identity = Pick<InviteClaims, 'key' | 'exchangeKey' | 'memberId'>;
const sign = (message: string) => profileIdentity.signDetached(message);
const recordKey = (offer: InviteClaims) => offer.key + ':' + offer.nonce;

async function currentIdentity(): Promise<Identity> {
  if (!consentMeshEnabled) throw new Error('Signed invitations are disabled.');
  if (!useFriendsStore.persist.hasHydrated() || !useAppStore.persist.hasHydrated()) {
    throw new Error('Wait for local account storage to finish opening.');
  }
  await secureGetEncryptedItem(useFriendsStore.persist.getOptions().name!);
  const { publicKeyHex } = await profileIdentity.ensure();
  await directKeys.ensure();
  const memberId = useAppStore.getState().profile.memberId;
  const exchangeKey = directKeys.publicKey();
  if (!exchangeKey || !directKeys.hasDurableIdentity() || !Number.isInteger(memberId) || memberId < 1 || memberId > 65535) {
    throw new Error('Durable encrypted account keys are unavailable.');
  }
  return { key: publicKeyHex, exchangeKey, memberId };
}

function stillCurrent(owner: Identity): boolean {
  return profileIdentity.publicKeyHex() === owner.key && directKeys.publicKey() === owner.exchangeKey &&
    useAppStore.getState().profile.memberId === owner.memberId;
}

function contact(claims: InviteClaims, now: number): FriendContact {
  return {
    userId: deriveUserIdFromPublicKeyHex(claims.key),
    memberId: claims.memberId,
    displayName: 'Contact ' + claims.key.slice(-8).toUpperCase(),
    role: migrateRole(undefined),
    ed25519PublicKeyHex: claims.key,
    x25519PublicKey: claims.exchangeKey,
    addedAtMs: now,
  };
}

function checkContact(friend: FriendContact): void {
  const store = useFriendsStore.getState();
  if (store.isBlocked(friend.userId, friend.memberId) || store.isSessionBlocked(friend.userId) ||
      !store.canUseIdentity({ userId: friend.userId, ed25519Pk: friend.ed25519PublicKeyHex })) {
    throw new Error('This identity is blocked or conflicts with a saved contact.');
  }
  const existing = store.friends.find(row => row.userId === friend.userId);
  if (existing && (existing.ed25519PublicKeyHex !== friend.ed25519PublicKeyHex ||
      existing.x25519PublicKey !== friend.x25519PublicKey || existing.memberId !== friend.memberId)) {
    throw new Error('Use the existing contact identity update to reconcile these keys.');
  }
}

async function exclusive<T>(run: () => Promise<T>): Promise<T> {
  if (pending) throw new Error('Another invitation action is still saving.');
  pending = true;
  try { return await run(); } finally { pending = false; }
}

async function commit(id: string, row: InvitationRecord, owner: Identity, friend?: FriendContact): Promise<void> {
  const now = Date.now();
  if (!stillCurrent(owner) || now >= row.expiresAt) throw new Error('The account changed or the code expired.');
  if (friend) checkContact(friend);
  const store = useFriendsStore.getState();
  const live = Object.fromEntries(Object.entries(store.consentMeshInvitations).filter(([, value]) => value.expiresAt > now));
  if (!live[id] && Object.keys(live).length >= MAX_ROWS) throw new Error('Invitation limit reached. Try after an invitation expires.');
  const previous = store.consentMeshInvitations[id];
  const priorFriend = friend && store.friends.find(item => item.userId === friend.userId);
  if (friend && !priorFriend && store.friends.length >= 250) throw new Error('Your friends list is full.');
  const key = useFriendsStore.persist.getOptions().name!;
  useFriendsStore.setState({
    consentMeshInvitations: { ...live, [id]: row },
    ...(friend && !priorFriend ? {
      friends: [friend, ...store.friends],
      accountKeys: { ...store.accountKeys, [friend.userId]: friend.ed25519PublicKeyHex },
    } : {}),
  });
  let durable = false;
  try {
    const raw = await secureGetEncryptedItem(key);
    const stored = raw && JSON.parse(raw).state;
    durable = JSON.stringify(stored?.consentMeshInvitations?.[id]) === JSON.stringify(row) &&
      (!friend || stored?.friends?.some((item: FriendContact) =>
        item.userId === friend.userId && item.ed25519PublicKeyHex === friend.ed25519PublicKeyHex));
  } catch {
    // A missing read-back is not evidence that the encrypted transaction committed.
  }
  if (!durable) {
    useFriendsStore.setState(state => {
      if (state.consentMeshInvitations[id] !== row) return state;
      const rows = { ...state.consentMeshInvitations };
      if (previous) rows[id] = previous;
      else delete rows[id];
      // Restore only changes owned by this transaction. Concurrent block/removal wins.
      const accountKeys = { ...state.accountKeys };
      const newFriend = !!friend && !priorFriend && state.friends.includes(friend);
      if (friend && newFriend && accountKeys[friend.userId] === friend.ed25519PublicKeyHex) {
        const old = store.accountKeys[friend.userId];
        if (old) accountKeys[friend.userId] = old;
        else delete accountKeys[friend.userId];
      }
      return { consentMeshInvitations: rows, accountKeys, friends: newFriend ? state.friends.filter(item => item !== friend) : state.friends };
    });
    throw new Error('The encrypted change could not be confirmed. No code was shared.');
  }
  if (!stillCurrent(owner) || Date.now() >= row.expiresAt) throw new Error('The account changed or the code expired.');
  if (friend) {
    checkContact(friend);
    if (!useFriendsStore.getState().friends.some(item => item.userId === friend.userId && item.ed25519PublicKeyHex === friend.ed25519PublicKeyHex)) {
      throw new Error('The contact was removed before completion.');
    }
  }
}

export function createInvitation(target: string | null = null): Promise<string> {
  return exclusive(async () => {
    const owner = await currentIdentity();
    const now = Date.now();
    const live = Object.values(useFriendsStore.getState().consentMeshInvitations);
    if (live.filter(row => row.owner === owner.key && !row.response && row.expiresAt > now).length >= MAX_OUTSTANDING) {
      throw new Error('Too many invitations are waiting. Try again after one expires.');
    }
    const claims: InviteClaims = { ...owner, kind: 'offer', nonce: bytesToHex(Crypto.getRandomBytes(16)),
      issuedAt: now, expiresAt: now + INVITE_TTL_MS, target, parent: null };
    const offered = signedInvitation(claims, sign);
    if (!verifyInvitation(offered, now)) throw new Error('The invitation could not be verified.');
    await commit(recordKey(claims), { owner: owner.key, offered, expiresAt: claims.expiresAt }, owner);
    return offered;
  });
}

async function examine(token: string, owner: Identity, now: number): Promise<InviteClaims> {
  const claims = verifyInvitation(token, now);
  if (!claims || claims.key === owner.key ||
      deriveUserIdFromPublicKeyHex(claims.key) === deriveUserIdFromPublicKeyHex(owner.key) ||
      (claims.target && claims.target !== owner.key)) {
    throw new Error('This code is invalid, expired, or belongs to another account.');
  }
  checkContact(contact(claims, now));
  if (claims.kind === 'accept') {
    const original = useFriendsStore.getState().consentMeshInvitations[owner.key + ':' + claims.nonce];
    const opened = original && verifyInvitation(original.offered, now);
    if (!original || original.owner !== owner.key || !opened || opened.exchangeKey !== owner.exchangeKey ||
        opened.memberId !== owner.memberId || !matchesOffer(opened, original.offered, claims) ||
        (original.response && original.response !== token)) {
      throw new Error('This acceptance does not match an open invitation on this account.');
    }
  }
  return claims;
}

export async function previewInvitation(token: string): Promise<InviteClaims> {
  return examine(token, await currentIdentity(), Date.now());
}

export function declineInvitation(token: string, block: boolean): Promise<void> {
  return exclusive(async () => {
    const owner = await currentIdentity();
    const now = Date.now();
    const claims = await examine(token, owner, now);
    const id = claims.kind === 'offer' ? recordKey(claims) : owner.key + ':' + claims.nonce;
    const saved = useFriendsStore.getState().consentMeshInvitations[id];
    if (!saved?.response) {
      await commit(id, { owner: owner.key, offered: saved?.offered ?? token, response: 'declined', expiresAt: claims.expiresAt }, owner);
    }
    if (block) {
      const friend = contact(claims, now);
      // A numeric member ID can rotate or belong to an unrelated account.
      useFriendsStore.getState().blockUser({ userId: friend.userId, displayName: friend.displayName });
      const raw = await secureGetEncryptedItem(useFriendsStore.persist.getOptions().name!);
      if (!raw || !JSON.parse(raw).state?.blocked?.some((item: { userId: string }) => item.userId === friend.userId)) {
        throw new Error('The persistent block could not be confirmed.');
      }
    }
  });
}

export function confirmInvitation(token: string, comparedKey: string): Promise<string | null> {
  return exclusive(async () => {
    const owner = await currentIdentity();
    const now = Date.now();
    const claims = await examine(token, owner, now);
    if (claims.key !== comparedKey) throw new Error('The inspected identity changed.');
    const friend = contact(claims, now);
    const id = claims.kind === 'offer' ? recordKey(claims) : owner.key + ':' + claims.nonce;
    const saved = useFriendsStore.getState().consentMeshInvitations[id];
    if (saved?.response) {
      const exact = saved.owner === owner.key && (claims.kind === 'offer'
        ? saved.offered === token && /^CM3\./.test(saved.response) : saved.response === token);
      if (!exact || !useFriendsStore.getState().friends.some(row =>
        row.userId === friend.userId && row.ed25519PublicKeyHex === friend.ed25519PublicKeyHex)) {
        throw new Error('This invitation has already been used or declined.');
      }
      await commit(id, saved, owner, friend);
      return claims.kind === 'offer' ? saved.response : null;
    }
    if (claims.kind === 'accept') {
      if (!saved || saved.owner !== owner.key) throw new Error('The invitation is no longer open.');
      await commit(id, { ...saved, response: token }, owner, friend);
      return null;
    }
    const response = signedInvitation({ ...owner, kind: 'accept', nonce: claims.nonce, issuedAt: now,
      expiresAt: claims.expiresAt, target: claims.key, parent: invitationDigest(token) }, sign);
    if (!verifyInvitation(response, now)) throw new Error('The acceptance could not be verified.');
    await commit(id, { owner: owner.key, offered: token, response, expiresAt: claims.expiresAt }, owner, friend);
    return response;
  });
}
