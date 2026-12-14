import { IN_RANGE_MS } from '@/mesh/MeshProtocol';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import {
  deriveUserIdFromPublicKeyHex,
  profileIdentity,
  verifyProfileQr,
  type ProfileQrClaims,
} from '@/engines/ProfileIdentity';
import { directKeys } from '@/engines/DirectKeys';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';

/**
 * Signed JS system-message prefix carried over existing `p2pMeshController` text transport
 * without modifying native radio modules.
 */
export const FRIEND_PACKET_PREFIX = 'HUR_FR1:';

export type FriendWireKind = 'friend_req' | 'friend_ack';

export interface FriendWireEnvelope {
  kind: FriendWireKind;
  toUserId: string;
  fromQr: string;
  ts: number;
  sig: string;
}

export function buildSignedFriendWirePacket(
  kind: FriendWireKind,
  toUserId: string,
  fromQr: string,
  nowMs = Date.now()
): string | null {
  const canonical = `${kind}|${toUserId}|${fromQr}|${nowMs}`;
  const sig = profileIdentity.signDetached(canonical);
  if (!sig) return null;
  const envelope: FriendWireEnvelope = {
    kind,
    toUserId,
    fromQr,
    ts: nowMs,
    sig,
  };
  return `${FRIEND_PACKET_PREFIX}${JSON.stringify(envelope)}`;
}

export function parseAndVerifyFriendWirePacket(rawText: string): {
  valid: boolean;
  kind?: FriendWireKind;
  toUserId?: string;
  senderClaims?: ProfileQrClaims;
  timestamp?: number;
} {
  if (!rawText.startsWith(FRIEND_PACKET_PREFIX)) {
    return { valid: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText.slice(FRIEND_PACKET_PREFIX.length));
  } catch {
    return { valid: false };
  }
  if (!parsed || typeof parsed !== 'object') return { valid: false };
  const env = parsed as Record<string, unknown>;
  if (env.kind !== 'friend_req' && env.kind !== 'friend_ack') return { valid: false };
  if (typeof env.toUserId !== 'string' || typeof env.fromQr !== 'string') return { valid: false };
  if (typeof env.ts !== 'number' || typeof env.sig !== 'string') return { valid: false };

  const qrCheck = verifyProfileQr(env.fromQr);
  if (!qrCheck.valid || !qrCheck.claims) return { valid: false };

  const canonical = `${env.kind}|${env.toUserId}|${env.fromQr}|${env.ts}`;
  const sigOk = profileIdentity.verifyDetached(canonical, env.sig, qrCheck.claims.ed25519Pk);
  if (!sigOk) return { valid: false };

  const derivedId = deriveUserIdFromPublicKeyHex(qrCheck.claims.ed25519Pk);
  if (derivedId !== qrCheck.claims.userId) return { valid: false };

  return {
    valid: true,
    kind: env.kind,
    toUserId: env.toUserId,
    senderClaims: qrCheck.claims,
    timestamp: env.ts,
  };
}

/**
 * Best-effort delivery of a signed friend packet over the existing mesh controller.
 * Returns true if the target peer is currently reachable in the mesh link table and dispatch succeeded.
 */
export async function dispatchFriendPacketOverMesh(
  kind: FriendWireKind,
  targetClaims: ProfileQrClaims
): Promise<boolean> {
  try {
    await profileIdentity.ensure();
    await directKeys.ensure();
    const profile = useAppStore.getState().profile;
    const myQr = profileIdentity.buildMyProfileQr(profile, directKeys.publicKey());
    if (!myQr) return false;

    const wireText = buildSignedFriendWirePacket(kind, targetClaims.userId, myQr);
    if (!wireText) return false;

    const members = useMeshLinkStore.getState().members;
    const targetMember = members[targetClaims.memberId];
    if (!targetMember || Date.now() - targetMember.lastHeardMs >= IN_RANGE_MS) {
      return false;
    }

    // 1.4.0 / 11.9.0: a private 1:1 text to that member only. Before, the member id was passed where the options object
    // belongs, so the signed packet went to the WHOLE group as a visible chat line and never reached the target's handler.
    const sent = await p2pMeshController.sendTextMessage(wireText, { to: targetClaims.memberId });
    return sent !== null;
  } catch {
    return false;
  }
}

/**
 * Handles an incoming mesh text if it carries a `HUR_FR1:` friend control frame.
 * Returns true if consumed so chat UI does not display raw protocol JSON.
 */
export function handleIncomingFriendMeshText(rawText: string): boolean {
  if (!rawText.startsWith(FRIEND_PACKET_PREFIX)) return false;
  const parsed = parseAndVerifyFriendWirePacket(rawText);
  if (!parsed.valid || !parsed.senderClaims || !parsed.toUserId) {
    return true; // Drop invalid friend control frame silently
  }

  const mine = [profileIdentity.userId(), useAppStore.getState().profile.userId].filter(Boolean);
  if (!mine.includes(parsed.toUserId)) {
    return true;
  }

  const friendsStore = useFriendsStore.getState();
  if (!friendsStore.canUseIdentity(parsed.senderClaims)) return true;
  if (friendsStore.isBlocked(parsed.senderClaims.userId, parsed.senderClaims.memberId)) {
    return true;
  }

  if (parsed.kind === 'friend_req') {
    friendsStore.receiveIncomingRequest(parsed.senderClaims);
  } else if (parsed.kind === 'friend_ack') {
    friendsStore.receiveIncomingRequest(parsed.senderClaims);
    friendsStore.acceptRequest(parsed.senderClaims.userId);
  }
  return true;
}
