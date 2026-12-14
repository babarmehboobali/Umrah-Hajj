import { friendCallChannel } from '@/features/call/friendCallChannel';
import type { FriendCallWire } from '@/features/call/friendCallCrypto';
import { bluetoothPeerCount } from '@/mesh/radioPeerCount';
import { durableGuardianThread, GuardianRuntime } from '@/features/guardian/GuardianRuntime';
import { guardianEpoch, type GuardianKind } from '@/features/guardian/GuardianProtocol';
import { GUARDIAN_MANUAL_EMERGENCY_ENABLED, GUARDIAN_STATUS_V1_ENABLED } from '@/mesh/featureFlags';
import { consentMeshRelayEnabled } from '@/features/consentMesh/flags';
import { authorizeRelayOrigin, currentRelayConsent, relayConsentCurrent, relayDestinationKey, relayOriginPayload, spendRelayConsent,
  type RelayGrant } from '@/features/consentMesh/relayConsent';
import { attachmentOfferQaSubmit, communicationQa, communicationQaEnabled, friendWireQa, p05WireQa, startP05ReceiveTrace, type P05ReceiveTrace } from '@/features/nearby/communicationQa';
import { friendContinuationTag, type FriendContinuationClaim } from '@/features/nearby/friendContinuations';
import { addressedOutboxRecipient, audiencePlaintext, canReuseGroupContent, canSendGroupAudience, GROUP_AUDIENCE, isGroupAudienceEnvelope, openAudiencePlaintext, verifiedAudienceKey, type AudienceKind } from '@/mesh/GroupAudience';
import { useFriendsStore } from '@/store/useFriendsStore';
import { FriendControlIngress, FRIEND_CONTROL_LIMIT, provisionalControl, type ControlReservation } from '@/features/nearby/friendControlIngress';
import { PublicLinkWake } from '../mesh/PublicLinkWake';
import { recheckDenials } from '@/mesh/radioPermissions';
import { FRIEND_CARRY_LABEL, FRIEND_CARRY_TTL, FRIEND_CARRY_MAX_CIPHERTEXT, isFriendCarryBody, isFriendCarryFresh } from '@/mesh/FriendCarry';
import { UMESH_ENABLED } from '@/umesh/flags';
import { umeshRuntime } from '@/umesh/runtime';
import { onlineFlagFor } from '@/features/privacy/visibility';
import { friendTagFor } from '@/mesh/FriendBridge';
import { routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
import { useLivePresenceStore } from '@/features/nearby/useLivePresenceStore';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { Platform, PermissionsAndroid, type Permission } from 'react-native';
import { ensureAttestSession } from '@/mesh/BridgeAttest';
import { PEER_NAME_CHECK_MS, nextPeerNameRotateMs, peerNameRotationDecision } from '@/mesh/peerNameRotation';
import { expiredPeerIds } from '@/mesh/radarPresence';
import * as Haptics from '@/utils/haptics';
import { Accelerometer, Barometer } from 'expo-sensors';
import * as Battery from 'expo-battery';
import * as Network from 'expo-network';
import * as Location from 'expo-location';
import { UmrahP2PBridge, type DutyCycleMode, type NativePayloadEvent, type TransportKind } from '@modules/umrah-p2p-bridge';
import type { CrowdDensityProfile, MeshGroup, MeshMessage, PinnedAnchor, PilgrimProfile, RadarPeer } from '@/types';
import { base64ToBytes, bytesToBase64, decodeBeaconFrame, encodeBeaconFrame } from './BeaconProtocol';
import { smazCompress, smazDecompress } from './SmazCodec';
import { zeroTrustSecurity, type SignedMeshEnvelope } from './ZeroTrustSecurity';
import { ekfRadarEngine } from './kalmanRadar';
import { audioVoiceEngine } from './AudioVoiceEngine';
import { findNearestGate } from './HaramGeoEngine';
import {
  ACKED_CHANNELS,
  AckLimiter,
  SeenCache,
  ForeignSeenCache,
  checkWireBinding,
  envelopeFingerprint,
  frameMatchesEnvelope,
  wireBindingFor,
  WIRE_BINDING_KEY,
  dueItems,
  forceHeldUntil,
  encodeFrame,
  hopsTravelled,
  isAckBody,
  isSosPayload,
  sosUpdatedAt,
  makeAckBody,
  makeFrame,
  makeOutboxItem,
  protectedOutboxKind,
  type OutboxItem,
  membersInRange,
  parseRadioFrame,
  pendingRecipients,
  presenceTransport,
  type MeshChannel,
  type SosPayload,
  type WireFrame,
} from '@/mesh/MeshProtocol';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { GatewayElection } from '@/mesh/GatewayElection';
import { WIFI_DIRECT_TRANSPORT_ENABLED } from '@/mesh/featureFlags';
import { createDtnPersistence } from '@/mesh/dtnStorage';
import {
  CrowdPeerTracker,
  ForeignRelayBudget,
  PeerScoreTable,
  adaptRelayPlan,
  admitPendingRelay,
  RelayBudget,
  acceptRelayedBeacon,
  computeCrowdRelayPlan,
  estimateWireFrameBytes,
  isBeaconRelayBody,
  isValidForeignEnvelopeShape,
  resolveDutyCycleMode,
  shouldRelayBeacon,
  shouldRelayChannel,
  shouldRelayForeignChannel,
  lowBatteryResumeAfterReading,
} from '@/mesh/RelayPolicy';
import { nearbyChannelKeyBase64, PUBLIC_NEARBY_TTL } from '@/mesh/reservedGroupKey';
import { opaqueGroupPeerName, relayOnlyPeerName } from '@/mesh/peerNames';
import * as Crypto from 'expo-crypto';
import { DirectMediaIngressGuard, FriendLaneGuard, InFlightFrameInspection, NEARBY_SENDER_ROTATE_MS, PUBLIC_INGRESS_LIMIT, PublicIngressGuard, isFriendTrafficTo, nearbySenderId } from '@/features/nearby/nearbyPolicy';
import { profileIdentity } from './ProfileIdentity';
import { usePeopleNearbyStore } from '@/features/nearby/usePeopleNearbyStore';
import {
  AvatarAssembler,
  GROUP_THREAD,
  groupDmThreadId,
  groupThreadId,
  chunkAvatar,
  isAvatarChunk,
  isReadBody,
  parseTo,
  previewText,
  recipientsFor,
  shouldAckMessage,
  shouldSendAvatar,
  threadFor,
  isVisibleTo,
} from '@/mesh/ChatModel';
import { isDmSealed, isPublicKey } from '@/mesh/DirectCrypto';
import { parseJoinMethod, shouldAnnounceJoin, type JoinMethod } from '@/mesh/MeshProtocol';
import { helloPhoneField, parseHelloPhone } from './PhoneCall';
import { helloMedicalField, parseHelloMedical, sosNoteFor } from '@/features/profile/memberProfile';
import { stationActive } from '@/features/hypermesh/continuity';
import { livePttEngine, useLivePttStore } from './LivePttEngine';
import { callEngine } from './CallEngine';
import { groupLiveVoiceEnabled } from '@/config/liveVoice';
import type { CallAudioBody, CallSignalBody } from '@/mesh/CallProtocol';
import { elderlyAnnouncer } from './ElderlyAnnouncer';
import { richChatEngine, type RichCtrlOutcome } from './RichChatEngine';
import type { LiveSegmentBody } from '@/mesh/LivePtt';
import { directKeys } from './DirectKeys';
import { RelayUplinkDedupe } from '@/mesh/relayUplinkDedupe';
import { AckUplinkLimiter } from '@/mesh/ackUplink';
import { mediaStore } from './MediaStore';
import { notificationEngine } from './NotificationEngine';
import { useChatStore } from '@/store/useChatStore';
import { hasDurableMeshMessage, hasAppliedMeshDelete, hasDurableMeshDelete, rosterAllowsGroupDelete, useMeshStore, type DeleteResult } from '@/store/useMeshStore';
import { isPersistedValueCurrent } from '@/store/persistStorage';
import { useRitualStore } from '@/store/useRitualStore';
import { useStatusStore } from '@/store/useStatusStore';
import { deleteModeFor, isBlockedAdminKeyChange, isVerifiedIncomingAdminDelete, signAdminDelete } from '@/mesh/AdminDelete';
import {
  chunkHdMedia,
  hasFastMediaLink,
  HdMediaAssembler,
  isHdChunk,
  type HdAssembled,
  type HdSendPlan,
} from '@/mesh/hdMedia';
import { useAvatarStore } from '@/store/useAvatarStore';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { BridgeReachability, probeBridgeHealth } from '@/mesh/bridgeReachability';
import { InternetBridge, signBridgeRequest, type BridgeNetworkType, type WebSocketCtorLike } from '@/mesh/InternetBridge';
import { getMeshInternetBridgeConfig, meshInternetBridgePermitted } from '@/config/bridge';
import { noteSystemBattery, subscribeSystemBattery } from '@/features/connectivity/systemBattery';
import { MeteredNetworkTracker } from '@/features/connectivity/meteredNetwork';
import { RADIO_HEARD_WINDOW_MS } from '@/features/connectivity/radioCapability';
import { ForeignSosLimiter } from '@/mesh/foreignSosLimiter';
import { allowVolunteerData, setVolunteerEnvironment, volunteerConsentActive, volunteerConsentValid, volunteerRadioAllowed } from '@/mesh/relayAccounting/volunteerLedger';
import { ackCoversOnlySos, carryAllowed, carryKept, downlinkRebroadcastAllowed, emergencyGateChannel, isSosChannel, relayBridgeGate, relayControlAllowed, relayControlConsented, relayControlKept } from '@/mesh/relayControls';
import { loadBridgeDeviceSigner } from '@/mesh/bridgeDeviceAuth/deviceKey';
import type { BridgeDeviceSigner } from '@/mesh/bridgeDeviceAuth/signer';
import {
  MAX_EDIT_TEXT_LEN,
  MAX_FILE_DATA_B64_LEN,
  MAX_MENTIONS,
  MAX_REACTION_LEN,
  canApplyEdit,
  parseChatCtrlBody,
  parseChatMeta,
} from '@/mesh/ChatControl';
import { DtnRelayCache } from '@/mesh/DtnRelayCache';
import { createLiveRouter, type LiveRouter } from '@/mesh/liveRoutes';
import {
  HISTORY_MAX_REPLY_BYTES,
  GroupHistoryCache,
  HistoryReplyBudget,
  canSendOffer,
  findMissingIds,
  parseHistSyncBody,
} from '@/mesh/historyCatchup';
import type { RosterEvent } from './RosterLog';
import { isRosterEventArray, rosterSyncBridge } from './RosterSyncBridge';
import { SMARTPATH_ENGINE_ENABLED } from '@/config/featureFlags';
// rm-ie-v1 group text sidecar, stage H1 (receive-only): type-only imports, so a flag-off bundle never loads the engine
// kit or runtime. Hajj has no send path: nothing here ever attaches `_ie` to an outgoing body.
import type { EngineFrameCaps } from '@/mesh/EngineFramePolicy';
import type { GroupIeRuntime, InboundIe } from '@/features/smartpath/ieGroupRuntime';
import {
  ensureRosterIdentity,
  getCachedRosterSigner,
  hydrateRosterLog,
  isRosterPublicKeyHex,
  persistRosterLog,
} from './RosterIdentity';
import {
  authorizationVerdict,
  loadAuthorizationGeneration,
  makeAuthorizationTag,
  type AuthorizationSignerKind,
} from './AuthorizationTag';
import { identityAuthorityFence } from './IdentityRestoreJournal';
import { isRestoredGroupPending, restoredGroupEvidence } from './RestoredGroupVerification';

/**
 * v11.4.2 (t296u/t297u): relay-only radio. With no group joined the phone still runs the radio on a throwaway key so it
 * carries other phones' sealed frames (community relay) and extends everyone's Bluetooth range. Nothing of ours is
 * sent in this mode (no hello, avatar or messages), and the native peer name is opaque (no display name).
 */
export const RELAY_ONLY_GROUP_PREFIX = 'relay_';

export function isRelayOnlyGroupId(groupId: string | null | undefined): boolean {
  return Boolean(groupId && groupId.startsWith(RELAY_ONLY_GROUP_PREFIX));
}

export { opaqueGroupPeerName, relayOnlyPeerName } from '@/mesh/peerNames';

interface MeshCallbacks {
  onPeerUpdated: (peer: RadarPeer) => void;
  onMessageReceived: (msg: MeshMessage) => void;
  onAnchorReceived: (anchor: PinnedAnchor) => void;
  /** Stage 1: `noticeId` (from the sender and message id) makes a resend after a restart idempotent. */
  onHajjStageReceived?: (day: number, senderName: string, noticeId?: string) => void;
  onDutyCycleChanged?: (mode: DutyCycleMode) => void;
  onLocalTelemetry: (telemetry: { pressureHpa: number; batteryPct: number }) => void;
  onMemberNamed?: (memberId: number, name: string) => void;
  isQuietMode?: () => boolean;
  isAutoPlayWalkieTalkie?: () => boolean;
}

/**
 * B3.3 item 12: frames on the 'interop' channel carry strangers' public BitChat packets tunnelled by a member's
 * gateway. Re-broadcasting or carrying them on is third-party carriage: allowed only through the volunteer ledger's
 * radio gate (consent, Stop All, battery minimum also while charging). Every other channel is unaffected here.
 */
export function thirdPartyRadioCarriageAllowed(ch: MeshChannel): boolean {
  // B3.4: BitChat relaying is under the Internet gateway control (its own linked-network consent applies too).
  return ch !== 'interop' || (volunteerRadioAllowed() && relayControlAllowed('internetGateway'));
}

/** B3.4: how a frame reached this phone, for the relay control it needs (see relayControls.controlsFor). */
interface RelayOpts {
  scopedCourier?: ScopedCourier;
  admitted?: boolean;
  ingress?: string;
  sosPriority?: boolean;
  /** An own-group frame downloaded from the internet (re-broadcast: Internet gateway and Offline group relay). */
  fromInternet?: boolean;
  /**
   * B3.4 review: a beacon_relay frame of one of the user's groups whose wrapped beacon is an SOS or stillness alert
   * (a member's emergency location). It is carried under Emergency relay, like an SOS, on every hop.
   * B3.4 task D: also an ack of the open group whose every id is a member's SOS (relayControls.emergencyGateChannel).
   */
  emergency?: boolean;
}


function mapNetworkState(state: Network.NetworkState): { online: boolean; type: BridgeNetworkType } {
  const connected = Boolean(state.isConnected) && state.isInternetReachable !== false;
  if (!connected) return { online: false, type: 'none' };
  switch (state.type) {
    case Network.NetworkStateType.WIFI:
    case Network.NetworkStateType.ETHERNET:
      return { online: true, type: 'wifi' };
    case Network.NetworkStateType.CELLULAR:
      return { online: true, type: 'cellular' };
    case Network.NetworkStateType.NONE:
    case Network.NetworkStateType.UNKNOWN:
      return { online: false, type: 'none' };
    default:
      return { online: true, type: 'other' };
  }
}

export type MeshPermissionResult = {
  ok: boolean;
  /** Permissions the user refused (Android names without the prefix). */
  denied: string[];
};

/**
 * v10.1: the full Android 8–17 permission set the mesh needs. Bluetooth (12+), Nearby Wi-Fi (13+),
 * notifications (13+) and FINE location (needed for BLE/Nearby discovery up to Android 11, and by
 * Nearby Connections on many builds after). The mesh starts with whatever is granted; the
 * Connection Status screen shows what is missing.
 */
/** Review C05: true while the engine is started headless by the foreground service (no Activity → no prompts). */
let meshHeadless = false;
export function setMeshHeadless(v: boolean): void {
  meshHeadless = v;
}
export function isMeshHeadless(): boolean {
  return meshHeadless;
}

export async function requestAndroidMeshPermissions(): Promise<MeshPermissionResult> {
  if (Platform.OS !== 'android') return { ok: true, denied: [] };
  try {
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
    const P = PermissionsAndroid.PERMISSIONS;
    const perms: Permission[] = [P.ACCESS_FINE_LOCATION, P.ACCESS_COARSE_LOCATION, P.RECORD_AUDIO];
    if (apiLevel >= 31) perms.push(P.BLUETOOTH_SCAN, P.BLUETOOTH_ADVERTISE, P.BLUETOOTH_CONNECT);
    if (apiLevel >= 33) perms.push(P.NEARBY_WIFI_DEVICES, P.POST_NOTIFICATIONS);
    // Headless (service restart after a process kill): only CHECK what is already granted, never prompt.
    const results: Record<string, string> = meshHeadless
      ? Object.fromEntries(await Promise.all(perms.map(async (p) => [p, (await PermissionsAndroid.check(p)) ? PermissionsAndroid.RESULTS.GRANTED : 'denied'] as const)))
      : await PermissionsAndroid.requestMultiple(perms);
    const denied = perms.filter((p) => results[p] !== PermissionsAndroid.RESULTS.GRANTED).map((p) => p.replace('android.permission.', ''));
    const critical: Permission[] = apiLevel >= 31
      ? [P.BLUETOOTH_SCAN, P.BLUETOOTH_ADVERTISE, P.BLUETOOTH_CONNECT]
      : [P.ACCESS_FINE_LOCATION];
    if (apiLevel >= 33) critical.push(P.NEARBY_WIFI_DEVICES);
    return { ok: critical.every((p) => results[p] === PermissionsAndroid.RESULTS.GRANTED), denied };
  } catch {
    return { ok: false, denied: ['unknown'] };
  }
}

type Body = Record<string, unknown> & { id?: string };

/**
 * Stage 1 (group confirmation, 2026-12-07): a durable group operation applied on this phone. `check` reads its effect
 * back from the encrypted snapshot; `rewrite` writes the in-memory snapshot again after a failed write.
 */
interface DurableOp {
  check(): Promise<boolean>;
  rewrite(): void;
}
/** Already confirmed (or nothing to keep): the ACK needs no read-back. */
const CONFIRMED_OP: DurableOp = { check: async () => true, rewrite: () => {} };
const rewriteMeshSnapshot = () => useMeshStore.setState((state) => state);
const MAX_PENDING_DURABLE = 500;

/** Stage 1: a received location anchor must name itself and a real position; anything else is not stored or ACKed. */
function parseIncomingAnchor(raw: unknown): PinnedAnchor | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Partial<PinnedAnchor>;
  if (typeof a.id !== 'string' || a.id.length === 0 || a.id.length > 128) return null;
  if (typeof a.label !== 'string') return null;
  const c = a.coord as { lat?: unknown; lng?: unknown } | undefined;
  if (!c || typeof c.lat !== 'number' || typeof c.lng !== 'number' || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return null;
  return raw as PinnedAnchor;
}

/** v10.2 options for chat sends. `to` = private (1:1) recipient; undefined = whole group. */
export interface SendOpts {
  to?: number;
  replyTo?: { id: string; senderName: string; preview: string };
  forwarded?: boolean;
  mentions?: number[];
  /** v11.2.0 live walkie talk-spurt id (voice notes only). */
  liveSid?: string;
  /** Disappearing-message timer in seconds (0 | 86400 | 604800). */
  expSec?: 0 | 86400 | 604800;
}

/** Largest inline file share over the mesh (base64 chars, matches ChatControl). */
export const MAX_FILE_SHARE_BYTES = 48 * 1024;

/** Largest photo we send over the offline mesh (base64 chars, ≈ 75 KB JPEG). */
export const MAX_PHOTO_B64 = 100_000;

const PUBLIC_NEARBY_KEY = nearbyChannelKeyBase64();
/** rm-ie-v1: what one runtime serves (its root key and receiver id). */
interface IeScope {
  readonly groupId: string;
  readonly groupKeyBase64: string;
  readonly memberId: number;
}
const sameIeScope = (a: IeScope | null, b: IeScope): boolean =>
  !!a && a.groupId === b.groupId && a.groupKeyBase64 === b.groupKeyBase64 && a.memberId === b.memberId;
/** rm-ie-v1: the sealed body key, as a literal (a test checks it against the kit's IE_BODY_KEY). */
export const IE_BODY_KEY_LITERAL = '_ie';
const FRIEND_CARRY_KEY = nearbyChannelKeyBase64(FRIEND_CARRY_LABEL);

/** 11.6.0 (t470u): shared SmartPath public channel hooks (presence, friend requests, friend DMs). */
type RelayEgress = Readonly<{ token: string; binding: string }>;
type ScopedCourier = Readonly<{
  grant: RelayGrant;
  ingressToken: string;
  destinationKey: string;
  egress: RelayEgress;
}>;

export interface PublicChannelHooks {
  verifiedRelayEgress?: (destinationKey: string) => RelayEgress | null;
  seekRelayEgress?: (destinationKey: string, stillAllowed: () => boolean) => Promise<boolean>;
  friendContinuationAdmission?: (token: string | undefined, now: number, claim?: FriendContinuationClaim) => {
    reserved: number; permit?: { requestId: string; endpointKey: string };
  };
  onPrivateFriendBox?: (raw: unknown, sender: number, now: number, transport: string | undefined, token: string | undefined, reservation: ControlReservation) => boolean;
  keyBase64: string;
  onBody: (body: unknown, senderId: number, hops: number, frameId: string, transport?: string, ingressToken?: string) => void;
  onLinkUp?: () => void;
  onNearbyAttachmentLink?: (token: string, connected: boolean) => void;
  onPrivateRange?: (payload:string,via:string,address:string)=>void;
  onDirectMedia?: (body: unknown, token: string, qaFrame?: string) => void;
}
/**
 * B3.4 D16 review: an envelope whose every verified field has its real type, with hex signature and nonce, so its
 * fingerprint text (envelopeFingerprint) maps to exactly one set of verified fields.
 */
function strictEnvelope(env: SignedMeshEnvelope): boolean {
  return typeof env.signatureHex === 'string' && /^[0-9a-f]+$/i.test(env.signatureHex) && typeof env.nonceHex === 'string' &&
    /^[0-9a-f]+$/i.test(env.nonceHex) && typeof env.ciphertextBase64 === 'string' && typeof env.timestampMs === 'number' &&
    Number.isFinite(env.timestampMs) && typeof env.senderId === 'number' && Number.isFinite(env.senderId);
}

function publicRandomU32(): number {
  try {
    const b = Crypto.getRandomBytes(4);
    return ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0;
  } catch {
    return Math.floor(Math.random() * 0xffffffff);
  }
}

const HELLO_EVERY_MS = 20_000;
const OUTBOX_TICK_MS = 5_000;
const ROSTER_SYNC_COOLDOWN_MS = 30_000;

const addressedContentChannels = new Set<MeshChannel>(['chat', 'chat_ctrl', 'voice', 'photo', 'media_hd', 'sos']);

/**
 * A5 r6 final correction (owner decision 2026-12-08, item 1): the active signer of a kind, as the dispatch check sees it
 * (null while none is live: a restore is reserved or running, or the key is not loaded or verified).
 */
function activeSigner(kind: AuthorizationSignerKind): string | null {
  return kind === 'roster' ? (getCachedRosterSigner()?.publicKeyHex ?? null) : profileIdentity.publicKeyHex();
}

/** A protected operation handed to sendReliable: its kind, its signer + generation tag and the authority it runs under. */
type ProtectedSend = { op: NonNullable<OutboxItem['protectedOp']>; auth: NonNullable<OutboxItem['auth']>; fence: () => boolean };

/** 'current' only when a protected item's tag names the active signer and the current authorization generation. */
function protectedItemVerdict(item: Pick<OutboxItem, 'auth'>) {
  return authorizationVerdict(item.auth, activeSigner);
}

/**
 * A5 r6 final correction (item 1): protected queued items of a superseded identity or generation, or without a tag
 * (queued by an older build), are moved to the quarantine (kept, inactive, never sent, never deleted). Items whose
 * verdict cannot be decided now ('unknown') stay queued and are not sent. Runs before expiry pruning, so a protected
 * item is never silently dropped by the pruning either.
 */
function quarantineSupersededOutbox(now: number): void {
  const store = useMeshLinkStore.getState();
  const untagged: string[] = [];
  const mismatched: string[] = [];
  for (const item of store.outbox) {
    if (!protectedOutboxKind(item)) continue;
    const verdict = protectedItemVerdict(item);
    if (verdict === 'untagged') untagged.push(item.msgId);
    else if (verdict === 'mismatch') mismatched.push(item.msgId);
  }
  if (untagged.length) store.quarantineOutbox(untagged, 'untagged', now);
  if (mismatched.length) useMeshLinkStore.getState().quarantineOutbox(mismatched, 'identity_or_generation_mismatch', now);
}

/**
 * A5 r6 final correction (owner decision 2026-12-08, strict group-membership verification): while the radio group is a
 * group restored from a backup without authenticated evidence, this phone sends only the protocol frames that let the
 * evidence reach it and independent SOS. Read fresh from the group store (activation applies immediately).
 */
const RESTORED_GROUP_ALLOWED = new Set<MeshChannel>(['hello', 'ack', 'sos', 'sos_cancel']);
function restoredGroupBlocks(groupId: string | undefined, ch: MeshChannel): boolean {
  if (!groupId || RESTORED_GROUP_ALLOWED.has(ch)) return false;
  return isRestoredGroupPending(useMeshStore.getState().groups.find((g) => g.groupId === groupId));
}

export class P2PMeshController {
  private running = false;
  private sequence = 0;
  private localPressureHpa = 1008.5;
  private localBatteryPct = 88;
  private localCharging = false;
  private lastDeadManPct: number | null = null;
  private isSosActive = false;
  private sosChange = 0;
  private isStillnessAlert = false;
  private dutyCycleMode: DutyCycleMode = 'high_alert_1s';
  /** v11.2: user's "Maximum range" choice (wins over the adaptive eco/1 s choice, steps down < 15 % battery unless SOS). */
  private maxRangeEnabled = false;
  /** v11.3.0 battery saver (slower beacons under 20 % or when still). */
  private batterySaver = true;
  private adaptiveMode: 'eco_4s' | 'high_alert_1s' = 'high_alert_1s';
  /** v11.2 community relay: bridge encrypted frames for other groups. §99 step 3 (B3.1): off until the user agreed. */
  private communityRelayEnabled = false;
  private internetBridge: InternetBridge | null = null;
  private internetBridgeEnabled = true;
  private bridgeAllowCellular = true;
  /** v11.2 relay policy state. */
  private relayBudget = new RelayBudget(40, 10_000);
  private foreignRelayBudget = new ForeignRelayBudget(12, 24_576, 4, 10_000, 1000, 8);
  private crowdPeers = new CrowdPeerTracker(1000, 60_000);
  /** B3.4 UI4: own-group phones whose valid frame arrived over Wi-Fi Aware recently (verified, not just switched on). */
  private awareHeard = new CrowdPeerTracker(256, RADIO_HEARD_WINDOW_MS);
  private pendingRelays = new Map<string, { timer: ReturnType<typeof setTimeout>; sourceTtl: number; copies: number; cancelThreshold: number; isForeign: boolean; isSos: boolean; ingress?: string; ch: MeshChannel; emergency?: boolean }>();
  private beaconRelayAt = new Map<number, number>();
  private directBeaconAt = new Map<number, number>();
  private impactDetectedAtMs: number | null = null;
  private lastMotionAtMs = Date.now();
  private lastGateId = 79;
  private group: MeshGroup | null = null;
  private profile: PilgrimProfile | null = null;
  private callbacks: MeshCallbacks | null = null;
  private peerCache = new Map<number, RadarPeer>();
  private startGeneration = 0;
  private cleanupFns: Array<() => void> = [];
  private simInterval: ReturnType<typeof setInterval> | null = null;
  private timers: Array<ReturnType<typeof setInterval>> = [];
  /** Flood de-dup by frame id (envelope nonce), checked BEFORE decrypting (bounded LRU scaled for 1000+ crowds). */
  private seenFrames = new SeenCache(8000, 30 * 60 * 1000);
  /** Messages shown once by stable message id (retries carry the same id with a new nonce). */
  private seenMessages = new SeenCache(2000, 6 * 60 * 60 * 1000);
  /** B3.4 task D: own frames queued for the internet bridge -> the message id, until the upload is confirmed. */
  private internetRouteFor = new Map<string, string>();
  /** B3.4 task D: SOS ids of the open group heard here, so an ack of a member's SOS is carried under Emergency relay. */
  private groupSosIds = new SeenCache(500, 24 * 60 * 60 * 1000);
  /** B3.3: DMs whose 'could not be opened' notice was shown (kept apart from seenMessages; see deliver). */
  private dmNoticeIds = new SeenCache(500, 6 * 60 * 60 * 1000);
  private seenLegacy = new Set<string>();
  private ackLimiter = new AckLimiter(3000);
  /** G-R1: group texts confirmed durably stored (or consumed by the friend layer) here, so a retry is ACKed without a re-read. */
  private storedForAck = new SeenCache(2000, 6 * 60 * 60 * 1000);
  /** Stage 1: durable operations applied here whose read-back failed; the sender's resend repeats only the read-back. */
  private pendingDurable = new Map<string, DurableOp>();
  private heardWrites = new Map<number, { ms: number; name?: string; pk?: string; av?: string; rpk?: string; phone?: string | null; jm?: JoinMethod; med?: string | null; role?: 'leader' | 'member' | 'elderly' }>();
  private avatarAssembler = new AvatarAssembler();
  private hdAssembler = new HdMediaAssembler();
  private pendingHd = new Map<string, HdAssembled>();
  /** v1.1.0 / v11.5.0 audit: radio peer-name rotation bookkeeping (see src/mesh/peerNameRotation.ts). */
  private peerNameSetAt = 0;
  /** 11.6.0: this cycle's rotation interval (15–20 min, re-rolled at every radio start). */
  private peerNameRotateAfterMs = nextPeerNameRotateMs();
  private lastRadioTrafficAt = 0;
  private hdSendsInFlight = 0;
  private rotatingPeerName = false;
  private avatarReqAt = new Map<number, number>();
  private rosterSyncAt = new Map<number, number>();
  private lastTypingSentMs = 0;
  private flushing = false;
  private lastFlushMs = 0;
  private outboxWake: {generation:number; groupId:string; groupKey:string; notBefore?: number} | undefined;
  private outboxWakeTimer: ReturnType<typeof setTimeout> | undefined;
  /** v11.2: store-and-forward cache for already-sealed frames when no link is open. */
  private dtnCache = new DtnRelayCache();
  private readonly courierIngress = new PublicIngressGuard();
  private readonly courierOpening = new InFlightFrameInspection(PUBLIC_INGRESS_LIMIT.globalPerMinute);
  private readonly courierSeen = new ForeignSeenCache(2048, 30 * 60_000);
  private readonly courierInFlight = new Set<string>();
  private readonly scopedCourierSeen = new ForeignSeenCache(512, 30 * 60_000);
  private scopedSeekSession = '';
  private readonly scopedSeekAt = new Map<string, number>();
  private readonly scopedSeekActive = new Set<string>();
  private dtnFlushRunning = false;
  private readonly dtnPendingPeers = new Set<string>();
  private courierConsent(): boolean {
    return this.communityRelayEnabled && (useAppStore.persist?.hasHydrated?.() ?? true) && useAppStore.getState().friendCourierRelayEnabled === true;
  }
  /**
   * B3.4 DF-2 review (owner decision 2 'Stop All keeps'): may Smart Courier frames already accepted for strangers be
   * KEPT? The Smart Courier switch, the Offline community relay switch and valid consent decide (relayControlKept), as
   * for every other frame held for others. Stop All, the battery floor and Power Saver stop forwarding
   * (courierCanForward) but keep them until their normal expiry; withdrawn consent or a switch turned off deletes them.
   */
  private courierKept(): boolean {
    if (!((useAppStore.persist?.hasHydrated?.() ?? true) && useAppStore.getState().friendCourierRelayEnabled === true)) return false;
    return this.communityRelayEnabled || relayControlKept('communityRelay');
  }
  private courierCanForward(): boolean {
    // B3.2: Smart Courier is volunteer carriage over the radio (consent, Stop All, battery minimum).
    return this.running && this.courierConsent() && volunteerRadioAllowed() && shouldRelayForeignChannel('friend_carry', {
      communityRelayEnabled: this.communityRelayEnabled, batteryPct: this.localBatteryPct, charging: this.localCharging,
    });
  }
  /**
   * B3.4 D16 review: true when this exact envelope already failed verification under the current group key. Only a
   * strictly typed envelope is ever cached (hex signature and nonce, number time and sender, string ciphertext), so the
   * fingerprint text identifies every field verification reads: a forged copy that only looks the same as text (a time
   * given as a string, say) is never cached and can never make the genuine frame skip verification.
   */
  private knownOwnReject(id: string, env: SignedMeshEnvelope, fp: string, now: number): boolean {
    if (!this.group || this.ownRejectedFor !== this.group.groupKeyBase64 || !strictEnvelope(env)) return false;
    return this.ownRejected.hasSame(id, fp, now);
  }
  private noteOwnReject(id: string, env: SignedMeshEnvelope, fp: string, now: number): void {
    if (!this.group || !strictEnvelope(env)) return;
    if (this.ownRejectedFor !== this.group.groupKeyBase64) {
      this.ownRejected = new ForeignSeenCache(8000, 30 * 60 * 1000);
      this.ownRejectedFor = this.group.groupKeyBase64;
    }
    this.ownRejected.add(id, fp, now);
  }
  /** B3.4 UI4: phones that really exchanged a valid own-group frame with this phone over Wi-Fi Aware (last 2 min). */
  phonesHeardOverWifiAware(): number {
    return this.awareHeard.count(Date.now());
  }

  getCourierStats(): { carried: number; foreignCarried: number; running: boolean; canForward: boolean } {
    const now = Date.now();
    return {
      carried: this.courierKept() ? this.dtnCache.courierCount(Date.now()) : 0,
      foreignCarried: this.communityRelayEnabled ? this.dtnCache.foreignCarriedCount(now) : 0,
      running: this.running,
      canForward: this.courierCanForward(),
    };
  }
  applyCourierConsent(): void {
    if (this.courierKept()) return;
    this.dtnCache.clearCourier();
    if (this.dtnScope) void this.dtnStore.saveNow(this.dtnCache, this.dtnScope);
    // Do not cancel own/group sends. Scheduled courier sends re-check consent at execution.
  }
  /** Review C02: foreign/public frames de-duplicated separately (id + whole-envelope fingerprint), never in seenFrames. */
  private seenForeign = new ForeignSeenCache(8000, 30 * 60 * 1000);
  /**
   * B3.4 D16 review (efficiency): envelopes that already failed own-group verification under `ownRejectedFor` (the
   * group key they were checked against), by frame id and fingerprint. Verification is deterministic over the fields
   * the fingerprint covers, so a repeated copy is not verified again; cleared when the group key changes.
   */
  private ownRejected = new ForeignSeenCache(8000, 30 * 60 * 1000);
  private ownRejectedFor = '';
  /** Range: adaptive multi-hop (RSSI / freshness / delivery usefulness per neighbour). */
  private peerScores = new PeerScoreTable();
  /** Range: internet gateway election for frames relayed on behalf of others. */
  private gateways = new GatewayElection();
  /** rm-ie-v1 group text sidecar, receive-only (EXPERIMENTAL; null unless SMARTPATH_ENGINE_ENABLED and every runtime check passed). */
  private ie: GroupIeRuntime | null = null;
  private engineCaps: EngineFrameCaps | null = null;
  private ieStarting: Promise<void> | null = null;
  private ieRunId = 0;
  /** groupId, group key and memberId the runtime (or the load in flight) serves; a radio-only restart keeps it. */
  private ieScope: IeScope | null = null;
  private ieLoading = false;
  /** Settles once every replaced runtime (and abandoned load) has closed and flushed its replay window. */
  private ieRetired: Promise<void> = Promise.resolve();
  private helloIndex = 0;
  private deferredUploads = new Map<string, ReturnType<typeof setTimeout>>();
  /** B3.3: one upload per logical message and window at the gateway (sender retries are not uploaded again). */
  private uplinkDedupe = new RelayUplinkDedupe();
  /** B3.4 task A: this phone's own delivery acks go to the internet once per message and window. */
  private ackUplink = new AckUplinkLimiter();
  /** B3.4 task A: ack frames being routed now, and the message ids whose ack may go to the internet with them. */
  private frameAckIds = new Map<string, string[]>();
  /** B3.4 task D: frame id -> message id while a send is routed (the internet route is recorded on upload). */
  private frameMsgIds = new Map<string, string>();
  /** Range: persistent encrypted DTN carry buffer (restored once per group scope). */
  private dtnStore = createDtnPersistence();
  private dtnScope: string | null = null;
  private liveRouter: LiveRouter = createLiveRouter({
    radioAvailable: () => UmrahP2PBridge.isAvailable(),
    broadcast: (f) => UmrahP2PBridge.broadcastPayload('mesh', bytesToBase64(new TextEncoder().encode(encodeFrame(f)))),
    internetUsable: () => Boolean(this.internetBridge?.isUsable()),
    offerInternet: (f) => {
      // B3.4 task A: an ack whose every message was acknowledged over the internet within the window goes by radio only.
      const ackIds = this.frameAckIds.get(f.id);
      if (ackIds && ackIds.length === 0) return false;
      const ok = Boolean(this.internetBridge?.offer(f, 'own'));
      if (ok && ackIds) this.ackUplink.noteUploaded(ackIds, Date.now());
      const msgId = this.frameMsgIds.get(f.id);
      if (ok && msgId !== undefined) this.rememberInternetRoute(f.id, msgId);
      // Round 2 (device): upload a personal frame now. The delivery ack is sent on receipt (onFrame), often with the app
      // in the background, where JS timers (the 5 s bridge tick) are paused on Android; waiting for the tick showed the
      // sender 'Waiting for connection' until the receiver opened the app.
      if (ok) this.internetBridge?.requestFlush();
      return ok;
    },
  });
  /** v11.4.2: own-group signed frames kept for reconnect catch-up (200 / 48 h). */
  private historyCache = new GroupHistoryCache();
  private histReplyBudget = new HistoryReplyBudget();
  private lastHistOfferMs = 0;
  private lastHistWantMs = 0;
  /** v9: demo peers exist only in development builds, only when explicitly switched on, and are labelled DEMO. */
  private devDemoRequested = false;
  /** Why the radio could not start (shown honestly in the UI instead of fake peers). */
  lastStartIssue: 'permissions_denied' | 'radio_unavailable' | null = null;
  lastDeniedPermissions: string[] = [];

  async refreshDeniedPermissions(): Promise<void> {
    const previous = this.lastDeniedPermissions;
    if (!previous.length || Platform.OS !== 'android') return;
    const remaining = await recheckDenials(previous, (name) => PermissionsAndroid.check(
      `android.permission.${name}` as Permission,
    ));
    if (previous === this.lastDeniedPermissions) this.lastDeniedPermissions = remaining;
  }

  setDevDemoMode(enabled: boolean) {
    this.devDemoRequested = __DEV__ && enabled;
  }

  syncContext(group: MeshGroup | null, profile: PilgrimProfile, crowdProfile?: CrowdDensityProfile) {
    if (group) {
      const prev = this.group;
      const switched = !prev || prev.groupId !== group.groupId || prev.groupKeyBase64 !== group.groupKeyBase64;
      this.group = group;
      if (switched && this.ie) {
        // rm-ie-v1: new root (disabled for reserved keys), new sender epoch, receiver sessions closed, adverts forgotten.
        try {
          this.ie.switchGroup(group);
          // The runtime now serves this group (its memberId is fixed at creation; a new one makes start() replace it).
          if (this.ieScope) this.ieScope = { ...this.ieScope, groupId: group.groupId, groupKeyBase64: group.groupKeyBase64 };
        } catch {
          /* the sidecar never blocks a group switch */
        }
      }
      this.internetBridge?.setOwnGroup(group.groupKeyBase64);
      void hydrateRosterLog(group.groupId);
    }
    this.profile = profile;
    if (crowdProfile) ekfRadarEngine.setCrowdProfile(crowdProfile);
    void this.refreshBeaconAdvertisement();
  }

  getDutyCycleMode(): DutyCycleMode {
    return this.dutyCycleMode;
  }

  /** v11.2: switch "Maximum range" on/off (persisted by the caller in useAppStore). */
  setMaxRange(enabled: boolean) {
    this.maxRangeEnabled = enabled;
    this.applyDutyCycle(this.adaptiveMode);
  }

  /** v11.3.0 battery saver on/off (persisted by the caller in useAppStore). */
  setBatterySaver(enabled: boolean) {
    this.batterySaver = enabled;
    this.applyDutyCycle(this.adaptiveMode);
  }

  isMaxRangeEnabled(): boolean {
    return this.maxRangeEnabled;
  }

  /** §99 step 3, A10 (U054): re-evaluate the powered station (toggle, charging, relay or courier consent changed). */
  refreshStationPolicy(): void {
    if (this.running) this.applyDutyCycle(this.adaptiveMode);
  }
  /**
   * Hajj has no age model (no Kid mode), so the adult gate RoamMesh applies is always met here. B3.4 RC
   * (INTERNET_BRIDGE_ENABLEMENT item 7): the station never overrides the volunteer gate: it runs only while Offline
   * community relay may forward now (consent, no Stop All, battery at or above 40 % also while charging, no Power
   * Saver, readable storage). It is radio only and never touches the data allowances.
   */
  private poweredStation(): boolean {
    const app = useAppStore.getState();
    return stationActive({ enabled: app.stationMode === true, charging: this.localCharging, adult: true, communityRelay: this.communityRelayEnabled, courier: app.friendCourierRelayEnabled === true }) &&
      relayControlAllowed('communityRelay');
  }

  /** B3.4 RC: is the powered relay station running now (tests, status)? */
  stationRunning(): boolean {
    return this.poweredStation();
  }

  /**
   * B3.2: 'help my groups' (gateway forwarding for own-group members) switched on with valid consent, no Stop All.
   * B3.4: the Internet gateway control (the same switch) and the ledger gate (also the battery minimum).
   */
  private helpMyGroupsActive(): boolean {
    return relayControlAllowed('internetGateway');
  }

  /**
   * B3.4 (owner decision 2026-12-03): may this phone put someone else's frame back on the radio now? Own-group frames
   * of other members need Offline group relay (a member's SOS: Emergency relay; a frame downloaded from the internet:
   * Internet gateway and Offline group relay); other groups' and strangers' frames need Offline community relay (an
   * SOS label: Emergency relay, within the foreign SOS limiter). Every control also asks the ledger gate.
   */
  private radioCarryAllowed(frame: WireFrame, isForeign: boolean, opts?: RelayOpts): boolean {
    // B3.4 review: a member's SOS / stillness beacon wrapped in a beacon_relay frame is emergency location: Emergency
    // relay on this hop too (opts.emergency, decided from the decrypted body at receipt and kept with the carry).
    const ch = emergencyGateChannel(frame.ch, opts?.emergency);
    if (isForeign) {
      if (!carryAllowed({ source: 'foreign', ch: frame.ch, sosAdmitted: opts?.sosPriority === true, path: 'radio' })) return false;
      // A frame of another of the user's own groups (not the open one) is passed on as an opaque frame, but it is
      // own-group forwarding too: it also needs Offline group relay (Emergency relay for an SOS or an emergency beacon).
      // The tag only adds a requirement, so a forged tag cannot open anything.
      if (this.isOtherOwnGroupTag(frame.rt)) return carryAllowed({ source: 'own', ch, path: 'radio' });
      return true;
    }
    if (opts?.fromInternet) return downlinkRebroadcastAllowed(ch);
    return carryAllowed({ source: 'own', ch, path: 'radio' });
  }

  /**
   * B3.4 review: is this beacon_relay body (decrypted, of a group whose key is given) a member's SOS or stillness
   * beacon? Any beacon claiming either flag is gated as emergency location (never a weaker gate).
   */
  private beaconRelayIsEmergency(body: unknown, groupKeyBase64: string): boolean {
    if (!isBeaconRelayBody(body)) return false;
    try {
      const decoded = decodeBeaconFrame(base64ToBytes(body.b), base64ToBytes(groupKeyBase64));
      return Boolean(decoded && (decoded.isSos || decoded.isStillnessAlert));
    } catch {
      return false;
    }
  }

  private isOtherOwnGroupTag(rt: string | undefined): boolean {
    return typeof rt === 'string' && rt.length > 0 && this.otherOwnGroupForTag(rt, Date.now()) !== null;
  }

  /** B3.4: own-group frames this phone holds for others (DTN, history) may be handed out: another member's need a control. */
  private mayServeOwnGroupFrame(frame: WireFrame): boolean {
    if (this.profile && frame.o === this.profile.memberId) return true;
    return this.radioCarryAllowed(frame, false);
  }

  /**
   * 11.6.0 Group mailbox: the larger/longer custody (12 h, 300 frames) while opted in and under Offline group relay
   * (B3.4). B3.4 DF-8: the old '(localCharging || battery >= 40)' clause read as if charging lifted the floor; removed.
   * B3.4 DF-2 (owner decision 2 'Stop All keeps, battery keeps'): custody follows the switch and consent only. The
   * battery minimum (also while charging), Power Saver, the allowances and Stop All stop forwarding (flush asks
   * radioCarryAllowed) and new admissions (processFrame asks it before dtnCache.add), but never shorten what was
   * already accepted to 20 min; it is forwarded when allowed again. Withdrawn consent or the switch off deletes it
   * (applyRelayControls).
   */
  refreshMailboxMode(): void {
    this.dtnCache.setMailboxMode(useAppStore.getState().groupMailbox === true && relayControlKept('groupRelay'));
  }

  /**
   * B3.4: applies the relay controls to what is already held: frames carried for others whose control is now off, or
   * whose consent was withdrawn, are dropped from the carry buffer and the relay queue. B3.4 DF-2 (owner decision 2):
   * Stop All and the battery, Power Saver and allowance pauses keep them (encrypted, until their normal expiry) for when
   * forwarding is allowed again. Called on every consent, Stop All and Settings change.
   */
  applyRelayControls(): void {
    // B3.4 review: a foreign SOS label is kept under Emergency relay alone only if the foreign SOS limiter admitted it
    // at receipt (the DTN entry's verdict; a pending relay's isSos); beyond the limiter it also needs community relay.
    const keep = (frame: WireFrame, isForeign: boolean, emergency: boolean | undefined, sosAdmitted: boolean) => {
      const ch = emergencyGateChannel(frame.ch, emergency);
      if (!isForeign) return carryKept({ source: 'own', ch, path: 'radio' });
      return carryKept({ source: 'foreign', ch: frame.ch, sosAdmitted, path: 'radio' }) &&
        (!this.isOtherOwnGroupTag(frame.rt) || carryKept({ source: 'own', ch, path: 'radio' }));
    };
    const dropped = this.dtnCache.dropWhere((e) => !keep(e.frame, e.isForeign, e.emergency, e.sosAdmitted === true));
    if (dropped > 0 && this.dtnScope) void this.dtnStore.saveNow(this.dtnCache, this.dtnScope);
    for (const [id, entry] of [...this.pendingRelays.entries()]) {
      if (!keep({ ch: entry.ch } as WireFrame, entry.isForeign, entry.emergency, entry.isSos)) {
        clearTimeout(entry.timer);
        this.pendingRelays.delete(id);
      }
    }
    this.refreshMailboxMode();
    void UmrahP2PBridge.setCommunityRelayEnabled(this.foreignRadioWanted());
  }

  /** Physical links carry direct friend traffic independently of group membership and volunteer forwarding.
   * Visibility, friend authentication and blocking remain in the attached channel; relay controls still gate relaying.
   */
  private foreignRadioWanted(): boolean {
    return this.publicChannel !== null || this.communityRelayEnabled || relayControlConsented('emergencyRelay');
  }

  /** B3.2: advertise gw=1 only when this phone would really upload other members' frames now (ledger allows). */
  private gatewayCapable(): boolean {
    return Boolean(this.internetBridge?.isUsable()) && this.helpMyGroupsActive() && allowVolunteerData(0, 'up', false).allow;
  }

  /** B3.2 / B3.4 DF-1: consent withdrawn (Stop All keeps them): drop every queued upload carried for someone else. */
  purgeVolunteerUploads(): void {
    this.internetBridge?.purgeVolunteer();
    for (const t of this.deferredUploads.values()) clearTimeout(t);
    this.deferredUploads.clear();
  }

  /**
   * B3.2 / B3.3 item 10: the network class for the volunteer ledger, from the native ConnectivityManager read (unknown
   * = metered). The tracker applies a conservative class at once, drops a slower read from an earlier network
   * (generation check) and honours the user's 'Treat Wi-Fi as metered'.
   */
  /** B3.3 item 11: radio SOS priority for other groups' SOS-labelled frames only within these limits. */
  private readonly foreignSosLimiter = new ForeignSosLimiter();
  private readonly meteredTracker = new MeteredNetworkTracker({
    read: () => (typeof UmrahP2PBridge.getNetworkMetered === 'function' ? UmrahP2PBridge.getNetworkMetered() : Promise.resolve(null)),
    apply: (netClass) => setVolunteerEnvironment({ netClass }),
    treatWifiAsMetered: () => useAppStore.getState().treatWifiAsMetered === true,
  });
  private noteNetworkForLedger(type: BridgeNetworkType, online: boolean): void {
    this.meteredTracker.note(type, online);
  }
  /** B3.3 item 10: re-read the metered state (capability change, the Settings switch). */
  recheckMeteredNetwork(): void {
    this.meteredTracker.recheck();
  }

  setInternetBridge(enabled: boolean) {
    this.internetBridgeEnabled = enabled;
    this.internetBridge?.setSettings({ enabled });
  }

  setBridgeAllowCellular(allowCellular: boolean) {
    this.bridgeAllowCellular = allowCellular;
    this.internetBridge?.setSettings({ allowCellular });
  }

  /**
   * v11.2: enable/disable community relay (helping other app phones carry encrypted frames). B3.4 DF-2: `keepHeld` (the
   * switch is on and consent is valid, but Stop All is pressed) stops forwarding without deleting the frames already
   * held for others; they are forwarded after Resume. Without it, off drops them (switch off or consent withdrawn).
   */
  setCommunityRelay(enabled: boolean, keepHeld = false) {
    this.communityRelayEnabled = enabled;
    // B3.4: the bridge polls other groups' tags (downloads for others) only with Internet gateway on as well.
    this.internetBridge?.setSettings({ communityRelayEnabled: enabled && relayControlConsented('internetGateway') });
    if (!enabled && !keepHeld) {
      // §99 step 3 (A14, U062): consent off drops every foreign frame at once (community relay and courier), not only
      // friend_carry, and saves the cache so a restart does not bring them back.
      // B3.4: except other groups' SOS while Emergency relay is on with consent (it needs no community relay), and
      // (review) only an SOS the foreign SOS limiter admitted: beyond the limiter the label needs community relay too.
      const keepSos = relayControlKept('emergencyRelay');
      this.dtnCache.dropWhere((e) => e.isForeign && !(keepSos && isSosChannel(e.frame.ch) && e.sosAdmitted === true));
      if (this.dtnScope) void this.dtnStore.saveNow(this.dtnCache, this.dtnScope);
      for (const [id, entry] of this.pendingRelays.entries()) {
        // A foreign pending relay's isSos is the limiter's verdict (scheduleRelay).
        if (entry.isForeign && !(keepSos && isSosChannel(entry.ch) && entry.isSos)) {
          clearTimeout(entry.timer);
          this.pendingRelays.delete(id);
        }
      }
    }
    void UmrahP2PBridge.setCommunityRelayEnabled(this.foreignRadioWanted());
    this.refreshStationPolicy(); // A10: the station needs relay consent
  }

  /** v11.2: any SOS active (mine or a group member's) — keeps relays and max range on at low battery. */
  private anySosActive(): boolean {
    if (this.isSosActive || this.isStillnessAlert) return true;
    for (const p of this.peerCache.values()) if (p.isSos || p.isStillnessAlert) return true;
    return false;
  }

  getMemberId(): number {
    return this.profile?.memberId ?? 0;
  }

  /** Returns false when this startup was superseded by Stop or another start. */
  async start(group: MeshGroup, profile: PilgrimProfile, callbacks: MeshCallbacks): Promise<boolean> {
    // Native startMesh restarts every radio itself; calling native stopMesh here raced with it (v10).
    // The rm-ie-v1 runtime is decided below: kept for the same group, key and member, replaced otherwise.
    this.stop(false, true);
    const generation = this.startGeneration;
    // A newer start or Stop can run while Android permissions, sensors or storage are pending.
    const ownsStart = () => this.startGeneration === generation;
    this.group = group;
    this.profile = profile;
    this.callbacks = callbacks;
    this.running = true;
    this.maxRangeEnabled = useAppStore.getState().maxRangeEnabled === true;
    this.communityRelayEnabled = useAppStore.getState().communityRelayEnabled === true && volunteerConsentActive(); // M1: fail closed (RoamMesh parity); B3.2 consent + Stop All
    this.batterySaver = useAppStore.getState().batterySaverEnabled !== false;
    this.dutyCycleMode = resolveDutyCycleMode({ adaptive: this.adaptiveMode, maxRangeEnabled: this.maxRangeEnabled, batteryPct: this.localBatteryPct, charging: this.localCharging, sosActive: this.isSosActive, batterySaver: this.batterySaver });

    this.configureVoiceHelpers();
    // §99 step 3, A6 (U020): my live-location shares resume when the mesh starts, not only when a chat is opened.
    richChatEngine.resumeLiveShares();
    await directKeys.ensure();
    if (!ownsStart()) return false;
    // v11.2.0 hotfix: roster identity is best-effort; a signer/storage failure must never block the radar.
    try {
      await ensureRosterIdentity();
      if (!ownsStart()) return false;
      await hydrateRosterLog(group.groupId);
    } catch (e) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[mesh] roster identity unavailable', e);
    }
    if (!ownsStart()) return false;
    // rm-ie-v1 group text sidecar, receive-only (EXPERIMENTAL, build flag). Required lazily; a failure never blocks start.
    // The throwaway key of the relay-only radio has no group text and no hello, so it gets no runtime.
    if (SMARTPATH_ENGINE_ENABLED && !isRelayOnlyGroupId(group.groupId)) {
      const scope: IeScope = { groupId: group.groupId, groupKeyBase64: group.groupKeyBase64, memberId: profile.memberId };
      if (sameIeScope(this.ieScope, scope) && (this.ie || this.ieLoading)) {
        // Radio-only restart (peer-name rotation): same sender epoch, replay store and engine caps.
        if (this.ieStarting) await this.ieStarting;
      } else {
        this.retireIe();
        const run = ++this.ieRunId;
        const retired = this.ieRetired;
        this.ieScope = scope;
        this.ieLoading = true;
        this.ieStarting = (async () => {
          try {
            // The replaced runtime's last replay-window flush lands before this one loads the store.
            await retired;
            const { createGroupIeRuntime } = require('@/features/smartpath/ieGroupRuntime') as typeof import('@/features/smartpath/ieGroupRuntime');
            const rt = await createGroupIeRuntime(group, profile.memberId);
            if (run !== this.ieRunId) {
              await rt?.close().catch(() => undefined);
              return;
            }
            // The group may have changed (syncContext) while the store was loading.
            const current = this.group;
            if (rt && current && current.groupKeyBase64 !== group.groupKeyBase64) {
              rt.switchGroup(current);
              this.ieScope = { ...scope, groupId: current.groupId, groupKeyBase64: current.groupKeyBase64 };
            }
            this.ie = rt;
            this.engineCaps = rt?.engineCaps ?? null;
          } catch {
            if (run === this.ieRunId) {
              this.ie = null;
              this.engineCaps = null;
            }
          } finally {
            if (run === this.ieRunId) this.ieLoading = false;
          }
        })();
        await this.ieStarting;
      }
    } else {
      this.retireIe();
    }
    void notificationEngine.init();
    if (!ownsStart()) return false;
    const perm = await requestAndroidMeshPermissions();
    if (!ownsStart()) return false;
    this.lastDeniedPermissions = perm.denied;
    const androidGranted = perm.ok;

    try {
      const avail = await Barometer.isAvailableAsync();
      if (!ownsStart()) return false;
      if (avail) {
        Barometer.setUpdateInterval(1500);
        const sub = Barometer.addListener(({ pressure }) => {
          this.localPressureHpa = pressure;
          this.callbacks?.onLocalTelemetry({ pressureHpa: pressure, batteryPct: this.localBatteryPct });
          void this.refreshBeaconAdvertisement();
        });
        this.cleanupFns.push(() => sub.remove());
      }
    } catch {}

    try {
      Accelerometer.setUpdateInterval(400);
      const accSub = Accelerometer.addListener(({ x, y, z }) => {
        const gForce = Math.sqrt(x * x + y * y + z * z);
        const now = Date.now();
        if (gForce > 2.65) this.impactDetectedAtMs = now;
        if (Math.abs(gForce - 1.0) > 0.18) {
          this.lastMotionAtMs = now;
          if (this.isStillnessAlert && gForce < 2.2) {
            this.isStillnessAlert = false;
            this.impactDetectedAtMs = null;
            void this.refreshBeaconAdvertisement();
          }
        }
        if (this.impactDetectedAtMs !== null && now - this.impactDetectedAtMs >= 20_000 && now - this.lastMotionAtMs >= 15_000 && !this.isStillnessAlert) {
          this.isStillnessAlert = true;
          void this.refreshBeaconAdvertisement();
          this.callbacks?.onMessageReceived({
            id: `fall_${now}`,
            senderId: this.profile?.memberId ?? 0,
            senderName: 'Elderly Fall Guard',
            type: 'system',
            text: 'POSSIBLE FALL / STILLNESS DETECTED — Priority beacon dispatched to group leader.',
            timestampMs: now,
            hopCount: 0,
            verifiedSignature: true,
          });
        }
        this.evaluateAdaptiveDutyCycle(now);
      });
      this.cleanupFns.push(() => accSub.remove());
    } catch {}

    if (!ownsStart()) return false;
    // B3.3 (device G3): battery readings come from the app-wide timer (systemBattery: the level listener fires on
    // Android only on BATTERY_LOW / OKAY) and from the charging-state listener; both go through noteSystemBattery, so
    // the volunteer ledger and this engine (bridge tier, duty cycle, telemetry, dead-man alert) follow the same value.
    this.cleanupFns.push(subscribeSystemBattery((r) => this.applyBatteryReading(r.pct, r.charging)));
    try {
      const lvl = await Battery.getBatteryLevelAsync();
      if (!ownsStart()) return false;
      if (lvl >= 0) this.localBatteryPct = Math.round(lvl * 100);
      try {
        const bst = await Battery.getBatteryStateAsync();
        if (!ownsStart()) return false;
        this.localCharging = bst === Battery.BatteryState.CHARGING || bst === Battery.BatteryState.FULL;
        if (lvl >= 0) noteSystemBattery({ pct: this.localBatteryPct, charging: this.localCharging });
        setVolunteerEnvironment({ batteryPct: this.localBatteryPct, charging: this.localCharging });
        const bstSub = Battery.addBatteryStateListener(({ batteryState }) => {
          const charging = batteryState === Battery.BatteryState.CHARGING || batteryState === Battery.BatteryState.FULL;
          if (!noteSystemBattery({ pct: this.localBatteryPct, charging })) this.applyBatteryReading(this.localBatteryPct, charging);
        });
        this.cleanupFns.push(() => bstSub.remove());
      } catch {}
      const battSub = Battery.addBatteryLevelListener(({ batteryLevel }) => {
        const pct = Math.round(batteryLevel * 100);
        if (!noteSystemBattery({ pct, charging: this.localCharging })) this.applyBatteryReading(pct, this.localCharging);
      });
      this.cleanupFns.push(() => battSub.remove());
    } catch {}
    if (!ownsStart()) return false;
    // §99 step 3, A10: the powered station follows its toggle and the courier consent (charging and relay are re-checked
    // by the battery listener and setCommunityRelay).
    this.cleanupFns.push(useAppStore.subscribe((next, prev) => {
      if (next.stationMode !== prev.stationMode || next.friendCourierRelayEnabled !== prev.friendCourierRelayEnabled) this.refreshStationPolicy();
      // B3.4 LB: the user's one-tap resume of their own communication below 15 % reaches the bridge at once.
      if (next.personalLowBatteryResume !== prev.personalLowBatteryResume) this.internetBridge?.setPersonalLowBatteryResume(next.personalLowBatteryResume === true);
    }));

    if (!ownsStart()) return false;
    const appState = useAppStore.getState();
    this.internetBridgeEnabled = appState.internetBridgeEnabled;
    this.bridgeAllowCellular = appState.bridgeAllowCellular;
    const bridgeCfg = getMeshInternetBridgeConfig();
    const bridgePermitted = meshInternetBridgePermitted();
    // dk1 (device-qa builds only): the phone's own bridge key, loaded before the bridge starts; null keeps it unconfigured.
    const deviceSigner: BridgeDeviceSigner | null = bridgePermitted && bridgeCfg.auth === 'device' ? await loadBridgeDeviceSigner() : null;
    if (!ownsStart()) return false;
    const installId = deviceSigner ? deviceSigner.installId : appState.getOrCreateBridgeInstallId();
    // 11.6.0: optional Play Integrity session (inert while the Worker reports attest=off, which is today).
    // Security hold: while it is on, the mesh bridge is given no key and therefore reports "not configured".
    const meshBridgeKey = bridgePermitted && bridgeCfg.auth === 'hmac' ? bridgeCfg.appKey : '';
    // Stage 1 review: in device mode only with the phone's dk1 key (never the legacy HMAC under an empty key).
    if (bridgePermitted && (bridgeCfg.auth === 'hmac' || deviceSigner)) void ensureAttestSession({ baseUrl: bridgeCfg.baseUrl, appKey: meshBridgeKey, installId, fetchFn: fetch, sign: signBridgeRequest, deviceSigner });
    const bridge = new InternetBridge({
      baseUrl: bridgeCfg.baseUrl,
      appKey: meshBridgeKey,
      installId,
      deviceSigner,
      // B3.2: every path that carries another phone's frames asks the volunteer ledger first and records after.
      // B3.4: and its relay control (Internet gateway, Offline community relay, Emergency relay; downlink re-broadcast:
      // Internet gateway and Offline group relay).
      volunteer: relayBridgeGate(),
      fetchFn: fetch,
      WebSocketCtor: typeof WebSocket !== 'undefined' ? (WebSocket as unknown as WebSocketCtorLike) : undefined,
      inject: (injectedFrame) => {
        void this.processFrame(injectedFrame, undefined, 'internet');
      },
      onUploaded: (ids) => this.noteInternetUploaded(ids),
      onStats: (stats) => {
        useMeshLinkStore.getState().setBridgeStats(stats);
        // 1.4.0 / 11.9.0 (t577u): queued private messages are sent again through the bridge the moment it becomes usable.
        const up = (st: string) => st === 'connecting' || st === 'online';
        if (up(stats.status) && !up(this.lastBridgeStatus)) {
          try { this.bridgeOnlineListener?.(); } catch { /* never break stats */ }
        }
        this.lastBridgeStatus = stats.status;
      },
    });
    bridge.setSettings({
      enabled: this.internetBridgeEnabled,
      allowCellular: this.bridgeAllowCellular,
      communityRelayEnabled: this.communityRelayEnabled && relayControlConsented('internetGateway'),
      tier: 'free',
      paidEntitled: false,
    });
    bridge.setBattery(this.localBatteryPct, this.localCharging);
    bridge.setPersonalLowBatteryResume(useAppStore.getState().personalLowBatteryResume === true);
    bridge.setOwnGroup(group.groupKeyBase64);
    bridge.setExtraTags([...this.friendBridgeKeys.keys()]);
    this.internetBridge = bridge;
    useMeshLinkStore.getState().setBridgeStats(bridge.getStats());

    // Stage 1 D5: where the bridge is permitted, "connected but not reachable" (no VALIDATED) is checked against the
    // bridge's own /v1/health, with back-off, before the bridge is declared offline.
    const reachability = bridgePermitted
      ? new BridgeReachability({
          probe: () => probeBridgeHealth(bridgeCfg.baseUrl, fetch),
          apply: (online, type) => {
            this.internetBridge?.setNetwork(online, type);
            this.noteNetworkForLedger(type, online);
          },
        })
      : null;
    const onNet = (netState: Network.NetworkState) => {
      if (!ownsStart()) return;
      if (reachability) {
        reachability.onNetworkState({ isConnected: netState.isConnected, isInternetReachable: netState.isInternetReachable, type: netState.type });
        return;
      }
      const mapped = mapNetworkState(netState);
      this.internetBridge?.setNetwork(mapped.online, mapped.type);
      this.noteNetworkForLedger(mapped.type, mapped.online);
    };
    void Network.getNetworkStateAsync()
      .then(onNet)
      .catch(() => {});
    const netSub = Network.addNetworkStateListener(onNet);
    this.cleanupFns.push(() => netSub.remove());
    // B3.3 item 10: a capability change without an expo-network event (a Wi-Fi that becomes metered) re-reads too,
    // and so does the user's 'Treat Wi-Fi as metered' switch.
    const meteredSub = typeof UmrahP2PBridge.addNetworkMeteredListener === 'function' ? UmrahP2PBridge.addNetworkMeteredListener(() => this.meteredTracker.recheck()) : null;
    if (meteredSub) this.cleanupFns.push(() => meteredSub.remove());
    this.cleanupFns.push(useAppStore.subscribe((next, prev) => {
      if (next.treatWifiAsMetered !== prev.treatWifiAsMetered) this.meteredTracker.recheck();
    }));
    if (reachability) this.cleanupFns.push(() => reachability.stop());
    this.timers.push(setInterval(() => void this.internetBridge?.tick(), 5_000));

    if (UmrahP2PBridge.isAvailable()) {
      const beaconSub = UmrahP2PBridge.addBeaconListener((ev) => {
        void this.handleIncomingBeacon(ev.peerId, ev.rssi, ev.txPower, ev.payloadBase64, ev.transport);
      });
      const payloadSub = UmrahP2PBridge.addPayloadListener((ev) => {
        void this.handleNativePayload(ev);
      });
      const peerSub = UmrahP2PBridge.addPeerStateListener((ev) => {
        if (ev.transport === 'nearby' && ev.ingressToken) {
          if (ev.state === 'connected' && !this.nearbyIngressTokens.has(ev.ingressToken)) {
            this.nearbyIngressTokens.add(ev.ingressToken);
            this.publicChannel?.onNearbyAttachmentLink?.(ev.ingressToken, true);
          }
          if (ev.state === 'disconnected' && this.nearbyIngressTokens.delete(ev.ingressToken)) {
            this.publicChannel?.onNearbyAttachmentLink?.(ev.ingressToken, false);
          }
        }
        // A new link: push hello + everything still waiting in the outbox right away.
        if (ev.state === 'connected') {
          this.publicLinkWake.connected();
          void this.sendHello();
          void this.flushOutbox(true);
          void this.flushDtnRelay(ev.peerId);
          void this.offerGroupHistory();
        }
      });
      const errSub = UmrahP2PBridge.addRadioErrorListener((ev) => useMeshLinkStore.getState().setRadioError(ev.transport, ev.message));
      const radioSub = UmrahP2PBridge.addRadioStateListener((ev) => {
        if (ev.bluetoothOn) useMeshLinkStore.getState().setRadioError('ble', null);
      });
      this.cleanupFns.push(() => beaconSub.remove(), () => payloadSub.remove(), () => { peerSub.remove(); this.publicLinkWake.reset();
        const tokens = [...this.nearbyIngressTokens];
        this.nearbyIngressTokens.clear();
        for (const token of tokens) this.publicChannel?.onNearbyAttachmentLink?.(token, false); }, () => errSub.remove(), () => radioSub.remove());

      // v10.1: start with whatever was granted (v10 refused to start at all if one permission was missing).
      const result = await UmrahP2PBridge.startMesh({
        groupHashHex: group.groupHashHex,
        localPeerId: isRelayOnlyGroupId(group.groupId) ? relayOnlyPeerName(profile.memberId) : opaqueGroupPeerName(profile.memberId),
        localMemberId: profile.memberId,
        // Relay-only: '' makes the native side show the app name instead of an English placeholder.
        groupName: isRelayOnlyGroupId(group.groupId) ? '' : group.groupName,
        fgsTitle: t(useAppStore.getState().language).fgsOnTitle,
        fgsText: t(useAppStore.getState().language).fgsOnText,
        fgsChannelName: t(useAppStore.getState().language).fgsChannelName,
        fgsPausedText: t(useAppStore.getState().language).fgsPausedText,
        beaconPayloadBase64: this.buildLocalBeaconBase64(1),
        highPowerMode: true,
        dutyCycleMode: this.dutyCycleMode,
        communityRelayEnabled: this.foreignRadioWanted(),
      });
      if (!ownsStart()) return false;
      useMeshLinkStore.getState().setRadioErrors(result.errors ?? {});
      this.lastStartIssue = !androidGranted ? 'permissions_denied' : result.ok ? null : 'radio_unavailable';

      this.peerNameSetAt = Date.now();
      this.peerNameRotateAfterMs = nextPeerNameRotateMs();
      void UmrahP2PBridge.noteEngineRunning?.(true);
      // Experimental Wi-Fi Direct: flag OFF in this release (never started, never shown).
      if (WIFI_DIRECT_TRANSPORT_ENABLED) void UmrahP2PBridge.setWifiDirectEnabled?.(true);
      // Range: persistent encrypted DTN — restore once per group scope (a relay-only radio shares one scope).
      const scope = isRelayOnlyGroupId(group.groupId) ? 'relay-only' : group.groupId;
      if (this.dtnScope !== scope) {
        if (this.dtnScope) this.dtnCache.clearOwn();
        // A superseded load must leave this scope available to the next owner.
        this.dtnScope = null;
        try {
          this.dtnCache.setMailboxMode(useAppStore.getState().groupMailbox === true); // so a restored 12 h carry is not dropped
          await this.dtnStore.load(this.dtnCache, scope, Date.now(), ownsStart);
          if (!ownsStart()) return false;
          this.dtnScope = scope;
          // B3.4 DF-2: a restored carry of other groups' frames is kept under Stop All (switch on, consent valid).
          if (!this.communityRelayEnabled && !(useAppStore.getState().communityRelayEnabled === true && volunteerConsentValid())) this.dtnCache.clearForeign();
          this.applyCourierConsent();
        } catch {
          /* never block the radio on storage */
        }
      }
      if (!ownsStart()) return false;
      this.timers.push(setInterval(() => {
        // 11.6.0 Group mailbox: larger/longer custody only while opted in, under the Offline group relay control
        // (B3.4) with valid consent. B3.4 DF-2: pauses and Stop All keep it; forwarding itself asks the ledger.
        this.refreshMailboxMode();
        if (!this.courierKept()) this.dtnCache.clearCourier(); // B3.4 DF-2 review: Stop All keeps the courier's custody
        if (this.dtnScope) void this.dtnStore.saveNow(this.dtnCache, this.dtnScope);
      }, 10_000));
      this.timers.push(setInterval(() => void this.maybeRotatePeerName(), PEER_NAME_CHECK_MS));
      this.timers.push(setInterval(() => this.expireStalePeers(Date.now()), 30_000));
      this.timers.push(setInterval(() => void this.pollRadioLinks(), 5_000));
      this.timers.push(setInterval(() => void this.sendHello(), HELLO_EVERY_MS));
      this.timers.push(setInterval(() => void this.flushOutbox(false), OUTBOX_TICK_MS));
      this.timers.push(setInterval(() => useMeshStore.getState().purgeExpiredMessages(Date.now()), 60_000));
      setTimeout(() => { if (ownsStart()) void this.sendHello(); }, 1500);
      setTimeout(() => { if (ownsStart()) void this.flushOutbox(true); }, 2500);
      // Resume an SOS that was active when the app was closed.
      if (useMeshLinkStore.getState().mySos) this.isSosActive = true;
    } else {
      this.lastStartIssue = androidGranted ? 'radio_unavailable' : 'permissions_denied';
      if (__DEV__ && this.devDemoRequested) this.startDemoSimulation();
    }
    return true;
  }

  /**
   * v1.1.0 / v11.5.0 audit: fresh opaque radio name about every 20 min while idle (never mid-call, during SOS or a
   * media transfer). Restarting the mesh is the only way to change the advertised name; start() is re-entrant.
   */
  private async maybeRotatePeerName(): Promise<void> {
    if (!this.running || this.rotatingPeerName || !this.group || !this.profile || !this.callbacks) return;
    const link = useMeshLinkStore.getState();
    const peerSos = Array.from(this.peerCache.values()).some((p) => p.isSos || p.isStillnessAlert);
    const decision = peerNameRotationDecision({
      now: Date.now(),
      lastRotatedAt: this.peerNameSetAt,
      rotateAfterMs: this.peerNameRotateAfterMs,
      lastTrafficAt: this.lastRadioTrafficAt,
      callActive: callEngine.state.phase !== 'idle',
      sosActive: this.isSosActive || !!link.mySos || Object.keys(link.incomingSos ?? {}).length > 0 || peerSos,
      transferActive: this.hdSendsInFlight > 0 || this.pendingHd.size > 0,
      waitingMessages: link.outbox.some((i) => i.ch !== 'ping') || (() => {
        const fc = useFriendChatStore.getState();
        return Object.keys(fc.outbox).length > 0 || Object.keys(fc.pendingAcks).length > 0 || Object.keys(fc.pendingReceipts).length > 0;
      })(),
    });
    if (decision !== 'rotate') return;
    this.rotatingPeerName = true;
    try {
      await this.start(this.group, this.profile, this.callbacks);
    } catch {
      /* radio restart failed: the next check retries */
    } finally {
      this.rotatingPeerName = false;
    }
  }

  /**
   * v11.5.0 / v1.1.0: drop radar peers not heard for 3 min (stale dots stayed forever before). A lost member whose
   * last-seen point is known stays, so "Walk to last seen point" keeps working. Friends / chat history are untouched.
   */
  expireStalePeers(now: number): number[] {
    const store = useMeshStore.getState();
    const gone = expiredPeerIds(store.peers, now).filter((id) => {
      const p = store.peers[id];
      return !(p && p.proximityZone === 'signal_lost' && p.lastSeenCoord);
    });
    for (const id of gone) {
      this.peerCache.delete(id);
      store.removePeer(id);
    }
    return gone;
  }

  /** 11.6.0 (t470u): shared SmartPath public channel (People nearby). null = off (frames are only relayed). */
  private readonly nearbyIngressTokens = new Set<string>();
  private liveIngressToken(token?: string): string | undefined {
    return token && this.nearbyIngressTokens.has(token) ? token : undefined;
  }

  private publicChannel: PublicChannelHooks | null = null;
  private publicChannelGeneration = 0;
  private directMediaIngress = new DirectMediaIngressGuard();
  private publicIngress = new PublicIngressGuard();
  /** Port of RoamMesh 01B R6: separate bounded lane for friend DMs / receipts addressed to this phone (never relayed). */
  private friendLane = new FriendLaneGuard();
  private controlIngress = new FriendControlIngress();
  private inspectedControls = new ForeignSeenCache(256, 2 * 60_000);
  /** Refused public frames the friend lane already opened and found not to be ours: relayed copies are not opened again. */
  private friendLaneRejected = new ForeignSeenCache(2000, 10 * 60 * 1000);
  private nearbySender: { id: number; at: number } | null = null;
  private radioLinkCount = 0;

  private readonly publicLinkWake = new PublicLinkWake(() => this.publicChannel?.onLinkUp?.());

  setPublicChannel(ch: PublicChannelHooks | null): void {
    this.publicLinkWake.reset();
    this.publicChannel = ch;
    this.publicChannelGeneration++;
    if (this.running) void UmrahP2PBridge.setCommunityRelayEnabled(this.foreignRadioWanted());
    if (ch?.onNearbyAttachmentLink) {
      for (const token of [...this.nearbyIngressTokens].slice(-4)) ch.onNearbyAttachmentLink(token, true);
    }
  }
  getRadioLinkCount(): number {
    return this.radioLinkCount;
  }
  private async pollRadioLinks(): Promise<void> {
    if (!this.running || !UmrahP2PBridge.isAvailable()) return;
    try {
      const links = await UmrahP2PBridge.getLinks();
      if (!links) return;
      const n = Math.max(links.nearby?.length ?? 0, bluetoothPeerCount(links));
      if (n !== this.radioLinkCount) {
        const grew = n > this.radioLinkCount;
        this.radioLinkCount = n;
        usePeopleNearbyStore.getState().setRadioLinks(n);
        if (grew) this.publicLinkWake.pollGrowth();
      }
    } catch {
      /* diagnostics only */
    }
  }
  /** This phone's current anonymous id on the public channel (rotates every 6 h and every app start). */
  getNearbySenderId(now: number = Date.now()): number {
    if (!this.nearbySender || now - this.nearbySender.at > NEARBY_SENDER_ROTATE_MS || now < this.nearbySender.at) {
      let id = nearbySenderId(publicRandomU32());
      if (id === this.profile?.memberId) id = nearbySenderId(id + 7919);
      this.nearbySender = { id, at: now };
    }
    return this.nearbySender.id;
  }
  /** Seals one public body with the shared key; local radios only (never the internet bridge), short TTL. */
  /** Local-only secondary courier route; selected only after authenticated peer negotiation. */
  async sendFriendCarry(body: object): Promise<{ links: number; frameId: string; senderId: number } | null> {
    if (!this.running || !this.profile || !this.publicChannel || !isFriendCarryBody(body, Date.now())) return null;
    try {
      const senderId = this.getNearbySenderId();
      const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), FRIEND_CARRY_KEY, senderId);
      if (env.ciphertextBase64.length > FRIEND_CARRY_MAX_CIPHERTEXT || !this.running || !this.publicChannel) return null;
      const frame = makeFrame(env.nonceHex, senderId, 'friend_carry', env, FRIEND_CARRY_TTL);
      if (consentMeshRelayEnabled) {
        const proof = profileIdentity.signDetached(relayOriginPayload(env));
        if (proof) frame.ca = proof;
      }
      const fp = envelopeFingerprint(env);
      if (!fp) return null;
      this.courierSeen.add(frame.id, fp, Date.now());
      const data = new TextEncoder().encode(encodeFrame(frame));
      friendWireQa('dm_wire_submit',body,frame.id);
      const message = body as {fdm?: number; fdr?: number; id?: string};
      if ((message.fdm === 1 || message.fdr === 1) && typeof message.id === 'string') {
        p05WireQa('js-message-submit',frame.id,message.id.slice(0,8));
      }
      const links = UmrahP2PBridge.isAvailable() ? await UmrahP2PBridge.broadcastPayload('mesh',bytesToBase64(data)) : 0;
      if (communicationQaEnabled) communicationQa('dm_courier',(body as {id?:string}).id,data.length,Math.max(0,links));
      return { links, frameId: frame.id, senderId };
    } catch { return null; }
  }

  private seekScopedCourierRoute(grant: RelayGrant, destinationKey: string, ingressToken: string): void {
    const hooks = this.publicChannel;
    if (!hooks?.seekRelayEgress) return;
    const stillAllowed = () => this.publicChannel === hooks && this.courierCanForward() &&
      this.hasLiveNearbyToken(ingressToken) && relayConsentCurrent(grant, this.localBatteryPct);
    if (!stillAllowed()) return;
    if (this.scopedSeekSession !== grant.session) {
      this.scopedSeekSession = grant.session;
      this.scopedSeekAt.clear();
    }
    const now = Date.now();
    if (this.scopedSeekActive.has(destinationKey) || this.scopedSeekActive.size >= 2 ||
        now - (this.scopedSeekAt.get(destinationKey) ?? -Infinity) < 10_000) return;
    this.scopedSeekAt.set(destinationKey, now);
    this.scopedSeekActive.add(destinationKey);
    void hooks.seekRelayEgress(destinationKey, stillAllowed).catch(() => false)
      .finally(() => { this.scopedSeekActive.delete(destinationKey); });
  }

  /** Outer key is public: authenticate at the recipient, and constrain all untrusted forwarding. */
  private async processFriendCarry(frame: WireFrame, peerId: string | undefined, transport: TransportKind, now: number, ingressToken?: string, trace?: P05ReceiveTrace): Promise<void> {
    if (transport === 'internet' || frame.rt || frame.t0 !== FRIEND_CARRY_TTL || !frameMatchesEnvelope(frame, frame.env as SignedMeshEnvelope) ||
        !isValidForeignEnvelopeShape(frame, now, FRIEND_CARRY_MAX_CIPHERTEXT)) return;
    const env = frame.env as SignedMeshEnvelope;
    if (!isFriendCarryFresh(env.timestampMs, now)) return;
    const fp = envelopeFingerprint(env);
    const grant = consentMeshRelayEnabled ? currentRelayConsent() : null;
    const token = grant && transport === 'nearby' && frame.ttl === frame.t0 ? this.liveIngressToken(ingressToken) : undefined;
    const canCheckCourier = !!token && !!frame.ca && this.courierCanForward();
    if (!fp || (this.courierSeen.hasSame(frame.id, fp, now) &&
        (!canCheckCourier || this.scopedCourierSeen.hasSame(frame.id, fp, now)))) return;
    const generation = this.startGeneration;
    const channel = this.publicChannelGeneration;
    const liveIngress = transport === 'nearby' ? this.liveIngressToken(ingressToken) : undefined;
    const inspection = this.courierOpening.inspect(
      JSON.stringify([generation,channel,frame.id,fp]), JSON.stringify([transport,liveIngress,frame.ttl,frame.ca]),
      () => this.courierIngress.accept(peerId,frame.o,now), async () => {
        trace?.('rx-public-check');
        if (!(await zeroTrustSecurity.verifySignatureOnly(env, FRIEND_CARRY_KEY))) {
          trace?.('rx-public-reject');
          return;
        }
        trace?.('rx-public-pass');
        trace?.('rx-open-start');
        const opened: unknown = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(env, FRIEND_CARRY_KEY, trace)));
        trace?.('rx-open-done');
        return opened;
      },
    );
    if (!inspection) {
      trace?.(inspection === null ? 'rx-duplicate' : 'rx-courier-budget');
      return;
    }
    let body: unknown;
    try { body = await inspection; } catch { return; }
    if (!this.running || this.startGeneration !== generation || this.publicChannelGeneration !== channel ||
        (ingressToken && transport === 'nearby' && !this.liveIngressToken(ingressToken)) ||
        !isFriendCarryFresh(env.timestampMs, Date.now()) || !isFriendCarryBody(body, now)) return;
    if (!this.courierSeen.hasSame(frame.id, fp, now)) {
      this.courierSeen.add(frame.id, fp, now);
      trace?.('rx-dispatch');
      friendWireQa('dm_wire_received',body,frame.id,transport);
      // Endpoint verification and durable receipts are unchanged by relay permission.
      try { this.publicChannel?.onBody(body, env.senderId, hopsTravelled(frame), frame.id, transport, this.liveIngressToken(ingressToken)); } catch { /* malformed endpoint data */ }
    } else if (!consentMeshRelayEnabled) return;
    if (frame.ttl <= 0 || !this.courierCanForward()) return;
    const relay = { ...frame, ttl: frame.ttl - 1 };
    let scope: ScopedCourier | undefined;
    if (consentMeshRelayEnabled) {
      if (!grant || !token || !canCheckCourier || this.scopedCourierSeen.hasSame(frame.id, fp, now) ||
          !authorizeRelayOrigin(grant, env, frame.ca, body, this.localBatteryPct)) return;
      const destinationKey = relayDestinationKey(grant, body.to);
      if (!destinationKey) return;
      const returnKey = relayDestinationKey(grant, body.from);
      if (returnKey && !this.publicChannel?.verifiedRelayEgress?.(returnKey)) {
        this.seekScopedCourierRoute(grant, returnKey, token);
      }
      const egress = this.publicChannel?.verifiedRelayEgress?.(destinationKey);
      if (!egress || egress.token === token || !this.hasLiveNearbyToken(egress.token)) {
        communicationQa('dm_relay_binding',frame.id,0,1);
        this.seekScopedCourierRoute(grant, destinationKey, token);
        return;
      }
      scope = {grant, ingressToken:token, destinationKey, egress};
    }
    if (!this.foreignRelayBudget.allow(frame.ch, frame.o, estimateWireFrameBytes(relay), now,
      { neighbourId: peerId ?? String(transport), groupHash: 'friend-carry-v1' })) return;
    if (scope) this.scopedCourierSeen.add(frame.id, fp, now);
    else this.dtnCache.add(relay, true, now, { ingressPeer: peerId });
    this.scheduleRelay(relay, frame.ttl, true, { admitted: true, ingress: peerId, scopedCourier: scope });
  }

  hasLiveNearbyToken(token: string): boolean {
    return this.running && this.liveIngressToken(token) === token;
  }

  async getNearbyBinding(token: string): Promise<string | null> {
    return this.running && this.liveIngressToken(token) ? UmrahP2PBridge.getNearbyBinding(token) : null;
  }

  private nearbySeekCursor = 0;

  hasNearbyAttachmentCandidate(): boolean {
    return this.running && this.nearbyIngressTokens.size > 0;
  }

  /** Seek carries a sealed friend box. Try at most four live native sessions without
   *  publishing it on LAN/BLE, which could otherwise consume the direct ingress copy. */
  async sendNearbyAttachmentSeek(body: object | ((binding: string) => object | null), target?: string,
      stillAllowed?: () => boolean): Promise<boolean> {
    const tokens = target ? (this.liveIngressToken(target) ? [target] : []) : [...this.nearbyIngressTokens];
    if (process.env.EXPO_PUBLIC_SMARTPATH_ATTACHMENT_TRACE === '1') console.info('[nearby-attachment]', 'native_tokens', tokens.length);
    if (!this.running || tokens.length === 0) return false;
    const start = this.nearbySeekCursor % tokens.length;
    const candidates = [...tokens.slice(start),...tokens.slice(0,start)].slice(0,4);
    this.nearbySeekCursor = start + candidates.length;
    const sent = await Promise.all(candidates.map(async token => {
      const binding = await this.getNearbyBinding(token);
      const packet = binding && stillAllowed?.() !== false && (typeof body === 'function' ? body(binding) : body);
      const sent = !!binding && !!packet && await this.sendOnNearbyConnection(packet,token,binding,true,undefined,stillAllowed);
      if (process.env.EXPO_PUBLIC_SMARTPATH_ATTACHMENT_TRACE === '1') console.info('[nearby-attachment]', 'native_seek_handoff',sent);
      return sent;
    }));
    return sent.some(Boolean);
  }

  async sendOnNearbyConnection(body: object, token: string, binding: string, directMedia = false, continuation?: {requestId: string; receiptSignature: string},
      stillAuthorized?: () => boolean, qaMediaRef?: string, qaOffer = false): Promise<boolean> {
    if (!this.running || !this.publicChannel || !this.liveIngressToken(token)) return false;
    try {
      const senderId = this.getNearbySenderId();
      const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), this.publicChannel.keyBase64, senderId);
      const frame = makeFrame(env.nonceHex, senderId, 'chat', env, directMedia ? 0 : 1);
      if (!directMedia && provisionalControl(body)) {
        frame.pc = 1;
        frame.fc = friendContinuationTag(binding,frame.id,continuation?.requestId,continuation?.receiptSignature);
      }
      if (!this.running || !this.publicChannel || !this.liveIngressToken(token) || stillAuthorized?.() === false) return false;
      const data = new TextEncoder().encode(encodeFrame(frame));
      this.seenFrames.add(frame.id, Date.now());
      const accepted = await UmrahP2PBridge.sendNearbyTokenBytes(token,binding,bytesToBase64(data)) === 1;
      if (qaMediaRef) {
        communicationQa('media_native_bytes',qaMediaRef,data.length,Number(accepted));
        if (qaOffer) attachmentOfferQaSubmit(frame.id,qaMediaRef,accepted);
      }
      return accepted;
    } catch { return false; }
  }

  async sendPublic(body: object, ttl: number = PUBLIC_NEARBY_TTL, stillAuthorized?: () => boolean): Promise<{ links: number; frameId: string; senderId: number } | null> {
    if (!this.publicChannel || !this.profile || !this.running) return null;
    try {
      const now = Date.now();
      const senderId = this.getNearbySenderId(now);
      const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), this.publicChannel.keyBase64, senderId);
      const frame = makeFrame(env.nonceHex, senderId, 'chat', env, Math.max(1, Math.min(ttl, PUBLIC_NEARBY_TTL)));
      if (stillAuthorized?.() === false) return null;
      if (provisionalControl(body)) frame.pc = 1;
      this.seenFrames.add(frame.id, now);
      if (!UmrahP2PBridge.isAvailable()) return { links: 0, frameId: frame.id, senderId };
      const encoded = new TextEncoder().encode(encodeFrame(frame));
      const dm = body as {fdm?: number; fdr?: number; id?: string};
      if (communicationQaEnabled && dm.fdm === 1) communicationQa('dm_native_start',dm.id,encoded.length);
      friendWireQa('dm_wire_submit',body,frame.id);
      const message = body as {fdm?: number; fdr?: number; id?: string};
      if ((message.fdm === 1 || message.fdr === 1) && typeof message.id === 'string') {
        p05WireQa('js-message-submit',frame.id,message.id.slice(0,8));
      }
      const links = await UmrahP2PBridge.broadcastPayload('mesh', bytesToBase64(encoded));
      if (communicationQaEnabled) {
        if (dm.fdm === 1 || dm.fdr === 1) communicationQa(dm.fdm === 1 ? 'dm_public' : 'dm_public_ack',dm.id,encoded.length,Math.max(0,links));
      }
      return { links, frameId: frame.id, senderId };
    } catch {
      return null;
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  /** v11.4.2: radio running with no group, only to carry other phones' sealed frames. */
  isRelayOnly(): boolean {
    return isRelayOnlyGroupId(this.group?.groupId);
  }

  /**
   * rm-ie-v1: closes the runtime (or abandons the load in flight) and forgets adverts. Its close() flushes the replay
   * window; ieRetired waits for that, so the next runtime never loads a store that is still being written.
   */
  private retireIe(): void {
    this.ieRunId++;
    const ie = this.ie;
    const starting = this.ieStarting;
    this.engineCaps?.clear();
    this.ie = null;
    this.engineCaps = null;
    this.ieStarting = null;
    this.ieScope = null;
    this.ieLoading = false;
    if (!ie && !starting) return;
    const prev = this.ieRetired;
    this.ieRetired = Promise.all([
      prev,
      starting?.catch(() => undefined), // an abandoned load closes its own runtime before settling
      ie?.close().catch(() => undefined),
    ]).then(() => undefined, () => undefined);
  }

  /** keepIe: start() is restarting the radios and decides about the rm-ie-v1 runtime itself. */
  stop(stopNative = true, keepIe = false) {
    this.startGeneration++;
    clearTimeout(this.outboxWakeTimer);
    this.outboxWakeTimer = undefined;
    this.outboxWake = undefined;
    // Text reliability batch 1: a flush of the retired session must not block the new session's wakes; it ends at its
    // next session check and leaves `flushing` alone (see flushOutbox's finally).
    this.flushing = false;
    this.running = false;
    this.radioLinkCount = 0;
    if (stopNative) {
      // v11.5.0 / v1.1.0: radio off → clear the radar (a peer-name rotation restart keeps it: stop(false)).
      this.peerCache.clear();
      useMeshStore.getState().clearPeers();
    }
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.timers.forEach((t) => clearInterval(t));
    this.timers = [];
    if (this.simInterval) { clearInterval(this.simInterval); this.simInterval = null; }
    for (const entry of this.pendingRelays.values()) clearTimeout(entry.timer);
    this.pendingRelays.clear();
    for (const t of this.deferredUploads.values()) clearTimeout(t);
    this.deferredUploads.clear();
    if (this.dtnScope) void this.dtnStore.saveNow(this.dtnCache, this.dtnScope);
    void UmrahP2PBridge.noteEngineRunning?.(false);
    this.crowdPeers.clear();
    this.awareHeard.clear();
    this.beaconRelayAt.clear();
    this.directBeaconAt.clear();
    this.rosterSyncAt.clear();
    if (!keepIe) this.retireIe();
    this.helloIndex = 0;
    if (this.internetBridge) {
      this.internetBridge.stop();
      this.internetBridge = null;
      useMeshLinkStore.getState().setBridgeStats(null);
    }
    if (stopNative && UmrahP2PBridge.isAvailable()) void UmrahP2PBridge.stopMesh();
  }

  /** B3.3: one battery reading (level and charging) applied to the engine; unchanged readings do nothing. */
  private applyBatteryReading(pct: number, charging: boolean): void {
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return;
    const levelChanged = pct !== this.localBatteryPct;
    const chargingChanged = charging !== this.localCharging;
    this.localBatteryPct = pct;
    this.localCharging = charging;
    this.internetBridge?.setBattery(pct, charging);
    setVolunteerEnvironment({ batteryPct: pct, charging });
    // B3.4 LB: the user's resume below 15 % is remembered until the battery recovers (15 % or charging).
    const resumed = useAppStore.getState().personalLowBatteryResume === true;
    if (resumed && !lowBatteryResumeAfterReading(true, pct, charging)) useAppStore.getState().setPersonalLowBatteryResume(false);
    if (!levelChanged && !chargingChanged) return;
    if (levelChanged) {
      this.callbacks?.onLocalTelemetry({ pressureHpa: this.localPressureHpa, batteryPct: pct });
      if (ekfRadarEngine.shouldTriggerDeadManBattery(pct, this.lastDeadManPct)) {
        this.lastDeadManPct = pct;
        void this.broadcastDeadManAlert();
      }
    }
    this.applyDutyCycle(this.adaptiveMode);
  }

  private evaluateAdaptiveDutyCycle(nowMs: number) {
    const peers = Array.from(this.peerCache.values());
    const allClose = peers.length > 0 && peers.every((p) => p.distanceMeters < 5 && p.alarmState === 'safe');
    const stationary = nowMs - this.lastMotionAtMs > 25_000;
    const adaptive: 'eco_4s' | 'high_alert_1s' = !this.isSosActive && !this.isStillnessAlert && allClose && stationary ? 'eco_4s' : 'high_alert_1s';
    this.applyDutyCycle(adaptive);
  }

  /** v11.2: adaptive choice + the user's max-range preference + battery step-down → one native duty cycle. */
  private applyDutyCycle(adaptive: 'eco_4s' | 'high_alert_1s') {
    this.adaptiveMode = adaptive;
    const nextMode: DutyCycleMode = resolveDutyCycleMode({
      adaptive,
      maxRangeEnabled: this.maxRangeEnabled || this.poweredStation(),
      batteryPct: this.localBatteryPct,
      charging: this.localCharging,
      sosActive: this.anySosActive(),
      batterySaver: this.batterySaver,
      stationary: Date.now() - this.lastMotionAtMs > 60_000,
      groupAlarm: Array.from(this.peerCache.values()).some(
        (p) => p.isSos || p.isStillnessAlert || p.alarmState === 'separated' || p.alarmState === 'signal_lost',
      ),
    });
    if (nextMode !== this.dutyCycleMode) {
      this.dutyCycleMode = nextMode;
      this.callbacks?.onDutyCycleChanged?.(nextMode);
      void UmrahP2PBridge.setDutyCycleMode(nextMode);
    }
  }

  // ------------------------------------------------------------------ sending
  private newMsgId(prefix: string): string {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  private interopHandler: ((body: unknown, now: number) => void) | null = null;

  // ---- 1.4.0 / 11.9.0 (t577u): private friend messages through the internet bridge ---------------------------------
  private friendBridgeKeys = new Map<string, string>();
  private friendBridgeSink: ((body: unknown, senderId: number) => void) | null = null;
  private bridgeOnlineListener: (() => void) | null = null;
  private lastBridgeStatus = 'off';

  setFriendBridgeSink(fn: ((body: unknown, senderId: number) => void) | null): void {
    this.friendBridgeSink = fn;
  }
  setBridgeOnlineListener(fn: (() => void) | null): void {
    this.bridgeOnlineListener = fn;
  }
  /** tag -> pair key for every friend (today + yesterday). The bridge polls these tags. */
  setFriendBridgeTags(entries: ReadonlyArray<{ tag: string; key: string }>): void {
    this.friendBridgeKeys = new Map(entries.map((e) => [e.tag, e.key]));
    this.internetBridge?.setExtraTags(entries.map((e) => e.tag));
  }
  isFriendBridgeUsable(): boolean {
    return this.running && Boolean(this.internetBridge?.isUsable());
  }
  /** Seals `body` (already end-to-end sealed for the friend) under the pair key and offers it to the internet bridge. */
  async sendFriendBridge(body: object, keyB64: string): Promise<boolean> {
    if (!this.running || !this.profile || !this.internetBridge || !this.internetBridge.isUsable()) return false;
    try {
      const now = Date.now();
      const senderId = this.getNearbySenderId(now);
      const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), keyB64, senderId);
      const frame = makeFrame(env.nonceHex, senderId, 'chat', env, 1);
      frame.rt = friendTagFor(keyB64, utcDayIndex(now));
      this.seenFrames.add(frame.id, now);
      const ok = this.internetBridge.offer(frame, 'own');
      if (ok) {
        void this.internetBridge.flush();
        this.internetBridge.pollFriendTagsSoon();
      }
      return ok;
    } catch {
      return false;
    }
  }
  private async processFriendBridge(frame: WireFrame, now: number): Promise<void> {
    const key = frame.rt ? this.friendBridgeKeys.get(frame.rt) : undefined;
    if (!key || this.seenFrames.has(frame.id, now)) return;
    const env = frame.env as SignedMeshEnvelope;
    if (!frameMatchesEnvelope(frame, env)) return;
    if (!(await zeroTrustSecurity.verifySignatureOnly(env, key))) return;
    let body: unknown;
    try { body = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(env, key))); } catch { return; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return;
    this.seenFrames.add(frame.id, now);
    try { this.friendBridgeSink?.(body, env.senderId); } catch { /* malformed body */ }
  }

  /** v11.3.1-interop: receive bodies on channel 'interop' (null = drop them, the default). */
  setInteropHandler(fn: ((body: unknown, now: number) => void) | null): void {
    this.interopHandler = fn;
  }

  /** v11.3.1-interop: flood one foreign-tunnel body to our group (sealed like every other channel). */
  async sendInterop(body: object): Promise<number> {
    return this.transmit('interop', body as Body);
  }

  /** Seals a body and floods it once as a wire-v2 frame. Returns the number of phone links it was handed to. */
  private async transmit(ch: MeshChannel, body: Body, internetAckIds?: string[], fence?: () => boolean): Promise<number> {
    this.lastRadioTrafficAt = Date.now();
    if (!this.group || !this.profile || this.isRelayOnly()) return 0;
    const group = this.group, profile = this.profile;
    // A5 r6 final correction (strict group-membership verification): a restored group without authenticated evidence
    // sends only hello / ack (so the evidence can reach this phone) and independent SOS.
    if (restoredGroupBlocks(group.groupId, ch)) return 0;
    if (addressedContentChannels.has(ch) && !canSendGroupAudience(body, group.groupId)) return 0;
    const privateBody = addressedContentChannels.has(ch) && isGroupAudienceEnvelope(body, group.groupId) ? body : null;
    const recipientKey = privateBody ? this.privateGroupPeerKey(privateBody.to) : undefined;
    let guardian = false;
    if (privateBody) {
      const plaintext = recipientKey && directKeys.open(privateBody.e2e, profile.memberId, privateBody.to, recipientKey);
      const expected = { group: group.groupId, id: privateBody.id, from: profile.memberId, to: privateBody.to,
        kind: ch === 'media_hd' ? 'hd' as const : ch as AudienceKind };
      const content = plaintext && openAudiencePlaintext(plaintext, expected);
      if (!content) return 0;
      guardian = 'guardianPacket' in content;
      if (guardian && !(ch === 'sos' ? GUARDIAN_MANUAL_EMERGENCY_ENABLED :
        GUARDIAN_STATUS_V1_ENABLED || GUARDIAN_MANUAL_EMERGENCY_ENABLED)) return 0;
    }
    try {
      // Review C01: channel + initial hop budget are sealed inside the MAC-covered body (older phones ignore `_wb`).
      const sealedBody = { ...body, [WIRE_BINDING_KEY]: wireBindingFor(ch) };
      const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(sealedBody)), group.groupKeyBase64, profile.memberId);
      if (this.group?.groupId !== group.groupId || this.group.groupKeyBase64 !== group.groupKeyBase64 || this.profile?.memberId !== profile.memberId) return 0;
      if (privateBody && this.privateGroupPeerKey(privateBody.to) !== recipientKey) return 0;
      if (ch === 'sos' && useMeshLinkStore.getState().mySos?.id !== body.id &&
          !guardian) return 0;
      // A5 r6 correction: an authority fence (own roster action) withdrawn while sealing: nothing reaches transport.
      if (fence && !fence()) return 0;
      const frame = makeFrame(env.nonceHex, profile.memberId, ch, env);
      const directOnly = ch === 'media_hd' || ch === 'hist_sync';
      if (!directOnly) {
        const rt = this.internetBridge?.currentOwnTag();
        if (rt) frame.rt = rt;
      }
      this.seenFrames.add(frame.id, Date.now());
      this.rememberForCatchup(frame, body, Date.now());
      if (directOnly) {
        if (!UmrahP2PBridge.isAvailable()) return 0;
        return await UmrahP2PBridge.broadcastPayload('mesh', bytesToBase64(new TextEncoder().encode(encodeFrame(frame))));
      }
      // Review t386u: automatic route selection through LinkRouter (radio mesh + own internet bridge, fan-out).
      if (internetAckIds) this.frameAckIds.set(frame.id, internetAckIds);
      // B3.4 task D: known before the offer, so an upload confirmed while the radio send is still running is not lost.
      if (typeof body.id === 'string') this.frameMsgIds.set(frame.id, body.id);
      let outcome: Awaited<ReturnType<LiveRouter['route']>>;
      try {
        outcome = await this.liveRouter.route(frame, ch === 'sos' || ch === 'sos_cancel');
      } finally {
        this.frameAckIds.delete(frame.id);
        this.frameMsgIds.delete(frame.id);
      }
      // B3.4 task D (cross-app route line): 'internet' is recorded when the bridge confirms the upload
      // (noteInternetUploaded), not when it queued the frame (the Worker may be unreachable).
      if (typeof body.id === 'string') useMeshLinkStore.getState().noteRoutes(body.id, outcome.routes.filter((r) => r !== 'internet'), Date.now());
      return outcome.meshLinks;
    } catch {
      return 0;
    }
  }

  /**
   * Broadcasts signed Ed25519 `RosterEvent` items over the `ch: 'roster'` mesh channel
   * and persists the local roster log for `gid`.
   */
  async broadcastRosterEvents(gid: string, events: RosterEvent[], fence?: () => boolean): Promise<number> {
    if (!gid || events.length === 0) return 0;
    // A5 r6 correction (Codex SIGN-01 / SIGN-03 / SIGN-05): an own roster action passes the authority fence it took when
    // it obtained its signer (identityAuthorityFence). A restore reserved, run or recovered since then withdraws it:
    // nothing is persisted (durable mutation) and nothing is handed to transport, checked before the roster log write,
    // after it, and again inside transmit right before the radio / internet handoff. The caller is told
    // (ROSTER_SIGNER_STALE) so it never reports the action as done. Historical replay of the already-admitted log (no
    // fence, sync replay) is unchanged.
    const stale = () => new Error('ROSTER_SIGNER_STALE: identity authority withdrawn before the roster broadcast');
    if (fence && !fence()) throw stale();
    await persistRosterLog(gid);
    if (fence && !fence()) throw stale();
    return this.transmit('roster', { gid, events }, undefined, fence);
  }

  private handlePendingRelayDuplicate(frameId: string, incomingTtl: number) {
    const pending = this.pendingRelays.get(frameId);
    if (!pending) return;
    // Only copies from another neighbour that ALREADY decremented TTL suppress our relay (ignore multi-radio echoes of the same hop).
    if (incomingTtl < pending.sourceTtl) {
      pending.copies += 1;
      if (pending.copies >= pending.cancelThreshold) {
        clearTimeout(pending.timer);
        this.pendingRelays.delete(frameId);
      }
    }
  }

  private scheduleRelay(frame: WireFrame, sourceTtl: number, isForeign: boolean, opts?: RelayOpts) {
    if (!this.running) return;
    // B3.3 item 12: an 'interop' frame carries strangers' public BitChat packets (third-party carriage): passing it on
    // obeys consent, Stop All and the battery minimum (radio carriage is gated, not counted against the data allowance).
    if (!thirdPartyRadioCarriageAllowed(frame.ch)) return;
    // B3.4 (owner decision 2026-12-03): passing anyone else's frame on is volunteer forwarding under its control
    // (Offline group relay, Offline community relay, Emergency relay) and the one ledger gate. Radio only: not counted.
    if (!this.radioCarryAllowed(frame, isForeign, opts)) return;
    const now = Date.now();
    const eligible = isForeign
      ? shouldRelayForeignChannel(frame.ch, {
          communityRelayEnabled: this.communityRelayEnabled || isSosChannel(frame.ch),
          batteryPct: this.localBatteryPct,
          charging: this.localCharging,
        })
      : shouldRelayChannel(frame.ch, {
          batteryPct: this.localBatteryPct,
          charging: this.localCharging,
          sosActive: this.anySosActive(),
        });
    if (!eligible) return;

    // B3.3 item 11: another group's SOS label is not authenticated; it gets the SOS relay lane only when the foreign SOS
    // limiter admitted it at receipt (opts.sosPriority). Own-group SOS is authenticated by the group key.
    const isSos = (frame.ch === 'sos' || frame.ch === 'sos_cancel') && (!isForeign || opts?.sosPriority === true);
    // Range: adaptive multi-hop — dense crowds relay copies from far neighbours sooner, from very close ones later.
    const ingressRssi = opts?.ingress ? this.peerScores.get(opts.ingress)?.rssi : null;
    const plan = adaptRelayPlan(
      computeCrowdRelayPlan({
        ch: frame.ch,
        isForeign,
        neighbourCount: this.crowdPeers.count(now),
        connectedLinks: this.radioLinkCount,
      }),
      ingressRssi,
      isSos,
    );
    if (plan.probability < 1 && Math.random() > plan.probability) return;

    const delayMs = plan.maxDelayMs <= 0 ? 0 : Math.round(plan.minDelayMs + Math.random() * (plan.maxDelayMs - plan.minDelayMs));
    if (delayMs <= 0) {
      void this.relay(frame, isForeign, opts);
      return;
    }
    if (this.pendingRelays.has(frame.id)) return;
    // Review C04: hard cap 300 with 60 reserved SOS slots; SOS may displace non-SOS but never exceeds the cap.
    let sosCount = 0;
    for (const v of this.pendingRelays.values()) if (v.isSos) sosCount++;
    const admit = admitPendingRelay(this.pendingRelays.size, sosCount, isSos);
    if (admit === 'reject') return;
    if (admit === 'evict_non_sos') {
      for (const [k, v] of this.pendingRelays.entries()) {
        if (!v.isSos) { clearTimeout(v.timer); this.pendingRelays.delete(k); break; }
      }
    }
    const timer = setTimeout(() => {
      this.pendingRelays.delete(frame.id);
      if (this.running) void this.relay(frame, isForeign, opts);
    }, delayMs);
    this.pendingRelays.set(frame.id, {
      timer,
      sourceTtl,
      copies: 0,
      cancelThreshold: plan.cancelAfterRelayCopies,
      isForeign,
      isSos,
      ingress: opts?.ingress,
      ch: frame.ch,
      emergency: opts?.emergency === true,
    });
  }

  private async relay(frame: WireFrame, isForeign = false, opts?: RelayOpts): Promise<void> {
    const now = Date.now();
    if (!thirdPartyRadioCarriageAllowed(frame.ch)) return;
    // B3.4: asked again when a delayed relay fires (Stop All, a withdrawal, a control switched off or the battery
    // minimum meanwhile stop it).
    if (!this.radioCarryAllowed(frame, isForeign, opts)) return;
    if (isForeign) {
      if (!shouldRelayForeignChannel(frame.ch, {
        communityRelayEnabled: this.communityRelayEnabled || isSosChannel(frame.ch),
        batteryPct: this.localBatteryPct,
        charging: this.localCharging,
      })) return;
      // Review C03: an admitted frame was charged ONCE at admission (with its real neighbour); never charge twice.
      if (!opts?.admitted && !this.foreignRelayBudget.allow(frame.ch, frame.o, estimateWireFrameBytes(frame), now, { neighbourId: opts?.ingress ?? 'relay', groupHash: frame.rt })) return;
    } else {
      const ctx = { batteryPct: this.localBatteryPct, charging: this.localCharging, sosActive: this.anySosActive() };
      if (!shouldRelayChannel(frame.ch, ctx)) return;
      if (!this.relayBudget.allow(frame.ch, now)) return;
    }
    const courier = frame.ch === 'friend_carry';
    if (courier && (!this.courierCanForward() || this.courierInFlight.has(frame.id) || this.dtnCache.copiesLeft(frame.id) === 0 || !isFriendCarryFresh((frame.env as SignedMeshEnvelope).timestampMs, now))) return;
    if (courier && consentMeshRelayEnabled) {
      const scope = opts?.scopedCourier;
      if (!scope) return;
      this.courierInFlight.add(frame.id);
      try {
        const { token, binding } = scope.egress;
        const allowed = () => {
          const current = this.publicChannel?.verifiedRelayEgress?.(scope.destinationKey);
          return this.courierCanForward() && this.hasLiveNearbyToken(scope.ingressToken) &&
            token !== scope.ingressToken && this.hasLiveNearbyToken(token) &&
            current?.token === token && current.binding === binding &&
            relayConsentCurrent(scope.grant, this.localBatteryPct) &&
            isFriendCarryFresh((frame.env as SignedMeshEnvelope).timestampMs, Date.now());
        };
        if (!allowed() || await this.getNearbyBinding(token) !== binding || !allowed()) {
          communicationQa('dm_relay_binding',frame.id,0,2);
          return;
        }
        const data = new TextEncoder().encode(encodeFrame(frame));
        if (!await spendRelayConsent(scope.grant, data.length, allowed) ||
            await this.getNearbyBinding(token) !== binding || !allowed()) {
          communicationQa('dm_relay_binding',frame.id,0,3);
          return;
        }
        // Native rechecks the same binding on its connection-owning looper.
        const handed = await UmrahP2PBridge.sendNearbyTokenBytes(token, binding, bytesToBase64(data));
        communicationQa('dm_relay_binding',frame.id,data.length,handed === 1 ? 4 : 5);
        if (handed === 1) useMeshLinkStore.getState().incrementForeignRelayed();
      } catch { /* native handoff is not a custody or delivery receipt */ }
      finally { this.courierInFlight.delete(frame.id); }
      return;
    }
    if (courier) this.courierInFlight.add(frame.id);
    try {
      const links = await UmrahP2PBridge.broadcastPayload('mesh', bytesToBase64(new TextEncoder().encode(encodeFrame(frame))));
      if (links > 0) {
        this.dtnCache.markFlushed(frame.id, now);
        if (isForeign) useMeshLinkStore.getState().incrementForeignRelayed();
      }
    } catch {
      /* relay is best effort */
    } finally { if (courier) this.courierInFlight.delete(frame.id); }
  }

  /**
   * Reliable send: queued in the persistent outbox, sent now, retried every 15 s (SOS: 10 s) until every
   * known member ACKs or it expires. Returns links reached by the first attempt (0 = no phone in range yet).
   */
  private async sendReliable(
    ch: MeshChannel,
    body: Body & { id: string },
    to?: number,
    prot?: ProtectedSend,
  ): Promise<number> {
    // Relay-only radio (no group): nothing of ours is queued, so it can never leak into a group joined later.
    if (this.isRelayOnly()) return 0;
    // A5 r6 final correction (strict group-membership verification): nothing but SOS is queued for a restored group that
    // has no authenticated evidence yet.
    if (restoredGroupBlocks(this.group?.groupId, ch)) return 0;
    // A5 r6 final correction (item 1, AUTH-02/03): queue insertion of a protected operation is a linearization point: the
    // authority it was signed under must still be open (no restore reserved, run or recovered since).
    if (prot && !prot.fence()) return 0;
    const now = Date.now();
    const selfId = this.profile?.memberId ?? 0;
    const store = useMeshLinkStore.getState();
    const inRange = membersInRange(store.members, now, selfId).map((m) => m.memberId);
    // Members known but out of range are expected too (store-and-forward when they come back).
    const known = Object.values(store.members).filter((m) => m.memberId !== selfId && now - m.lastHeardMs < 2 * 60 * 60 * 1000).map((m) => m.memberId);
    // v10.2: a private message waits only for its one recipient.
    const queued = makeOutboxItem(body.id, ch, JSON.stringify(body), recipientsFor(to, [...inRange, ...known], selfId), now);
    store.enqueueOutbox(prot ? { ...queued, protectedOp: prot.op, auth: prot.auth } : queued);
    // The final transport handoff of a protected item re-checks its signer + generation tag and the authority.
    const fence = prot ? () => prot.fence() && protectedItemVerdict({ auth: prot.auth }) === 'current' : undefined;
    const links = await this.transmit(ch, body, undefined, fence);
    useMeshLinkStore.getState().markOutboxSent(body.id, Date.now(), links);
    return links;
  }

  /** B3.4 task D: an own frame was queued for the internet; its message is marked 'internet' once it is uploaded. */
  private rememberInternetRoute(frameId: string, msgId: string): void {
    this.internetRouteFor.delete(frameId);
    this.internetRouteFor.set(frameId, msgId);
    while (this.internetRouteFor.size > 1000) {
      const oldest = this.internetRouteFor.keys().next().value;
      if (oldest === undefined) break;
      this.internetRouteFor.delete(oldest);
    }
  }

  /** B3.4 task D: the bridge confirmed these own frames as uploaded: their messages travelled over the internet. */
  private noteInternetUploaded(frameIds: readonly string[]): void {
    const now = Date.now();
    for (const id of frameIds) {
      const msgId = this.internetRouteFor.get(id);
      if (msgId === undefined) continue;
      this.internetRouteFor.delete(id);
      useMeshLinkStore.getState().noteRoutes(msgId, ['internet'], now);
    }
  }

  private armOutboxWake(): void {
    const wake = this.outboxWake;
    if (!wake || this.flushing || this.outboxWakeTimer !== undefined) return;
    this.outboxWakeTimer = setTimeout(() => {
      this.outboxWakeTimer = undefined;
      if (this.outboxWake !== wake) {
        this.armOutboxWake();
        return;
      }
      this.outboxWake = undefined;
      if (this.startGeneration === wake.generation && this.group?.groupId === wake.groupId &&
          this.group.groupKeyBase64 === wake.groupKey) void this.flushOutbox(true);
    }, Math.max(0,2_000 - (Date.now() - this.lastFlushMs),(wake.notBefore ?? 0) - Date.now()));
  }

  /** Retries everything due. `force` = a new link appeared. */
  async flushOutbox(force: boolean): Promise<void> {
    if (!this.running || this.isRelayOnly()) return;
    const now = Date.now();
    if (force && (this.flushing || now - this.lastFlushMs < 2_000)) {
      if (this.group) {
        this.outboxWake = {generation:this.startGeneration,groupId:this.group.groupId,groupKey:this.group.groupKeyBase64};
        this.armOutboxWake();
      }
      return;
    }
    if (this.flushing) return;
    if (force) {
      clearTimeout(this.outboxWakeTimer);
      this.outboxWakeTimer = undefined;
      this.outboxWake = undefined;
    }
    this.flushing = true;
    this.lastFlushMs = now;
    // Stage 1 round 2: the snapshot below belongs to this group. Each transmit awaits, and a group switch (start(G2))
    // meanwhile used to seal the rest of G1's items with G2's key and send them to G2 members.
    const flushGroup = this.group;
    const flushGeneration = this.startGeneration;
    let heldUntil = 0;
    const sameSession = () =>
      this.running && this.startGeneration === flushGeneration && !!this.group && !!flushGroup && this.group.groupId === flushGroup.groupId && this.group.groupKeyBase64 === flushGroup.groupKeyBase64;
    try {
      const store = useMeshLinkStore.getState();
      // A5 r6 final correction (item 1, AUTH-03): protected items are checked against the active signer and the durable
      // authorization generation at dequeue (before expiry pruning) and again right before the transport handoff.
      if (store.outbox.some((i) => protectedOutboxKind(i) !== null)) {
        await loadAuthorizationGeneration();
        if (!sameSession()) return;
      }
      quarantineSupersededOutbox(now);
      useMeshLinkStore.getState().pruneOutbox(now);
      const queued = useMeshLinkStore.getState().outbox;
      const due = dueItems(queued, now, force);
      if (force) heldUntil = forceHeldUntil(queued, due, now);
      for (const item of due) {
        if (!sameSession()) break;
        const prot = protectedOutboxKind(item) !== null;
        // 'unknown' (a restore running, signer not loaded, store locked): kept queued, not sent now.
        if (prot && protectedItemVerdict(item) !== 'current') continue;
        if (restoredGroupBlocks(flushGroup?.groupId, item.ch)) continue;
        let body: Body;
        try {
          body = JSON.parse(item.body) as Body;
        } catch {
          useMeshLinkStore.getState().removeOutbox(item.msgId);
          continue;
        }
        if (item.guardian && (!await this.guardian.retryAllowed(item) || !sameSession())) continue;
        if (prot && protectedItemVerdict(item) !== 'current') continue;
        if (item.ch === 'sos' && !item.guardian) {
          // Every repeat carries fresh battery and the next sequence number.
          const mySos = useMeshLinkStore.getState().mySos;
          if (!mySos || mySos.id !== item.msgId) {
            useMeshLinkStore.getState().removeOutbox(item.msgId);
            continue;
          }
          const seq = mySos.seq + 1;
          useMeshLinkStore.getState().setMySos({ ...mySos, seq });
          body = { ...body, seq, battery: this.localBatteryPct };
        }
        const fence = prot ? () => protectedItemVerdict(item) === 'current' : undefined;
        const links = await this.transmit(item.ch, body, undefined, fence);
        if (!sameSession()) break;
        useMeshLinkStore.getState().markOutboxSent(item.msgId, Date.now(), links);
      }
      // DTN carry is flushed when a new peer link opens, not on every outbox tick.
    } finally {
      // A flush of a retired session (stop() since) no longer owns `flushing`: the new session may be flushing now.
      if (this.startGeneration === flushGeneration) {
        this.flushing = false;
        // Text reliability batch 1: a text whose last attempt was <2 s ago was skipped by this forced flush; wake again
        // when it is due instead of leaving it to the 15 s+ retry interval (forced flushes stay ≥2 s apart).
        if (heldUntil && !this.outboxWake && sameSession() && this.group) {
          this.outboxWake = {generation:this.startGeneration,groupId:this.group.groupId,groupKey:this.group.groupKeyBase64,notBefore:heldUntil};
        }
        if (this.outboxWake) this.armOutboxWake();
      }
    }
  }

  /**
   * Flush due DTN carry frames. Never inspects or decrypts frame.env.
   * Review H10: when a phone just connected, hand it exactly the frames it has not had from us (targeted send), and
   * fall back to a broadcast only on older native builds. Review H04: own-group carry obeys battery + relay budget too.
   * Range: Spray-and-Wait — each hand-off spends one copy; spent frames only wait (see DtnRelayCache).
   */
  private async flushDtnRelay(peerId?: string): Promise<void> {
    if (!this.running || !UmrahP2PBridge.isAvailable()) return;
    if (this.dtnFlushRunning) {
      if (peerId && this.dtnPendingPeers.size < 16) this.dtnPendingPeers.add(peerId);
      return;
    }
    if (peerId) this.dtnPendingPeers.delete(peerId);
    this.dtnFlushRunning = true;
    const scope = this.dtnScope;
    try {
      const now = Date.now();
      const due = this.dtnCache.due(now, 12, peerId ?? null);
      for (const item of due) {
        if (!this.running || scope !== this.dtnScope) break;
        // M3 (RoamMesh parity): recheck after every await; the item may have been dropped, replaced or spent meanwhile.
        if (!this.dtnCache.canFlush(item.frame, Date.now(), peerId)) continue;
        // B3.2: handing on other groups' frames (community relay, courier) is volunteer carriage over the radio.
        // B3.4: so is handing on other members' own-group frames (Offline group relay) and anyone's SOS (Emergency
        // relay). Review: a foreign SOS label counts as admitted only with the limiter's verdict stored at receipt;
        // beyond the limiter it needs Offline community relay too, also later.
        if (!this.radioCarryAllowed(item.frame, item.isForeign, { sosPriority: item.sosAdmitted === true, emergency: item.emergency })) continue;
        const courier = item.frame.ch === 'friend_carry';
        if (courier && consentMeshRelayEnabled) continue;
        if (courier && (!this.courierCanForward() || this.courierInFlight.has(item.frame.id) || (this.dtnCache.copiesLeft(item.frame.id) ?? 0) <= 0 || !isFriendCarryFresh((item.frame.env as SignedMeshEnvelope).timestampMs, Date.now()))) continue;
        if (item.isForeign) {
          if (!shouldRelayForeignChannel(item.frame.ch, {
            communityRelayEnabled: this.communityRelayEnabled || isSosChannel(item.frame.ch),
            batteryPct: this.localBatteryPct,
            charging: this.localCharging,
          })) continue;
          if (!this.foreignRelayBudget.allow(
            item.frame.ch,
            item.frame.o,
            estimateWireFrameBytes(item.frame),
            now,
            { neighbourId: item.ingressPeer ?? 'flush', groupHash: courier ? 'friend-carry-v1' : item.frame.rt },
          )) continue;
        } else {
          if (!thirdPartyRadioCarriageAllowed(item.frame.ch)) continue;
          if (!shouldRelayChannel(item.frame.ch, { batteryPct: this.localBatteryPct, charging: this.localCharging, sosActive: this.anySosActive() })) continue;
          if (!this.relayBudget.allow(item.frame.ch, now)) continue;
        }
        if (courier) this.courierInFlight.add(item.frame.id);
        try {
          const data = bytesToBase64(new TextEncoder().encode(encodeFrame(item.frame)));
          let links = peerId ? ((await UmrahP2PBridge.sendPayloadTo?.(peerId, 'mesh', data)) ?? 0) : 0;
          const targeted = links > 0;
          if (!targeted && (!courier || !peerId || !UmrahP2PBridge.sendPayloadTo)) links = await UmrahP2PBridge.broadcastPayload('mesh', data);
          if (links > 0) {
            if (scope === this.dtnScope && this.dtnCache.canFlush(item.frame, Date.now(), peerId))
              this.dtnCache.markFlushed(item.frame.id, Date.now(), targeted ? peerId : null);
            if (targeted && peerId) this.peerScores.noteHanded(peerId, now);
            if (item.isForeign) useMeshLinkStore.getState().incrementForeignRelayed();
          }
        } catch {
          break;
        } finally { if (courier) this.courierInFlight.delete(item.frame.id); }
      }
    } finally {
      this.dtnFlushRunning = false;
      const next = this.dtnPendingPeers.values().next().value;
      if (next && this.running) {
        this.dtnPendingPeers.delete(next);
        void this.flushDtnRelay(next);
      } else if (!this.running) this.dtnPendingPeers.clear();
    }
  }

  /** Range: gateway election — upload frames relayed for others once per crowd, not once per phone with data. */
  private offerRelayedToInternet(frame: WireFrame, source: 'own' | 'foreign', peerId: string | undefined, isSos: boolean, now: number, logicalId?: string, emergency = false): void {
    const bridge = this.internetBridge;
    if (!bridge || !this.profile) return;
    // B3.2: carrying another member's frame to the internet is volunteer forwarding; the bridge also asks the ledger
    // (consent, Stop All, battery, allowance) and records the bytes. B3.4: Internet gateway for members' and (with
    // Offline community relay) other groups' frames; Emergency relay for anyone else's SOS.
    // B3.4 review: a member's SOS / stillness beacon (emergency location) also needs Emergency relay.
    const allowed = () => carryAllowed({ source, ch: frame.ch, sosAdmitted: isSos, path: 'internet' }) && (!emergency || relayControlAllowed('emergencyRelay'));
    if (!allowed()) return;
    // B3.3 (retry amplification): a sender's retry of a message already uploaded in this window is not uploaded (or
    // counted) again. Marked only when the bridge accepted the frame.
    // B3.4 task A: the mark names the queued frame and lapses when the bridge dropped it without upload.
    const origin = frame.o;
    const holds = (id: string) => Boolean(this.internetBridge?.holdsFrame(id));
    if (this.uplinkDedupe.seen(frame.ch, origin, logicalId, now, holds)) return;
    const offerOpts = { neighbourId: peerId, relayed: source === 'own' };
    const offer = (b: InternetBridge, at: number) => {
      if (this.uplinkDedupe.seen(frame.ch, origin, logicalId, at, holds)) return;
      if (b.offer(frame, source, offerOpts)) this.uplinkDedupe.mark(frame.ch, origin, logicalId, at, frame.id);
    };
    if (!bridge.isUsable()) {
      // Offline: queue it (this phone carries it to the internet later — a data mule).
      offer(bridge, now);
      return;
    }
    if (this.gateways.shouldUploadRelayed(this.profile.memberId, true, isSos, now)) {
      offer(bridge, now);
      return;
    }
    // Not the elected gateway: upload only if the frame has not come back from the internet within 20 s.
    if (this.deferredUploads.has(frame.id) || this.deferredUploads.size >= 200) return;
    const timer = setTimeout(() => {
      this.deferredUploads.delete(frame.id);
      const b = this.internetBridge;
      if (b && this.running && allowed()) offer(b, Date.now());
    }, 20_000);
    this.deferredUploads.set(frame.id, timer);
  }

  private cancelDeferredUpload(id: string): void {
    const t = this.deferredUploads.get(id);
    if (t) {
      clearTimeout(t);
      this.deferredUploads.delete(id);
    }
  }

  private rememberForCatchup(frame: WireFrame, body: Body, now: number): void {
    if (body.to !== undefined || frame.ch === 'hist_sync' || frame.ch === 'media_hd' || frame.ch === 'chat_ctrl') return;
    const id = typeof body.id === 'string' ? body.id : '';
    if (!id) return;
    const quality = typeof body.mediaQuality === 'string' ? body.mediaQuality : undefined;
    let bytes = 0;
    if (typeof body.jpg === 'string') bytes = body.jpg.length;
    else if (typeof body.opusBase64 === 'string') bytes = body.opusBase64.length;
    else if (typeof body.smazB64 === 'string') {
      // rm-ie-v1: count the sidecar too, or the 80,000-byte history reply cap undercounts.
      const ieW = (body[IE_BODY_KEY_LITERAL] as { w?: unknown } | undefined)?.w;
      bytes = body.smazB64.length + (typeof ieW === 'string' ? ieW.length + 64 : 0);
    } else bytes = estimateWireFrameBytes(frame);
    const ts = typeof body.ts === 'number' && Number.isFinite(body.ts) ? body.ts : now;
    this.historyCache.add(frame, id, now, { bytes, mediaQuality: quality, ts });
  }

  /** Receiver side of "Delete for everyone": sender rule, or a verified admin signature (forged deletes are dropped). */
  private async applyIncomingDelete(
    ctrl: { id: string; tid: string; at: number; gid?: string; apk?: string; asig?: string },
    from: number, orig: MeshMessage | undefined, to: number | undefined, selfId: number, now: number,
  ): Promise<void> {
    const group = this.group;
    const groupId = group?.groupId;
    const generation = this.startGeneration;
    const authority = identityAuthorityFence();
    const canProceed = () => authority() && !restoredGroupBlocks(groupId, 'chat_ctrl') &&
      this.running && this.group === group && this.startGeneration === generation && this.profile?.memberId === selfId;
    const st = useMeshStore.getState();
    if (!groupId || !canProceed() || (orig && orig.groupId !== groupId) || (ctrl.gid && ctrl.gid !== groupId)) return;
    const grp = st.groups.find((g) => g.groupId === groupId);
    const adminOk = isVerifiedIncomingAdminDelete(ctrl, from, grp, useMeshLinkStore.getState().members[from]?.rpk) &&
      rosterAllowsGroupDelete(groupId, ctrl.apk);
    if ((ctrl.gid || ctrl.apk || ctrl.asig) && !adminOk) return;
    const claim = { groupId, targetId: ctrl.tid, commandId: ctrl.id, by: from, at: ctrl.at, to };
    // A committed duplicate is read-only. A matching in-memory record with no durable copy is retried.
    if (!hasAppliedMeshDelete(claim, now) || !await hasDurableMeshDelete(claim, Date.now())) {
      if (!canProceed() || (adminOk && !rosterAllowsGroupDelete(groupId, ctrl.apk))) return;
      const res = useMeshStore.getState().deleteMessageForEveryone(ctrl.tid, from, ctrl.at, {
        adminVerified: adminOk, adminKey: ctrl.apk, groupId, commandId: ctrl.id, to,
      });
      if (res !== 'applied' || !await hasDurableMeshDelete(claim, Date.now())) return;
    }
    if (!canProceed() || (adminOk && !rosterAllowsGroupDelete(groupId, ctrl.apk))) return;
    if (orig) for (const u of [orig.opusUri, orig.imageUri, orig.voiceUri]) if (u) void mediaStore.remove(u);
    this.purgeDeletedMessage(ctrl.tid);
    if (!shouldAckMessage(from, to, selfId) || !this.ackLimiter.shouldAck(ctrl.id, now)) return;
    if (to !== undefined) {
      const ack = this.buildChatBody(this.newMsgId('ack'), { audienceAck: ctrl.id }, from, 'chat_ctrl');
      if (ack) await this.transmit('chat_ctrl', ack.body);
    } else {
      // This legacy ACK is a retry-stop hint. The shared group key cannot prove which member sent it.
      await this.sendAck([ctrl.id]);
    }
  }

  private purgeDeletedMessage(tid: string): void {
    this.dtnCache.removeByBodyId(tid);
    this.historyCache.remove(tid);
  }

  /** Offer recent own-group message IDs when a group member comes back in range. */
  private async offerGroupHistory(): Promise<void> {
    if (!this.running || !this.profile || this.isRelayOnly()) return;
    const now = Date.now();
    if (!canSendOffer(this.lastHistOfferMs, now)) return;
    // B3.4: other members' frames are offered (and served) only under Offline group relay; this phone's own always.
    const ids = this.historyCache.recentIds(now).filter((id) => {
      const f = this.historyCache.get(id);
      return f !== undefined && this.mayServeOwnGroupFrame(f);
    });
    if (ids.length === 0) return;
    this.lastHistOfferMs = now;
    await this.transmit('hist_sync', { k: 'offer', ids, at: now });
  }

  private async respondHistWant(ids: string[], now: number): Promise<void> {
    if (!this.running || !UmrahP2PBridge.isAvailable()) return;
    // B3.4: serving another member's frame is Offline group relay (Emergency relay for an SOS); this phone's own always.
    const servable = ids.filter((id) => {
      const f = this.historyCache.get(id);
      return f !== undefined && this.mayServeOwnGroupFrame(f);
    });
    if (servable.length === 0) return;
    const granted = this.histReplyBudget.allow(servable.length, now);
    if (granted <= 0) return;
    const frames = this.historyCache.take(servable, granted, HISTORY_MAX_REPLY_BYTES, now);
    for (const frame of frames) {
      try {
        await UmrahP2PBridge.broadcastPayload('mesh', bytesToBase64(new TextEncoder().encode(encodeFrame(frame))));
      } catch {
        break;
      }
    }
  }

  private async sendHello(): Promise<void> {
    if (!this.running || !this.profile || this.isRelayOnly()) return;
    const signer = getCachedRosterSigner() ?? (await ensureRosterIdentity().catch(() => null));
    const gid = this.group?.groupId;
    const rver = gid ? (rosterSyncBridge.getRosterState(gid)?.ver ?? 0) : 0;
    await this.transmit('hello', {
      name: this.profile.displayName,
      role: this.profile.role,
      batt: this.localBatteryPct,
      gate: this.lastGateId,
      sos: this.isSosActive,
      pk: directKeys.publicKey() ?? undefined,
      rpk: signer?.publicKeyHex,
      rver,
      av: useAvatarStore.getState().mine?.h ?? '',
      online: onlineFlagFor(useAppStore.getState().visibility, useAppStore.getState().privacyOnlineStatus !== false),
      // v11.2.0 (optional fields, ignored by v11.1): opt-in phone for "Call" and how we joined this group.
      ph: helloPhoneField(this.profile.phone, this.profile.sharePhone),
      med: helloMedicalField(this.profile),
      jm: this.group?.joinMethod,
      jat: this.group?.joinedAtMs,
      // Range: gateway election (older phones ignore it).
      gw: this.gatewayCapable() ? 1 : 0,
      // rm-ie-v1: `ief: 1` on hellos 0, 1, 2 and every 15th, only with a runtime whose checks all passed (H1: this
      // phone opens `_ie`; it never sends one).
      ...this.ieHelloFields(),
    });
  }

  private ieHelloFields(): { ief?: 1 } {
    const i = this.helloIndex++;
    try {
      return this.ie?.helloFields(i) ?? {};
    } catch {
      return {};
    }
  }

  /** rm-ie-v1 counters for the QA self-test screen; null without a runtime. */
  engineCounters(): Readonly<Record<string, number>> | null {
    return this.ie?.counters() ?? null;
  }

  /**
   * G-R1 (matches the private lane's receipt): ACK a received group text only once it is in the store and the persisted
   * snapshot read back from storage holds it. A failed write is retried once from the in-memory snapshot when the sender
   * retries, never confirmed early. The AckLimiter (3 s per id) still applies, after the durability check.
   */
  private async ackStoredText(msgId: string, emitAck: (sent: (links: number | undefined) => void) => void): Promise<void> {
    const group = this.group?.groupId;
    if (!this.storedForAck.has(msgId, Date.now())) {
      if (!useMeshStore.getState().messages.some(m => m.id === msgId)) return;
      let durable = await hasDurableMeshMessage(msgId);
      if (!durable && useMeshStore.getState().messages.some(m => m.id === msgId)) {
        useMeshStore.setState(state => state); // rewrite the current snapshot (the earlier write may have failed)
        durable = await hasDurableMeshMessage(msgId);
      }
      if (!durable) return;
      this.storedForAck.add(msgId, Date.now());
    }
    // The session may have moved to another group while storage was read.
    if (!this.running || this.group?.groupId !== group) return;
    const stampedAt = Date.now();
    if (!this.ackLimiter.shouldAck(msgId, stampedAt)) return;
    emitAck(this.ackOutcome(msgId, stampedAt));
  }

  /**
   * Gate M1 (group, C4-G1): only an ACK handed to at least one link holds the 3 s AckLimiter slot. An ACK that reached
   * no link (or failed) gives the slot back, so the sender's retry after the link returns is answered at once. An ACK
   * that did reach a link keeps the slot: repeated copies are still answered at most once per 3 s (no ACK storm).
   */
  private ackOutcome(msgId: string, stampedAt: number): (links: number | undefined) => void {
    return links => { if (links === 0) this.ackLimiter.release(msgId, stampedAt); };
  }

  /**
   * Stage 1 (group confirmation, owner directive 2026-12-07): ACK a durable group operation (edit, delete for everyone,
   * reaction, voice caption, location anchor, Hajj sync, rich control) only once it was authenticated, authorised,
   * applied, and its effect read back from the encrypted snapshot. A failed read-back rewrites the in-memory snapshot
   * once and checks again. If it still fails there is no ACK and the operation is kept, so the sender's next legitimate
   * resend repeats the rewrite and read-back without applying the operation twice. The AckLimiter still applies after
   * the check, as for a group text (ackStoredText).
   */
  private async ackDurable(msgId: string, op: DurableOp, emitAck: (sent: (links: number | undefined) => void) => void): Promise<void> {
    const group = this.group?.groupId;
    if (!this.storedForAck.has(msgId, Date.now())) {
      let durable = await op.check();
      if (!durable) {
        op.rewrite();
        durable = await op.check();
      }
      if (!durable) {
        this.pendingDurable.delete(msgId);
        this.pendingDurable.set(msgId, op);
        while (this.pendingDurable.size > MAX_PENDING_DURABLE) this.pendingDurable.delete(this.pendingDurable.keys().next().value!);
        return;
      }
      this.pendingDurable.delete(msgId);
      this.storedForAck.add(msgId, Date.now());
    }
    if (!this.running || this.group?.groupId !== group) return;
    const stampedAt = Date.now();
    if (!this.ackLimiter.shouldAck(msgId, stampedAt)) return;
    emitAck(this.ackOutcome(msgId, stampedAt));
  }

  /** Stage 1: the read-back for an operation on stored message `tid`; `holds` says the row carries the operation. */
  private rowOp(tid: string, fields: readonly (keyof MeshMessage)[], holds: (m: MeshMessage) => boolean = () => true): DurableOp {
    return {
      check: () => isPersistedValueCurrent(useMeshStore, (st) => {
        const row = (st.messages as MeshMessage[] | undefined)?.find((m) => m.id === tid);
        return row && holds(row) ? fields.map((f) => row[f] ?? null) : undefined;
      }),
      rewrite: rewriteMeshSnapshot,
    };
  }

  /** Stage 1: the read-back for a delete for everyone (tombstoned row, or pending tombstone until the original arrives). */
  private deleteOp(tid: string, res: DeleteResult): DurableOp {
    if (res === 'applied') return this.rowOp(tid, ['deletedForAll'], (m) => m.deletedForAll === true);
    return {
      check: () => isPersistedValueCurrent(useMeshStore, (st) => {
        const pending = st.tombstones?.[tid];
        if (pending) return { pending };
        return (st.messages as MeshMessage[] | undefined)?.some((m) => m.id === tid && m.deletedForAll) ? { applied: true } : undefined;
      }),
      rewrite: rewriteMeshSnapshot,
    };
  }

  /** Stage 1: the read-back for a 1.1.3 rich control, by what it did here. */
  private richCtrlOp(outcome: Extract<RichCtrlOutcome, { k: 'row' | 'status' | 'seen' }>): DurableOp {
    if (outcome.k === 'row') {
      const row = this.rowOp(outcome.tid, outcome.fields);
      const thread = outcome.pinThread;
      if (thread === undefined) return row;
      // Review r2 P1: a pin or unpin is shown from the chat store's pinnedByThread, so that record is read back too.
      return {
        check: async () => (await row.check()) && isPersistedValueCurrent(useChatStore, (st) => st.pinnedByThread?.[thread] ?? null),
        rewrite: () => {
          row.rewrite();
          useChatStore.setState((state) => state);
        },
      };
    }
    const rewrite = () => useStatusStore.setState((state) => state);
    if (outcome.k === 'status') {
      const { sid, from } = outcome;
      return { check: () => isPersistedValueCurrent(useStatusStore, (st) => (st.items ?? []).filter((x) => x.sid === sid && x.from === from)), rewrite };
    }
    const { sid } = outcome;
    return { check: () => isPersistedValueCurrent(useStatusStore, (st) => st.seenBy?.[sid]), rewrite };
  }

  private async sendAck(ids: string[]): Promise<number> {
    if (!this.profile || ids.length === 0) return 0;
    // B3.4 task A: every retry is acknowledged over the radio; over the internet once per message and window.
    const internetIds = this.ackUplink.internetIds(ids, Date.now());
    return this.transmit('ack', makeAckBody(ids, this.profile.memberId, this.profile.displayName) as unknown as Body, internetIds);
  }

  // ------------------------------------------------------------------ public API (screens)
  async setSos(active: boolean) {
    const change = ++this.sosChange;
    const radio = this.startGeneration;
    const groupId = this.group?.groupId;
    const groupKey = this.group?.groupKeyBase64;
    const memberId = this.profile?.memberId;
    const identity = this.profile?.ed25519PublicKeyHex;
    const sameRadio = () => this.startGeneration === radio && this.group?.groupId === groupId &&
      this.group?.groupKeyBase64 === groupKey && this.profile?.memberId === memberId &&
      this.profile?.ed25519PublicKeyHex === identity;
    const current = () => this.sosChange === change && sameRadio();
    this.isSosActive = active;
    if (!active) { this.isStillnessAlert = false; this.impactDetectedAtMs = null; }
    else void Haptics.sosAlertAsync();
    this.applyDutyCycle(this.adaptiveMode);
    if (!active) {
      // Retire this alert before any async beacon work, so a new alert cannot reuse its ID.
      await Promise.all([this.cancelSosBroadcast(sameRadio),this.refreshBeaconAdvertisement()]);
      return;
    }
    await this.refreshBeaconAdvertisement();
    if (current()) await this.startSosBroadcast(current);
  }

  /**
   * "I'm lost": a signed SOS with location/landmark, gate, floor and battery, sent to ALL members over all
   * transports (multi-hop), repeated every 10 s until each member ACKs, then every 60 s while active.
   */
  private async startSosBroadcast(current: () => boolean): Promise<void> {
    if (!this.profile) return;
    const store = useMeshLinkStore.getState();
    const existing = store.mySos;
    const id = existing?.id ?? this.newMsgId('sos');
    const startedMs = existing?.startedMs ?? Date.now();
    store.setMySos({ id, startedMs, seq: existing?.seq ?? 0 });
    const loc = await this.quickLocation();
    if (!current() || useMeshLinkStore.getState().mySos?.id !== id) return;
    const nearest = loc ? findNearestGate(loc) : null;
    const nearGate = nearest && nearest.meters < 1500 ? nearest : null;
    if (nearGate?.landmark.gateNumber) this.lastGateId = nearGate.landmark.gateNumber;
    const payload: SosPayload = {
      id,
      name: this.profile.displayName,
      memberId: this.profile.memberId,
      seq: 0,
      startedMs,
      lat: loc ? Math.round(loc.lat * 1e6) / 1e6 : undefined,
      lng: loc ? Math.round(loc.lng * 1e6) / 1e6 : undefined,
      accuracyM: loc?.accuracy ? Math.round(loc.accuracy) : undefined,
      landmark: nearGate ? `${nearGate.landmark.nameEn} (${nearGate.meters} m)` : undefined,
      gateId: nearGate?.landmark.gateNumber ?? this.lastGateId,
      floor: this.floorLabel(),
      battery: this.localBatteryPct,
      // §99 step 3, A1 (U015): medical data only with the member's "share medical note" consent.
      note: sosNoteFor(this.profile),
    };
    await this.sendReliable('sos', payload as unknown as Body & { id: string });
  }

  private async cancelSosBroadcast(sameRadio: () => boolean): Promise<void> {
    const store = useMeshLinkStore.getState();
    const mySos = store.mySos;
    if (!mySos || !this.profile) return;
    store.removeOutbox(mySos.id);
    store.setMySos(null);
    const body = { id: mySos.id, name: this.profile.displayName };
    // Cancel is flooded a few times (not ACKed) so receivers close their alert.
    const sendCancel = async (): Promise<void> => {
      if (sameRadio()) await this.transmit('sos_cancel',body);
    };
    await sendCancel();
    if (!sameRadio()) return;
    setTimeout(() => void sendCancel(),4000);
    setTimeout(() => void sendCancel(),15000);
  }

  private floorLabel(): string {
    if (!this.group) return 'G';
    const delta = this.localPressureHpa - this.group.referencePressureHpa;
    const floors = Math.round(-delta / 0.42);
    if (floors <= 0) return 'Ground';
    return floors === 1 ? '1st floor' : floors === 2 ? '2nd floor' : 'Roof';
  }

  private async quickLocation(): Promise<{ lat: number; lng: number; accuracy?: number } | null> {
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) return null;
      const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }).catch(() => null);
      const fresh = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), 6000)),
      ]);
      const now = Date.now();
      for (const p of [fresh,last]) {
        if (!p || !Number.isFinite(p.timestamp) || p.timestamp > now || now - p.timestamp > 5 * 60_000) continue;
        const { latitude:lat, longitude:lng, accuracy } = p.coords;
        if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) continue;
        return { lat, lng, accuracy:accuracy !== null && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : undefined };
      }
      return null;
    } catch {
      return null;
    }
  }

  private privateGroupPeerKey(memberId: number): string | undefined {
    if (!useFriendsStore.persist.hasHydrated()) return;
    const friends = useFriendsStore.getState();
    return verifiedAudienceKey(memberId, friends.friends, friend => friends.isBlocked(friend.userId, memberId));
  }

  canSendConfidential(memberId: number): boolean {
    return !!this.group && !!this.profile && this.profile.memberId !== memberId && !!this.privateGroupPeerKey(memberId);
  }

  private buildChatBody(id: string, content: Record<string, unknown>, to?: number, kind: AudienceKind = 'chat'): { body: Body & { id: string }; e2e: boolean } | null {
    const group = this.group?.groupId, from = this.profile?.memberId;
    const reference = content.re && typeof content.re === 'object' ? (content.re as Body).id :
      content.capFor ?? (typeof content.k === 'string' ? content.tid : undefined);
    if (reference !== undefined && (typeof reference !== 'string' || from === undefined || !canReuseGroupContent(to,
      useMeshStore.getState().messages.find(message => message.id === reference && message.groupId === group), from))) return null;
    const sentMs = Date.now();
    if (to === undefined) return { body: { id, sentMs, senderName: this.profile?.displayName ?? '', ...content }, e2e: false };
    if (!group || from === undefined || to === from) return null;
    const key = this.privateGroupPeerKey(to);
    const sealed = key && directKeys.seal(audiencePlaintext({ group, id, from, to, kind }, content), from, to, key);
    if (!sealed || sealed.v !== 2) return null;
    return { body: { id, sentMs, to, audience: GROUP_AUDIENCE, groupScope: group, e2e: sealed }, e2e: true };
  }

  private guardianContext(peer: number) {
    if (!this.running || !this.group || !this.profile || peer === this.profile.memberId ||
        !this.privateGroupPeerKey(peer)) return null;
    const group = this.group.groupId;
    // A5 r6 final correction: no Guardian signature for a restored group without authenticated evidence.
    if (isRestoredGroupPending(useMeshStore.getState().groups.find((g) => g.groupId === group))) return null;
    const self = profileIdentity.publicKeyHex();
    const currentPeer = useFriendsStore.getState().friends.find(friend => friend.memberId === peer);
    const peerKey = currentPeer?.ed25519PublicKeyHex.toLowerCase();
    const roster = rosterSyncBridge.getRosterState(group);
    const signer = getCachedRosterSigner();
    return self && peerKey && roster && signer && roster.members[signer.publicKeyHex]
      ? { group, self, peerKey, roster, signer } : null;
  }

  private readonly guardian = new GuardianRuntime(
    peer => this.guardianContext(peer),
    (peer, packet, channel) => {
      const addressed = this.buildChatBody(packet.id, { guardianPacket: packet }, peer, channel);
      return addressed?.e2e ? addressed.body : undefined;
    },
    (channel, body) => this.transmit(channel, body),
    (id, now) => this.ackLimiter.shouldAck(id, now),
  );

  verifyGuardianMember(peer: number) { return this.guardian.verifyMember(peer); }

  async queueGuardian(peer: number, kind: GuardianKind) {
    const result = await this.guardian.queue(peer, kind);
    if (result === 'queued') void this.flushOutbox(true);
    return result;
  }

  async readGuardianThread(group: string, peer: number) {
    const ctx = this.guardianContext(peer);
    if (!ctx || ctx.group !== group) return [];
    const epoch = guardianEpoch(group, ctx.roster);
    const rows = await durableGuardianThread(group, ctx.self, ctx.peerKey, Date.now());
    const current = this.guardianContext(peer);
    if (!current || current.group !== group || current.self !== ctx.self || current.peerKey !== ctx.peerKey ||
        guardianEpoch(group, current.roster) !== epoch) return [];
    return rows.filter(row => row.packet.epoch === epoch && !!current.roster.members[row.peerMember]);
  }

  private openPrivateGroupBody(body: Body, from: number, kind: AudienceKind): Body | null {
    const group = this.group?.groupId, to = this.profile?.memberId;
    if (!group || to === undefined || from === to || !isGroupAudienceEnvelope(body, group) || body.to !== to) return null;
    const key = this.privateGroupPeerKey(from);
    const plain = key && directKeys.open(body.e2e, to, from, key);
    return plain ? openAudiencePlaintext(plain, { group, id: body.id, from, to, kind }) : null;
  }

  private localBase(id: string, type: MeshMessage['type'], to: number | undefined, e2e: boolean, replyTo?: SendOpts['replyTo']): MeshMessage {
    const selfId = this.profile?.memberId ?? 0;
    return {
      id, senderId: selfId, senderName: this.profile?.displayName ?? 'Me', type, timestampMs: Date.now(), receivedMs: Date.now(), hopCount: 0,
      verifiedSignature: true, thread: threadFor(selfId, to, selfId), toId: to, e2e: to !== undefined ? e2e : undefined, replyTo,
    };
  }

  async sendTextMessage(text: string, opts: SendOpts & { capFor?: string; capAuto?: boolean } = {}): Promise<MeshMessage | null> {
    if (!this.group || !this.profile) return null;
    const now = Date.now();
    const rawUtf8 = new TextEncoder().encode(text);
    const compressed = smazCompress(text);
    const id = this.newMsgId('m');
    const mentions = this.normalizeMentions(opts.mentions);
    const expSec = this.resolveExpSec(opts);
    const content: Record<string, unknown> = { smazB64: bytesToBase64(compressed), origBytes: rawUtf8.length };
    if (opts.replyTo) content.re = opts.replyTo;
    if (opts.capFor) content.capFor = opts.capFor;
    // §99 step 3, A22 (U034): optional "automatic caption" marker inside the sealed body; older builds ignore it.
    if (opts.capFor && opts.capAuto) content.capAuto = 1;
    if (opts.forwarded) content.fwd = true;
    if (mentions) content.mentions = mentions;
    if (expSec) content.expSec = expSec;
    const addressed = this.buildChatBody(id, content, opts.to);
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const localMsg: MeshMessage = {
      ...this.localBase(id, 'text', opts.to, e2e, opts.replyTo),
      text,
      compressedBytes: compressed.length,
      originalBytes: rawUtf8.length,
      forwarded: opts.forwarded || undefined,
      mentions,
      expiresAtMs: expSec ? now + expSec * 1000 : undefined,
    };
    if (!opts.capFor) this.callbacks?.onMessageReceived(localMsg);
    await this.sendReliable('chat', body, opts.to);
    return localMsg;
  }

  /** Broadcast a private 1:1 DM to each selected member (WhatsApp broadcast-list behaviour). */
  async sendBroadcastMessage(memberIds: number[], text: string): Promise<MeshMessage[]> {
    const selfId = this.profile?.memberId ?? 0;
    const targets = Array.from(new Set(memberIds)).filter((id) => id > 0 && id !== selfId);
    const sent: MeshMessage[] = [];
    for (const targetId of targets) {
      const m = await this.sendTextMessage(text, { to: targetId });
      if (m) sent.push(m);
    }
    return sent;
  }

  async sendEditMessage(targetId: string, newText: string, to?: number): Promise<boolean> {
    if (!this.running || !this.profile) return false;
    const now = Date.now();
    const selfId = this.profile.memberId;
    const existing = useMeshStore.getState().messages.find((m) => m.id === targetId);
    if (!existing || existing.deletedForAll) return false;
    const txt = newText.slice(0, MAX_EDIT_TEXT_LEN);
    if (!canApplyEdit({ senderId: existing.senderId, ts: existing.timestampMs }, selfId, now)) return false;
    useMeshStore.getState().editMessage(targetId, selfId, txt, now);
    const dest = to ?? existing.toId;
    const addressed = this.buildChatBody(this.newMsgId('ctrl'), { k: 'edit', tid: targetId, txt, at: now }, dest, 'chat_ctrl');
    if (!addressed) return false;
    const { body } = addressed;
    if (!body.id) return false;
    await this.sendReliable('chat_ctrl', body as typeof body & { id: string }, dest);
    return true;
  }

  /**
   * "Delete for everyone". The sender may delete their own message (24 h); a group ADMIN may delete ANY group message
   * (t605u). An admin delete carries an Ed25519 signature made with the admin's own roster key so receivers can verify
   * it is really from an admin (the group key alone is shared by every member). It rides the reliable outbox, so the
   * relay / courier / internet bridge / retry path carries it to members who are offline and they apply it on return.
   */
  async sendDeleteForEveryone(targetId: string, to?: number): Promise<boolean> {
    if (!this.running || !this.profile) return false;
    const now = Date.now();
    const selfId = this.profile.memberId;
    const st = useMeshStore.getState();
    const existing = st.messages.find((m) => m.id === targetId);
    if (!existing) return false;
    const grp = st.groups.find((g) => g.groupId === existing.groupId) ?? st.group;
    // A5 r6 final correction (strict group-membership verification): no delete-for-everyone (and no admin authority) in a
    // restored group without authenticated evidence.
    if (isRestoredGroupPending(grp)) return false;
    const target = { senderId: existing.senderId, ts: existing.timestampMs, groupId: existing.groupId, toId: existing.toId, type: existing.type };
    const selfMode = deleteModeFor(target, selfId, now, grp, false);
    const content: Record<string, unknown> = { k: 'del', tid: targetId, at: now };
    let adminProofOk = false;
    let prot: ProtectedSend | undefined;
    if (!selfMode) {
      // Not the sender: only an explicit admin of this group may, and only with a signature.
      if (!grp || deleteModeFor(target, selfId, now, grp, true) !== 'admin') return false;
      // A5 r6 final correction (items 1 and 4, AUTH-02/03): the authority is taken before the awaits (signer, durable
      // authorization generation). After them, signing, the local delete and the queue insertion run in one synchronous
      // step only while it is still open; the queued item carries the signer + generation tag.
      const authority = identityAuthorityFence();
      const signer = getCachedRosterSigner() ?? (await ensureRosterIdentity().catch(() => null));
      if (!signer) return false;
      if ((await loadAuthorizationGeneration()) === null) return false;
      if (!authority()) return false;
      const auth = makeAuthorizationTag('roster', signer.publicKeyHex);
      if (!auth) return false;
      const proof = signAdminDelete({ gid: grp.groupId, tid: targetId, at: now, adminId: selfId }, signer.privateKeyHex, signer.publicKeyHex);
      content.gid = grp.groupId;
      content.apk = proof.apk;
      content.asig = proof.asig;
      adminProofOk = true;
      prot = { op: 'admin_delete', auth, fence: authority };
    }
    const mediaUris = [existing.opusUri, existing.imageUri, existing.voiceUri];
    const res = st.deleteMessageForEveryone(targetId, selfId, now, { adminVerified: adminProofOk });
    if (res === 'rejected') return false;
    for (const u of mediaUris) if (u) void mediaStore.remove(u);
    const dest = to ?? existing.toId;
    const addressed = this.buildChatBody(this.newMsgId('ctrl'), content, dest, 'chat_ctrl');
    if (!addressed) return false;
    const { body } = addressed;
    if (!body.id) return false;
    await this.sendReliable('chat_ctrl', body as typeof body & { id: string }, dest, prot);
    this.purgeDeletedMessage(targetId);
    return true;
  }

  async sendReaction(targetId: string, emoji: string, remove = false, to?: number): Promise<void> {
    if (!this.running || !this.profile) return;
    const now = Date.now();
    const em = emoji.trim().slice(0, MAX_REACTION_LEN);
    if (!em) return;
    const existing = useMeshStore.getState().messages.find((m) => m.id === targetId);
    if (!existing || existing.deletedForAll) return;
    useMeshStore.getState().toggleReaction(targetId, this.profile.memberId, em, remove);
    const dest = to ?? existing.toId;
    const content: Record<string, unknown> = { k: 'react', tid: targetId, em, at: now };
    if (remove) content.rm = true;
    const addressed = this.buildChatBody(this.newMsgId('ctrl'), content, dest, 'chat_ctrl');
    if (!addressed) return;
    const { body } = addressed;
    await this.transmit('chat_ctrl', body);
  }

  async sendLocationShare(loc: { lat: number; lng: number; label?: string }, opts: SendOpts = {}): Promise<MeshMessage | null> {
    if (!this.group || !this.profile) return null;
    if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return null;
    const label = (loc.label?.trim() || `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`).slice(0, 120);
    const text = `📍 ${label}`;
    const compressed = smazCompress(text);
    const id = this.newMsgId('loc');
    const content: Record<string, unknown> = {
      smazB64: bytesToBase64(compressed),
      origBytes: new TextEncoder().encode(text).length,
      loc: { lat: loc.lat, lng: loc.lng, label },
    };
    if (opts.replyTo) content.re = opts.replyTo;
    const addressed = this.buildChatBody(id, content, opts.to);
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const localMsg: MeshMessage = {
      ...this.localBase(id, 'text', opts.to, e2e, opts.replyTo),
      text,
      location: { lat: loc.lat, lng: loc.lng, label },
    };
    this.callbacks?.onMessageReceived(localMsg);
    await this.sendReliable('chat', body, opts.to);
    return localMsg;
  }

  async sendContactShare(
    contact: { memberId: number; name: string; userId?: string; pk?: string },
    opts: SendOpts = {},
  ): Promise<MeshMessage | null> {
    if (!this.group || !this.profile) return null;
    const name = contact.name.trim().slice(0, 80);
    if (!name || !Number.isInteger(contact.memberId) || contact.memberId <= 0) return null;
    const card = {
      memberId: contact.memberId,
      name,
      userId: contact.userId?.slice(0, 80),
      pk: contact.pk?.slice(0, 256),
    };
    const text = `👤 ${name}`;
    const compressed = smazCompress(text);
    const id = this.newMsgId('ct');
    const content: Record<string, unknown> = {
      smazB64: bytesToBase64(compressed),
      origBytes: new TextEncoder().encode(text).length,
      contact: card,
    };
    if (opts.replyTo) content.re = opts.replyTo;
    const addressed = this.buildChatBody(id, content, opts.to);
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const localMsg: MeshMessage = {
      ...this.localBase(id, 'text', opts.to, e2e, opts.replyTo),
      text,
      contact: card,
    };
    this.callbacks?.onMessageReceived(localMsg);
    await this.sendReliable('chat', body, opts.to);
    return localMsg;
  }

  async sendFileShare(
    file: { name: string; mime: string; size: number; dataB64: string },
    opts: SendOpts = {},
  ): Promise<MeshMessage | null> {
    if (!this.group || !this.profile) return null;
    const fileName = file.name.trim().slice(0, 140);
    const mime = (file.mime || 'application/octet-stream').trim().slice(0, 100);
    const dataB64 = file.dataB64;
    if (!fileName || !dataB64 || dataB64.length > MAX_FILE_DATA_B64_LEN) return null;
    if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_FILE_SHARE_BYTES) return null;
    const payload = { name: fileName, mime, size: Math.floor(file.size), dataB64 };
    const text = `📎 ${fileName}`;
    const compressed = smazCompress(text);
    const id = this.newMsgId('file');
    const content: Record<string, unknown> = {
      smazB64: bytesToBase64(compressed),
      origBytes: new TextEncoder().encode(text).length,
      file: payload,
    };
    if (opts.replyTo) content.re = opts.replyTo;
    const addressed = this.buildChatBody(id, content, opts.to);
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const localMsg: MeshMessage = {
      ...this.localBase(id, 'text', opts.to, e2e, opts.replyTo),
      text,
      file: payload,
    };
    this.callbacks?.onMessageReceived(localMsg);
    await this.sendReliable('chat', body, opts.to);
    return localMsg;
  }

  private normalizeMentions(raw?: number[]): number[] | undefined {
    if (!raw || raw.length === 0) return undefined;
    const uniq: number[] = [];
    const seen = new Set<number>();
    for (const id of raw) {
      if (!Number.isInteger(id) || id <= 0 || id > 0xffff || seen.has(id)) continue;
      seen.add(id);
      uniq.push(id);
      if (uniq.length >= MAX_MENTIONS) break;
    }
    return uniq.length > 0 ? uniq : undefined;
  }

  private resolveExpSec(opts: SendOpts): 86400 | 604800 | undefined {
    if (opts.expSec === 86400 || opts.expSec === 604800) return opts.expSec;
    const gid = useMeshStore.getState().activeGroupId;
    const thread =
      opts.to !== undefined
        ? gid
          ? groupDmThreadId(gid, opts.to)
          : `dm:${opts.to}`
        : gid
          ? groupThreadId(gid)
          : GROUP_THREAD;
    const sec = useChatStore.getState().disappearingSecByThread[thread];
    if (sec === 86400 || sec === 604800) return sec;
    return undefined;
  }

  /** v10.2: caption (on-device speech-to-text or typed) for a voice message already sent. */
  /** `auto`: the caption came from on-device speech-to-text (A22); receivers label it as possibly inaccurate. */
  async sendVoiceCaption(voiceId: string, caption: string, to?: number, opts: { auto?: boolean } = {}): Promise<void> {
    const clean = caption.trim().slice(0, 300);
    if (!clean) return;
    const auto = opts.auto === true;
    // Review r2 P1: no caption for a voice message deleted for everyone (e.g. a transcription that finished afterwards).
    if (useMeshStore.getState().messages.find((m) => m.id === voiceId)?.deletedForAll) return;
    useMeshStore.getState().setCaption(voiceId, clean, auto);
    await this.sendTextMessage(clean, auto ? { to, capFor: voiceId, capAuto: true } : { to, capFor: voiceId });
  }

  async sendOpusVoiceNote(
    durationSec: number,
    localUri?: string,
    opusBase64?: string,
    opts: SendOpts & { hdOpusBase64?: string; hdDurationSec?: number } = {},
  ): Promise<MeshMessage | null> {
    if (!this.group || !this.profile) return null;
    const group = this.group;
    const estOpusBytes = opusBase64 ? Math.round((opusBase64.length * 3) / 4) : Math.max(2400, Math.round(durationSec * 2500));
    // v10.1: Nearby/UDP carry up to ~180 KB clips in chunks (v10 silently dropped audio above 96 KB).
    const wireOpus = opusBase64 && opusBase64.length <= 180_000 ? opusBase64 : undefined;
    if (opusBase64 && !wireOpus) return null;
    const id = this.newMsgId('v');
    const hdOpus = opts.hdOpusBase64 && opts.hdOpusBase64.length <= 400_000 ? opts.hdOpusBase64 : undefined;
    const localOpus = hdOpus ?? wireOpus;
    const localDur = hdOpus ? (opts.hdDurationSec ?? durationSec) : durationSec;
    const opusUri = localOpus ? await mediaStore.saveText(id, 'opus64', localOpus) : undefined;
    const content: Record<string, unknown> = { durationSec, opusBytes: estOpusBytes, opusBase64: wireOpus };
    // v11.2.0: the same talk was already streamed live; receivers that heard it do not play it again.
    if (opts.liveSid) content.liveSid = opts.liveSid;
    if (opts.replyTo) content.re = opts.replyTo;
    if (this.group?.groupId !== group.groupId || this.group.groupKeyBase64 !== group.groupKeyBase64) return null;
    const addressed = this.buildChatBody(id, content, opts.to, 'voice');
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const localMsg: MeshMessage = {
      ...this.localBase(id, 'voice', opts.to, e2e, opts.replyTo), voiceDurationSec: localDur, voiceUri: localUri,
      opusUri, opusBase64: opusUri ? undefined : localOpus, compressedBytes: hdOpus ? Math.round((hdOpus.length * 3) / 4) : estOpusBytes,
      originalBytes: localDur * 32000, mediaQuality: hdOpus ? 'hd' : 'normal',
    };
    this.callbacks?.onMessageReceived(localMsg);
    useChatStore.getState().markPlayed(id);
    await this.sendReliable('voice', body, opts.to);
    if (hdOpus) void this.sendHdUpgrade(group, opts.to, id, 'voice', hdOpus, { dur: localDur, plan: 'hd_fast' });
    return localMsg;
  }

  /** v10.2: small compressed photo (JPEG base64, ≤ MAX_PHOTO_B64) to the group or one member. */
  async sendPhoto(
    jpegB64: string,
    w: number,
    h: number,
    opts: SendOpts & { caption?: string; hdJpegB64?: string; hdW?: number; hdH?: number; hdPlan?: Exclude<HdSendPlan, 'normal' | 'hd_wait_for_fast'> } = {},
  ): Promise<MeshMessage | null> {
    if (!this.group || !this.profile || !jpegB64 || jpegB64.length > MAX_PHOTO_B64) return null;
    const group = this.group;
    const id = this.newMsgId('p');
    const hdJpeg = opts.hdJpegB64 && opts.hdJpegB64.length > jpegB64.length ? opts.hdJpegB64 : undefined;
    const imageUri = await mediaStore.saveBinary(id, 'jpg', hdJpeg ?? jpegB64);
    const content: Record<string, unknown> = { jpg: jpegB64, w, h };
    if (opts.caption) content.cap = opts.caption.slice(0, 300);
    if (opts.replyTo) content.re = opts.replyTo;
    if (this.group?.groupId !== group.groupId || this.group.groupKeyBase64 !== group.groupKeyBase64) return null;
    const addressed = this.buildChatBody(id, content, opts.to, 'photo');
    if (!addressed) return null;
    const { body, e2e } = addressed;
    const localMsg: MeshMessage = {
      ...this.localBase(id, 'photo', opts.to, e2e, opts.replyTo),
      imageUri,
      imageW: hdJpeg ? (opts.hdW ?? w) : w,
      imageH: hdJpeg ? (opts.hdH ?? h) : h,
      text: opts.caption,
      mediaQuality: hdJpeg ? 'hd' : 'normal',
    };
    this.callbacks?.onMessageReceived(localMsg);
    await this.sendReliable('photo', body, opts.to);
    if (hdJpeg && opts.hdPlan) {
      void this.sendHdUpgrade(group, opts.to, id, 'photo', hdJpeg, { w: opts.hdW ?? w, h: opts.hdH ?? h, plan: opts.hdPlan });
    }
    return localMsg;
  }

  async hasFastMediaLink(): Promise<boolean> {
    try {
      if (!UmrahP2PBridge.isAvailable()) return false;
      return hasFastMediaLink(await UmrahP2PBridge.getLinks());
    } catch {
      return false;
    }
  }

  private async sendHdUpgrade(
    group: MeshGroup,
    to: number | undefined,
    mid: string,
    kind: 'photo' | 'voice',
    b64: string,
    meta: { w?: number; h?: number; dur?: number; plan: 'hd_fast' | 'hd_ble' },
  ): Promise<void> {
    if (!this.group || !this.profile || this.isRelayOnly()) return;
    const chunks = chunkHdMedia({ mid, kind, b64, w: meta.w, h: meta.h, dur: meta.dur });
    if (chunks.length === 0) return;
    const pause = meta.plan === 'hd_fast' ? 20 : 80;
    this.hdSendsInFlight++;
    try {
      for (const chunk of chunks) {
        if (this.group?.groupId !== group.groupId || this.group.groupKeyBase64 !== group.groupKeyBase64) return;
        const packet = to === undefined ? chunk : this.buildChatBody(mid, { hd: chunk }, to, 'hd')?.body;
        if (!packet) return;
        if (meta.plan === 'hd_fast') await this.sendSealedLive(packet);
        else await this.transmit('media_hd', packet as unknown as Body);
        await new Promise((r) => setTimeout(r, pause));
      }
    } finally {
      this.hdSendsInFlight--;
    }
  }

  private async sendSealedLive(body: unknown): Promise<number> {
    if (!this.group || !this.profile || !UmrahP2PBridge.isAvailable()) return 0;
    const group = this.group, profile = this.profile;
    if (body && typeof body === 'object' && ((body as Body).audience !== undefined || (body as Body).to !== undefined) && !canSendGroupAudience(body as Body, group.groupId)) return 0;
    try {
      const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), group.groupKeyBase64, profile.memberId);
      if (this.group?.groupId !== group.groupId || this.group.groupKeyBase64 !== group.groupKeyBase64 || this.profile?.memberId !== profile.memberId) return 0;
      return await UmrahP2PBridge.broadcastPayload('live', bytesToBase64(new TextEncoder().encode(JSON.stringify(env))));
    } catch {
      return 0;
    }
  }

  private async applyHdUpgrade(assembled: HdAssembled, from: number, to: number | undefined, group: string): Promise<void> {
    if (group !== this.group?.groupId) return;
    const existing = useMeshStore.getState().messages.find((m) => m.id === assembled.mid &&
      m.senderId === from && m.toId === to && m.groupId === group && m.type === assembled.kind && !m.deletedForAll);
    if (!existing) {
      this.pendingHd.set(JSON.stringify([group, from, to, assembled.mid, assembled.kind]), assembled);
      if (this.pendingHd.size > 40) {
        const first = this.pendingHd.keys().next().value;
        if (first) this.pendingHd.delete(first);
      }
      return;
    }
    const stillCurrent = () => this.group?.groupId === group && useMeshStore.getState().messages.some(message =>
      message === existing && !message.deletedForAll);
    const scopedId = `${group}-${assembled.mid}-hd-${from}-${to ?? 'group'}`;
    if (assembled.kind === 'photo') {
      const imageUri = await mediaStore.saveBinary(scopedId, 'jpg', assembled.b64);
      if (!stillCurrent()) return;
      useMeshStore.getState().updateMessage(assembled.mid, {
        imageUri,
        imageW: assembled.w ?? existing.imageW,
        imageH: assembled.h ?? existing.imageH,
        mediaQuality: 'hd',
      });
      return;
    }
    const opusUri = await mediaStore.saveText(scopedId, 'opus64', assembled.b64);
    if (!stillCurrent()) return;
    useMeshStore.getState().updateMessage(assembled.mid, {
      opusUri,
      opusBase64: undefined,
      voiceDurationSec: assembled.dur ?? existing.voiceDurationSec,
      compressedBytes: Math.round((assembled.b64.length * 3) / 4),
      mediaQuality: 'hd',
    });
  }

  private async acceptHdChunk(from: number, body: unknown, transport: TransportKind, hops = 0, to?: number): Promise<void> {
    if (transport === 'internet' || hops > 1) return;
    const group = this.group?.groupId;
    if (!group || !isHdChunk(body)) return;
    const assembled = this.hdAssembler.accept(from, body, Date.now(), JSON.stringify([group, to]));
    if (assembled) await this.applyHdUpgrade(assembled, from, to, group);
  }

  /** v10.2: "typing…" (not queued, not acked; at most every 4 s). */
  async sendTyping(to?: number): Promise<void> {
    const now = Date.now();
    if (!this.running || now - this.lastTypingSentMs < 4000) return;
    this.lastTypingSentMs = now;
    await this.transmit('typing', to !== undefined ? { to } : {});
  }

  /** v10.2: read receipts for messages shown on screen (flooded, not acked). */
  async sendReadReceipts(ids: string[]): Promise<void> {
    if (!this.profile || !this.group || ids.length === 0 || useAppStore.getState().privacyReadReceipts === false) return;
    const groupId = this.group.groupId;
    const from = this.profile.memberId;
    const publicIds: string[] = [];
    for (const id of ids.slice(0, 50)) {
      if (groupId !== this.group?.groupId) return;
      const msg = useMeshStore.getState().messages.find(message => message.id === id && message.groupId === groupId);
      if (!msg || msg.senderId === from) continue;
      if (msg.toId === undefined) {
        publicIds.push(id);
      } else if (msg.toId === from && msg.e2e) {
        const read = this.buildChatBody(this.newMsgId('read'), { audienceRead: id }, msg.senderId, 'chat_ctrl');
        if (read) {
          useChatStore.getState().markReadSent([id]);
          await this.transmit('chat_ctrl', read.body);
        }
      }
    }
    if (publicIds.length && this.group?.groupId === groupId) {
      useChatStore.getState().markReadSent(publicIds);
      await this.transmit('read', { for: publicIds, from });
    }
  }

  /** v10.2: share my profile photo (chunked) when it changed, or when a member asks for it. */
  async publishAvatar(requested = false): Promise<void> {
    if (!this.running || this.isRelayOnly()) return;
    const av = useAvatarStore.getState();
    const now = Date.now();
    if (!shouldSendAvatar(av.lastSentHash, av.mine?.h ?? null, av.lastSentMs, now, requested)) return;
    const chunks = av.mine ? chunkAvatar(av.mine.b64) : [];
    if (chunks.length === 0) return;
    av.markSent(chunks[0]!.h, now);
    for (const c of chunks) {
      await this.transmit('avatar', c as unknown as Body);
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  /** Called after the user changes their photo. */
  async onMyAvatarChanged(): Promise<void> {
    await this.sendHello();
    await this.publishAvatar(false);
  }

  async broadcastAnchor(anchor: PinnedAnchor): Promise<void> {
    if (anchor.gateId) this.lastGateId = anchor.gateId;
    // §99 step 3, A16 (U012): save the pin on this phone first. Without a group (or on the relay-only radio, whose
    // callbacks drop anchors) the pin used to be lost; it is shared only with a real group.
    useMeshStore.getState().addAnchor(anchor);
    if (!this.group || !this.profile || this.isRelayOnly()) return;
    const wireAnchor: PinnedAnchor = { ...anchor, photoUri: undefined };
    const msgId = `anc_${anchor.id}`;
    this.callbacks?.onMessageReceived({
      id: msgId, senderId: this.profile.memberId, senderName: this.profile.displayName, type: 'anchor',
      anchorGateId: anchor.gateId, anchorLabel: `${anchor.label} (${anchor.floor})`, timestampMs: Date.now(), hopCount: 0, verifiedSignature: true,
    });
    await this.sendReliable('anchor', { ...(wireAnchor as unknown as Body), id: msgId, anchor: wireAnchor as unknown as Body });
    await this.refreshBeaconAdvertisement();
  }

  async requestRollCallCheckIn(ritualLabel: string): Promise<void> {
    if (!this.group || !this.profile) return;
    const body = { id: this.newMsgId('rc'), senderName: this.profile.displayName, batt: this.localBatteryPct, gate: this.lastGateId, ritual: ritualLabel };
    this.callbacks?.onMessageReceived({
      id: body.id, senderId: this.profile.memberId, senderName: this.profile.displayName, type: 'rollcall',
      text: `Roll-call: I am safe • battery ${this.localBatteryPct}% • gate ${this.lastGateId} • ${ritualLabel}`,
      timestampMs: Date.now(), hopCount: 0, verifiedSignature: true,
    });
    await this.sendReliable('rollcall', body);
  }

  async broadcastHajjStage(day: number): Promise<void> {
    if (!this.group || !this.profile) return;
    await this.sendReliable('hajj_sync', { id: this.newMsgId('hj'), day, senderName: this.profile.displayName });
  }

  /** "Test my group": a ping every member ACKs; the Connection Status screen shows who answered and how fast. */
  async pingGroup(): Promise<{ id: string; links: number }> {
    if (!this.group || !this.profile) return { id: '', links: 0 };
    const id = this.newMsgId('ping');
    useMeshLinkStore.getState().startPing({ id, sentMs: Date.now(), acks: {}, links: 0 });
    const links = await this.sendReliable('ping', { id, senderName: this.profile.displayName });
    const run = useMeshLinkStore.getState().lastPing;
    if (run && run.id === id) useMeshLinkStore.getState().startPing({ ...run, links });
    return { id, links };
  }

  async broadcastTestGroupChime(): Promise<number> {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    await audioVoiceEngine.playTestChime();
    if (!this.group || !this.profile) return 0;
    const body = { id: this.newMsgId('chime'), senderName: this.profile.displayName };
    this.callbacks?.onMessageReceived({
      id: body.id, senderId: this.profile.memberId, senderName: this.profile.displayName, type: 'chime',
      text: 'Test chime sent to your group.', timestampMs: Date.now(), hopCount: 0, verifiedSignature: true,
    });
    return this.sendReliable('chime', body);
  }

  private async broadcastDeadManAlert() {
    if (!this.group || !this.profile) return;
    await UmrahP2PBridge.updateBeaconPayload(this.buildLocalBeaconBase64(3));
    this.callbacks?.onMessageReceived({
      id: `batt_${Date.now()}`,
      senderId: this.profile.memberId,
      senderName: 'Dead-Man Safety',
      type: 'system',
      text: `LOW BATTERY ${this.localBatteryPct}% — Last pinned near Gate ${this.lastGateId}. Mesh breadcrumb dispatched.`,
      timestampMs: Date.now(),
      hopCount: 0,
      verifiedSignature: true,
    });
  }

  private buildLocalBeaconBase64(packetType: 1 | 2 | 3 | 4): string {
    if (!this.group || !this.profile) return '';
    this.sequence = (this.sequence + 1) & 0x1f;
    const frame = encodeBeaconFrame({
      packetType: this.isSosActive || this.isStillnessAlert ? 2 : packetType,
      ttl: 4, // 4-hop mesh relay
      sequence: this.sequence,
      groupHashHex: this.group.groupHashHex,
      senderId: this.profile.memberId,
      pressureDeltaHpa: this.localPressureHpa - this.group.referencePressureHpa,
      batteryPct: this.localBatteryPct,
      isSos: this.isSosActive,
      isStillnessAlert: this.isStillnessAlert,
      lastGateId: this.lastGateId,
      groupKeyBytes: base64ToBytes(this.group.groupKeyBase64),
    });
    return bytesToBase64(frame);
  }

  private async refreshBeaconAdvertisement() {
    if (!this.running || !UmrahP2PBridge.isAvailable()) return;
    await UmrahP2PBridge.updateBeaconPayload(this.buildLocalBeaconBase64(this.isSosActive || this.isStillnessAlert ? 2 : 1));
  }

  private async handleIncomingBeacon(peerId: string, rssi: number, txPower: number, payloadBase64: string, transport: RadarPeer['transport']) {
    const nowMs = Date.now();
    // Track ALL nearby app phones (across all groups) so crowd-density relay adaptation knows real crowd size.
    if (peerId) this.crowdPeers.note(peerId, nowMs);
    if (peerId && typeof rssi === 'number') this.peerScores.noteRssi(peerId, rssi, nowMs);
    if (!this.group) return;
    const decoded = decodeBeaconFrame(base64ToBytes(payloadBase64), base64ToBytes(this.group.groupKeyBase64));
    if (!decoded || !decoded.macValid || decoded.groupHashHex !== this.group.groupHashHex) return;
    // v11.2: Wi-Fi Aware beacons carry no usable RSSI → presence / SOS / battery only, never a distance estimate.
    if (transport === 'wifi_aware') {
      this.awareHeard.note(String(decoded.senderId), nowMs);
      // Heard directly over Wi-Fi (0 relay hops); BLE (with RSSI) wins when it is fresh.
      if (acceptRelayedBeacon(decoded.senderId, this.profile?.memberId ?? 0, this.directBeaconAt.get(decoded.senderId), nowMs)) {
        this.applyPresenceOnlyBeacon(decoded, 0, 'wifi_aware', nowMs);
      }
      return;
    }
    this.directBeaconAt.set(decoded.senderId, nowMs);
    this.maybeRelayBeacon(decoded.senderId, decoded.isSos || decoded.isStillnessAlert, payloadBase64, rssi, nowMs);

    const existing = this.peerCache.get(decoded.senderId);
    const updated = ekfRadarEngine.updatePeerMeasurement(existing, {
      memberId: decoded.senderId,
      peerId,
      displayName: existing?.displayName ?? useMeshLinkStore.getState().members[decoded.senderId]?.name ?? `Member #${decoded.senderId}`,
      role: existing?.role ?? 'member',
      rawRssi: rssi,
      txPower,
      localPressureDeltaHpa: this.localPressureHpa - this.group.referencePressureHpa,
      peerPressureDeltaHpa: decoded.pressureDeltaHpa,
      batteryPct: decoded.batteryPct,
      isSos: decoded.isSos,
      isStillnessAlert: decoded.isStillnessAlert,
      lastGateId: decoded.lastGateId,
      hopCount: Math.max(0, 4 - decoded.ttl),
      transport,
    });

    this.peerCache.set(decoded.senderId, updated);
    this.callbacks?.onPeerUpdated(updated);

    const quiet = this.callbacks?.isQuietMode?.() ?? false;
    // v11.5.0: one buzz when a member NEWLY raises SOS / becomes separated — not on every beacon (was continuous).
    const wasAlarm = !!(existing?.isSos || existing?.isStillnessAlert);
    if ((updated.isSos || updated.isStillnessAlert) && !wasAlarm) void Haptics.sosAlertAsync();
    else if (updated.alarmState === 'separated' && existing?.alarmState !== 'separated' && !quiet && Haptics.currentAlertPolicy().presence) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});

    const now = Date.now();
    this.noteHeard({ memberId: decoded.senderId, lastHeardMs: now, hops: 1, transport: transport ?? 'ble', batteryPct: decoded.batteryPct });
  }

  /** v11.2: re-broadcast a member's beacon (heard directly) over the mesh so phones out of BLE range still see them. */
  private maybeRelayBeacon(senderId: number, isSos: boolean, payloadBase64: string, rssi: number, nowMs: number) {
    // B3.4: a member's beacon carried for them is Offline group relay; an SOS / stillness beacon (emergency location)
    // is Emergency relay. Both ask the ledger gate.
    if (!relayControlAllowed(isSos ? 'emergencyRelay' : 'groupRelay')) return;
    const selfId = this.profile?.memberId ?? 0;
    const ok = shouldRelayBeacon({
      senderId,
      selfId,
      isSos,
      nowMs,
      lastRelayedMs: this.beaconRelayAt.get(senderId),
      ctx: { batteryPct: this.localBatteryPct, sosActive: this.anySosActive() },
    });
    if (!ok) return;
    this.beaconRelayAt.set(senderId, nowMs);
    void this.transmit('beacon_relay', { b: payloadBase64, r: Math.round(rssi) });
  }

  /** v11.2: a beacon relayed by another member. MAC-checked with the group key; radar only if not heard directly. */
  private handleRelayedBeacon(body: Body, hops: number, now: number, carrier?: string) {
    if (!this.group || !isBeaconRelayBody(body)) return;
    let decoded: ReturnType<typeof decodeBeaconFrame> = null;
    try {
      decoded = decodeBeaconFrame(base64ToBytes(body.b), base64ToBytes(this.group.groupKeyBase64));
    } catch {
      decoded = null;
    }
    if (!decoded || !decoded.macValid || decoded.groupHashHex !== this.group.groupHashHex) return;
    const selfId = this.profile?.memberId ?? 0;
    if (!acceptRelayedBeacon(decoded.senderId, selfId, this.directBeaconAt.get(decoded.senderId), now)) return;
    // Radar hop count = phones in between (the relay frame's mesh hops). Distance is NOT estimated from a relayed RSSI.
    // Stage 1 round 4: a beacon relayed over the internet bridge is not a radio hearing (not "nearby").
    this.applyPresenceOnlyBeacon(decoded, hops, carrier === 'internet' ? 'internet' : 'relay', now);
  }

  /** Updates SOS / battery / last-seen of a member already on the radar, and presence in the member list. */
  private applyPresenceOnlyBeacon(decoded: NonNullable<ReturnType<typeof decodeBeaconFrame>>, relayHops: number, via: string, now: number) {
    const existing = this.peerCache.get(decoded.senderId);
    if (existing) {
      const updated: RadarPeer = {
        ...existing,
        batteryPct: decoded.batteryPct,
        isSos: decoded.isSos,
        isStillnessAlert: decoded.isStillnessAlert,
        lastGateId: decoded.lastGateId,
        hopCount: relayHops,
        lastSeenMs: now,
        alarmState: decoded.isSos || decoded.isStillnessAlert ? 'separated' : existing.alarmState,
      };
      this.peerCache.set(decoded.senderId, updated);
      this.callbacks?.onPeerUpdated(updated);
      if ((updated.isSos || updated.isStillnessAlert) && !(existing.isSos || existing.isStillnessAlert)) void Haptics.sosAlertAsync();
    }
    // Member list: 1 = heard directly, so a beacon relayed through one phone is 2.
    this.noteHeard({ memberId: decoded.senderId, lastHeardMs: now, hops: relayHops + 1, transport: via, batteryPct: decoded.batteryPct });
  }

  /** Presence update, throttled (BLE scans fire several times a second; each store write is persisted). */
  private noteHeard(info: { memberId: number; lastHeardMs: number; name?: string; hops?: number; transport?: string; batteryPct?: number; pk?: string; av?: string; rpk?: string; phone?: string | null; jm?: JoinMethod; jat?: number; med?: string | null; role?: 'leader' | 'member' | 'elderly' }) {
    // t605u: an admin's signing key is pinned on first sight. A hello (authenticated only by the shared group key) can
    // not swap it later, otherwise any member could impersonate an admin's signed "Delete for everyone".
    if (info.rpk) {
      if (isBlockedAdminKeyChange(useMeshLinkStore.getState().members[info.memberId]?.rpk, info.rpk, info.memberId, useMeshStore.getState().groups)) {
        info = { ...info, rpk: undefined };
      }
    }
    const prev = this.heardWrites.get(info.memberId);
    const sameExtras =
      (!info.pk || info.pk === prev?.pk) &&
      (!info.rpk || info.rpk === prev?.rpk) &&
      (info.av === undefined || info.av === prev?.av) &&
      (info.phone === undefined || info.phone === prev?.phone) &&
      (info.jm === undefined || info.jm === prev?.jm) &&
      (info.med === undefined || info.med === prev?.med) &&
      (info.role === undefined || info.role === prev?.role);
    if (prev && info.lastHeardMs - prev.ms < 5000 && (!info.name || info.name === prev.name) && sameExtras) return;
    this.heardWrites.set(info.memberId, {
      ms: info.lastHeardMs,
      name: info.name ?? prev?.name,
      pk: info.pk ?? prev?.pk,
      rpk: info.rpk ?? prev?.rpk,
      av: info.av ?? prev?.av,
      phone: info.phone === undefined ? prev?.phone : info.phone,
      jm: info.jm ?? prev?.jm,
      med: info.med === undefined ? prev?.med : info.med,
      role: info.role ?? prev?.role,
    });
    const isNew = useMeshLinkStore.getState().heardMember(info);
    // A member we had never heard: they may have missed queued messages — resend soon.
    if (isNew) setTimeout(() => void this.flushOutbox(true), 2500);
  }

  /** Reconciles authoritative `RosterState` changes onto `useMeshStore` and emits system notices for admin/key changes. */
  private async handleIncomingRosterEvents(gid: string, incomingEvents: RosterEvent[], from: number, hops: number, now: number): Promise<void> {
    if (!this.group || gid !== this.group.groupId) return;
    const prevState = rosterSyncBridge.getRosterState(gid);
    const prevKeyVer = prevState?.keyVer ?? 1;
    const prevAdmins = new Set<string>(
      Object.values(prevState?.members ?? {})
        .filter((m) => m.role === 'group_leader' || m.role === 'mutawwif')
        .map((m) => m.pubKey.toLowerCase()),
    );

    const res = rosterSyncBridge.ingestEvents(gid, incomingEvents);
    await persistRosterLog(gid);

    const meshStore = useMeshStore.getState();
    const targetGroup = meshStore.groups.find((g) => g.groupId === gid);
    if (!targetGroup) return;

    // A5 r6 final correction (owner decision 2026-12-08, strict group-membership verification): a group restored from a
    // backup becomes active only with authenticated evidence: an admin-signed roster event made after the restore whose
    // replayed state lists this phone (RestoredGroupVerification). A replay of an older log is not evidence.
    const verification = targetGroup.restoreVerification;
    if (verification?.state === 'pending') {
      const evidence = restoredGroupEvidence(res.state, verification.restoredAtMs, getCachedRosterSigner()?.publicKeyHex);
      if (evidence.verdict === 'accepted') {
        const e = evidence.event;
        meshStore.markRestoredGroupVerified(gid, { type: e.type, actor: e.actor, ver: e.ver, ts: e.ts }, now);
      }
    }

    const patch: { groupName?: string; admins?: number[] } = {};
    if (res.state.name && res.state.name !== targetGroup.groupName) {
      patch.groupName = res.state.name;
    }

    // Build rpk -> memberId lookup from known members + this phone's signer
    const rpkToMemberId = new Map<string, number>();
    const selfSigner = getCachedRosterSigner();
    const selfId = this.profile?.memberId ?? 0;
    if (selfSigner && selfId > 0) {
      rpkToMemberId.set(selfSigner.publicKeyHex.toLowerCase(), selfId);
    }
    for (const m of Object.values(useMeshLinkStore.getState().members)) {
      if (m.rpk) rpkToMemberId.set(m.rpk.toLowerCase(), m.memberId);
    }

    const nextAdminPubKeys = Object.values(res.state.members)
      .filter((m) => m.role === 'group_leader' || m.role === 'mutawwif')
      .map((m) => m.pubKey.toLowerCase());

    const mappedAdminIds = Array.from(
      new Set(
        nextAdminPubKeys
          .map((pk) => rpkToMemberId.get(pk))
          .filter((id): id is number => typeof id === 'number' && id > 0),
      ),
    );
    if (mappedAdminIds.length > 0) {
      patch.admins = mappedAdminIds;
    }

    if (patch.groupName !== undefined || patch.admins !== undefined) {
      meshStore.updateGroupMeta(gid, patch);
    }

    const adminChanged =
      nextAdminPubKeys.length !== prevAdmins.size ||
      nextAdminPubKeys.some((pk) => !prevAdmins.has(pk));
    const keyRotated = res.state.keyVer > prevKeyVer;

    if (adminChanged || keyRotated) {
      const strings = t(useAppStore.getState().language);
      const noticeParts: string[] = [];
      if (adminChanged) noticeParts.push(strings.rosterAdminUpdated);
      if (keyRotated) noticeParts.push(strings.rosterKeyRotated.replace('{version}', String(res.state.keyVer)));
      this.callbacks?.onMessageReceived({
        id: `roster_${gid}_${res.state.ver}_${now}`,
        senderId: from,
        senderName: useMeshLinkStore.getState().members[from]?.name ?? `Member #${from}`,
        type: 'system',
        groupId: gid,
        thread: groupThreadId(gid),
        text: noticeParts.join(' '),
        timestampMs: now,
        hopCount: hops,
        verifiedSignature: true,
      });
    }
  }

  // ------------------------------------------------------------------ receiving
  private async handleNativePayload(ev: NativePayloadEvent) {
    if (!this.running) return;
    if (String(ev.channel)==='private-range-v1') {
      if(process.env.EXPO_PUBLIC_SMARTPATH_ROUTE_QA==='1' && (ev.transport==='lan_udp'||ev.transport==='ble'))
        this.publicChannel?.onPrivateRange?.(ev.dataBase64,ev.transport,ev.peerId);
      return;
    }
    if (ev.channel === 'live') {
      await this.handleLivePayload(ev.dataBase64);
      return;
    }
    if (ev.channel !== 'mesh') {
      if (this.group) await this.handleLegacyPayload(ev.channel, ev.dataBase64);
      return;
    }
    // Unified mesh (flag off in this build): its frames ride on this channel as {"um":1,…} and are consumed here.
    if (UMESH_ENABLED && umeshRuntime.tryHandle(ev)) return;
    let frame: WireFrame | null = null;
    try {
      // B3.3 item 14: parseFrame plus the presence mark of a frame that crossed the internet.
      frame = parseRadioFrame(new TextDecoder().decode(base64ToBytes(ev.dataBase64)));
    } catch {
      frame = null;
    }
    if (!frame) return;
    const transport = (ev.transport ?? 'nearby') as TransportKind;
    p05WireQa('js-frame-parsed',frame.id,transport);
    await this.processFrame(frame, ev.peerId, transport, transport === 'nearby' ? ev.ingressToken ?? undefined : undefined);
  }

  /**
   * Review C02 processing order: authenticate FIRST, then touch duplicate/replay state.
   *  1. our own echoes are dropped without marking anything;
   *  2. an id already ACCEPTED for our group is a duplicate — only an authenticated copy may cancel our pending relay;
   *  3. a foreign frame seen before (same id AND same whole-envelope fingerprint) is a foreign duplicate;
   *  4. own group: signature → decrypt → body validation (H08) → wire binding (C01) → replay window → accepted;
   *  5. public Nearby / foreign: separate bounded cache; one atomic budget admission keeps the neighbour id (C03).
   */
  private async processFrame(frame: WireFrame, peerId: string | undefined, transport: TransportKind, ingressToken?: string): Promise<void> {
    if (!this.running || !this.profile) return;
    const trace = frame.ch === 'chat' || frame.ch === 'friend_carry' ? startP05ReceiveTrace(frame.id) : undefined;
    const now = Date.now();
    if (peerId && transport !== 'internet') {
      this.crowdPeers.note(peerId, now);
    }
    // 1.4.0 / 11.9.0 (t576u/t577u): every frame heard proves its sender (and the neighbour that handed it over) is around.
    // The Chats count and friends' online dots read this, not only the active group's hellos.
    if (frame.o !== this.profile.memberId) {
      const live = useLivePresenceStore.getState();
      // B3.3 item 14: a frame that crossed the internet counts as an internet hearing, even over LAN / Bluetooth.
      live.noteSender(frame.o, now, hopsTravelled(frame), presenceTransport(frame, transport));
      if (peerId && transport !== 'internet') live.noteNeighbour(peerId, now, transport);
    }
    if (transport === 'internet' && frame.rt && this.friendBridgeKeys.has(frame.rt)) {
      await this.processFriendBridge(frame, now);
      return;
    }
    if (frame.ch === 'friend_carry') {
      await this.processFriendCarry(frame, peerId, transport, now, ingressToken, trace);
      return;
    }
    if (transport === 'internet') this.cancelDeferredUpload(frame.id);
    if (frame.o === this.profile.memberId) return;
    const env = frame.env as SignedMeshEnvelope;

    if (this.seenFrames.has(frame.id, now)) {
      const pending = this.pendingRelays.get(frame.id);
      if (pending && !pending.isForeign && this.group && frameMatchesEnvelope(frame, env)) {
        if (await zeroTrustSecurity.verifySignatureOnly(env, this.group.groupKeyBase64)) this.handlePendingRelayDuplicate(frame.id, frame.ttl);
      }
      if (peerId) this.peerScores.noteFrame(peerId, false, now);
      return;
    }
    const fp = envelopeFingerprint(env);
    if (!fp) return;
    // B3.4 D16: own-group verification comes first. A seenForeign hit (an unauthenticated cache) can never pre-empt it,
    // so a copy marked as foreign can never make this phone drop the genuine own-group frame.
    if (this.group && frameMatchesEnvelope(frame, env) && !this.knownOwnReject(frame.id, env, fp, now)) {
      trace?.('rx-own-check');
      const ownVerified = await zeroTrustSecurity.verifySignatureOnly(env, this.group.groupKeyBase64);
      trace?.('rx-own-done');
      if (ownVerified) {
        await this.processOwnFrame(frame, env, peerId, transport, now);
        return;
      }
      this.noteOwnReject(frame.id, env, fp, now);
    }
    if (this.seenForeign.hasSame(frame.id, fp, now)) {
      trace?.('rx-duplicate');
      if (this.pendingRelays.get(frame.id)?.isForeign) this.handlePendingRelayDuplicate(frame.id, frame.ttl);
      if (peerId) this.peerScores.noteFrame(peerId, false, now);
      return;
    }

    const relay = frame.ttl > 0 ? { ...frame, ttl: frame.ttl - 1 } : null;

    // RoamMesh public Nearby frames: never offered to or accepted from the internet bridge, never DTN-cached,
    // radio-relayed only with a short TTL under the community-relay switch.
    let publicVerified = false;
    if (env.senderId === frame.o && frame.ch === 'chat' && frameMatchesEnvelope(frame, env)) {
      trace?.('rx-public-check');
      publicVerified = await zeroTrustSecurity.verifySignatureOnly(env, PUBLIC_NEARBY_KEY);
      trace?.(publicVerified ? 'rx-public-pass' : 'rx-public-reject');
    }
    if (publicVerified) {
      if (transport === 'internet') return;
      if (frame.t0 === 0) {
        const token = transport === 'nearby' ? this.liveIngressToken(ingressToken) : undefined;
        const pub = this.publicChannel;
        if (!token || !pub?.onDirectMedia || !this.directMediaIngress.accept(token, now)) {
          communicationQa('media_direct_ingress',frame.id,0,!token ? 2 : !pub?.onDirectMedia ? 3 : 4);
          return;
        }
        this.seenForeign.add(frame.id, fp, now);
        if (!zeroTrustSecurity.acceptFresh(env)) {
          communicationQa('media_direct_ingress',frame.id,0,5);
          return;
        }
        try {
          const body = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(env, pub.keyBase64)));
          communicationQa('media_direct_ingress',frame.id,0,1);
          pub.onDirectMedia(body, token, communicationQaEnabled ? frame.id : undefined);
        } catch { communicationQa('media_direct_ingress',frame.id,0,6); }
        return;
      }
      // Signature verification awaited above. A concurrent carrier may already have admitted the exact envelope.
      if (this.seenForeign.hasSame(frame.id, fp, now)) {
        trace?.('rx-duplicate');
        return;
      }
      if (!this.publicIngress.accept(peerId, frame.o, now)) {
        // R6: the anonymous budget is full — a friend's frame ADDRESSED TO US still gets its own bounded lane.
        await this.admitFriendLane(frame, env, fp, peerId, now, transport, ingressToken, trace);
        return;
      }
      this.seenForeign.add(frame.id, fp, now);
      if (!zeroTrustSecurity.acceptFresh(env)) return;
      trace?.('rx-replay-pass');
      // 11.6.0 (t470u): People nearby — decrypt the shared SmartPath public channel only when it is switched on.
      const pub = this.publicChannel;
      let pubBody: unknown = null;
      if (pub) {
        try {
          trace?.('rx-open-start');
          pubBody = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(env, pub.keyBase64, trace)));
          trace?.('rx-open-done');
        } catch {
          pubBody = null;
        }
        if (!pubBody || typeof pubBody !== 'object' || Array.isArray(pubBody)) return;
      }
      // In the pilot, classic private text/receipts may be delivered to their direct endpoint.
      // They cannot bypass the signed Courier relay grant through the public relay fallback.
      const publicBody = pubBody as { fdm?: unknown; fdr?: unknown } | null;
      const publicCarryAllowed = !consentMeshRelayEnabled ||
        (!!publicBody && publicBody.fdm !== 1 && publicBody.fdr !== 1);
      if (relay && publicCarryAllowed && this.communityRelayEnabled && volunteerRadioAllowed()) {
        const ttl = Math.min(relay.ttl, PUBLIC_NEARBY_TTL - 1);
        if (ttl > 0) this.scheduleRelay({ ...relay, ttl }, frame.ttl, true, { ingress: peerId });
      }
      if (pub && pubBody) {
        try {
          if (frame.pc === 1 && frame.t0 === 1 && frame.ttl === 1 && !frame.ix &&
              env.ciphertextBase64.length <= FRIEND_CONTROL_LIMIT.maxCiphertextBase64 &&
              Math.abs(now - env.timestampMs) <= 120000 &&
              pub.onPrivateFriendBox?.(pubBody, env.senderId, now, transport, this.liveIngressToken(ingressToken),
                () => this.admitOpenedFriendControl(pubBody as object, peerId, now))) return;
          trace?.('rx-dispatch');
          friendWireQa('dm_wire_received',pubBody,frame.id,transport);
          pub.onBody(pubBody, env.senderId, hopsTravelled(frame), frame.id, transport, this.liveIngressToken(ingressToken));
        } catch {
          /* never break the receive loop */
        }
      }
      return;
    }

    // B3.4 task A (device D1): a member's frame for another of the user's own groups (not the open one) is carried to
    // the internet under Help my groups too. Its radio handling below is unchanged.
    const otherOwn = await this.carryOtherOwnGroupFrame(frame, env, peerId, transport, now);
    // B3.4 review: another of the user's groups' beacon_relay that was not read here (it came from the internet) is
    // gated as emergency location (never a weaker gate).
    const emergency = otherOwn ? otherOwn.emergency : frame.ch === 'beacon_relay' && this.isOtherOwnGroupTag(frame.rt);

    // Foreign-group (community relay): opaque ciphertext, NEVER decrypted or displayed, validated for shape/size/clock only.
    // Budget + battery/channel guard run BEFORE the DTN cache or the internet bridge see the frame.
    this.seenForeign.add(frame.id, fp, now);
    // B3.4: other groups' frames are carried under Offline community relay; their SOS label under Emergency relay
    // (which works without community relay, within the foreign SOS limiter). Nothing is admitted unless some path
    // (radio or internet) could carry it.
    const sosLabel = isSosChannel(frame.ch);
    const fromRadio = transport !== 'internet';
    const couldCarry = (sosAdmitted: boolean) =>
      carryAllowed({ source: 'foreign', ch: frame.ch, sosAdmitted, path: 'radio' }) ||
      (fromRadio && carryAllowed({ source: 'foreign', ch: frame.ch, sosAdmitted, path: 'internet' }));
    if (couldCarry(sosLabel) && isValidForeignEnvelopeShape(frame, now)) {
      if (peerId) this.peerScores.noteFrame(peerId, true, now);
      const foreignCtx = {
        communityRelayEnabled: this.communityRelayEnabled || sosLabel,
        batteryPct: this.localBatteryPct,
        charging: this.localCharging,
      };
      if (!shouldRelayForeignChannel(frame.ch, foreignCtx)) return;
      // Review C03: ONE atomic admission (consumes the budget now, with the immediate neighbour's identity) instead of a
      // dry-run peek; the scheduled relay does not charge again.
      const ingress = peerId ?? (transport === 'internet' ? 'internet' : String(transport));
      if (!this.foreignRelayBudget.allow(frame.ch, frame.o, estimateWireFrameBytes(relay ?? frame), now, { neighbourId: ingress, groupHash: frame.rt })) return;
      // B3.3 item 11: SOS priority for another group's (unauthenticated) SOS label only within the rate / size limit.
      const sosPriority = (frame.ch === 'sos' || frame.ch === 'sos_cancel') && this.foreignSosLimiter.admit(frame.o, estimateWireFrameBytes(relay ?? frame), now);
      if (transport !== 'internet') {
        this.offerRelayedToInternet(frame, 'foreign', peerId, sosPriority, now, undefined, emergency);
      }
      if (relay && this.radioCarryAllowed(relay, true, { sosPriority, emergency })) {
        this.dtnCache.add(relay, true, now, { ingressPeer: peerId, sosAdmitted: sosPriority });
        this.scheduleRelay(relay, frame.ttl, true, { admitted: true, ingress: peerId, sosPriority, emergency });
      }
    }
  }

  /**
   * B3.4 task A (device D1): Help my groups covers every group the user holds the key for, not only the open one. A
   * frame whose routing tag names another of the user's groups, that authenticates under that group's key and carries
   * a well-formed body, is offered to the internet bridge as relayed own-group traffic (offerRelayedToInternet: Help my
   * groups, then the bridge's consent, Stop All, battery and allowance gates). It is not shown here and marks no replay
   * state (the open group's receive path is untouched). Returns null when the frame is not one of the user's other
   * groups'; otherwise whether it is a member's emergency beacon (B3.4 review: Emergency relay on the radio too).
   */
  private async carryOtherOwnGroupFrame(frame: WireFrame, env: SignedMeshEnvelope, peerId: string | undefined, transport: TransportKind, now: number): Promise<{ emergency: boolean } | null> {
    if (transport === 'internet' || !frame.rt) return null;
    const group = this.otherOwnGroupForTag(frame.rt, now);
    if (!group) return null;
    if (!frameMatchesEnvelope(frame, env) || !(await zeroTrustSecurity.verifySignatureOnly(env, group.groupKeyBase64))) return null;
    // B3.4 review: a beacon_relay frame of one of the user's groups that cannot be read is treated as emergency
    // location, so the radio path below asks Emergency relay too (never a weaker gate).
    const unread = { emergency: frame.ch === 'beacon_relay' };
    if (!zeroTrustSecurity.withinClockWindow(env.timestampMs, now)) return unread;
    let body: Body;
    try {
      body = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(env, group.groupKeyBase64))) as Body;
    } catch {
      return unread;
    }
    // Review H08 / C01, as for the open group: a malformed body or a rewritten channel / hop budget is not carried.
    if (!body || typeof body !== 'object' || Array.isArray(body)) return unread;
    if (checkWireBinding(frame, body) === 'bad') return unread;
    const emergency = frame.ch === 'beacon_relay' && this.beaconRelayIsEmergency(body, group.groupKeyBase64);
    if (frame.ch === 'media_hd' || frame.ch === 'hist_sync') return { emergency };
    const isSos = frame.ch === 'sos' || frame.ch === 'sos_cancel';
    this.offerRelayedToInternet(frame, 'own', peerId, isSos, now, typeof body.id === 'string' ? body.id : undefined, emergency);
    return { emergency };
  }

  /** Today's and yesterday's routing tags of the user's groups other than the open one (cached per day and list). */
  private otherGroupTags: { day: number; groups: readonly MeshGroup[]; activeId: string | null; byTag: Map<string, MeshGroup> } | null = null;
  private otherOwnGroupForTag(rt: string, now: number): MeshGroup | null {
    const groups = useMeshStore.getState().groups;
    const day = utcDayIndex(now);
    const activeId = this.group?.groupId ?? null;
    const c = this.otherGroupTags;
    if (!c || c.day !== day || c.groups !== groups || c.activeId !== activeId) {
      const byTag = new Map<string, MeshGroup>();
      const reserved = nearbyChannelKeyBase64();
      for (const g of groups) {
        if (!g || g.groupId === activeId || typeof g.groupKeyBase64 !== 'string' || g.groupKeyBase64 === '' || g.groupKeyBase64 === reserved) continue;
        if (this.group && g.groupKeyBase64 === this.group.groupKeyBase64) continue;
        byTag.set(routingTagFor(g.groupKeyBase64, day), g);
        byTag.set(routingTagFor(g.groupKeyBase64, day - 1), g);
      }
      this.otherGroupTags = { day, groups, activeId, byTag };
    }
    return this.otherGroupTags!.byTag.get(rt) ?? null;
  }

  /** Own-group frame whose signature already verified (see processFrame). */
  /**
   * Port of RoamMesh 01B R6 (see FriendLaneGuard). The outer signature already verified; the public channel key is
   * shared, so this decrypt is cheap. Only a friend DM / receipt to OUR user id is admitted, under its own limits;
   * delivered locally and never relayed, cached or bridged (it is for us). Everything else stays refused, as before.
   */
  private admitOpenedFriendControl(control: object, peerId: string | undefined, now: number): boolean {
    const chat = useFriendChatStore.getState();
    const waiting = Object.values(chat.pendingReqs).some(row => row.expiresAt >= now) ||
      Object.values(chat.pendingAcks).some(ack => ack.replyKey && ack.until >= now);
    return this.controlIngress.admit(peerId, now, control, waiting);
  }

  private async admitFriendLane(frame: WireFrame, env: SignedMeshEnvelope, fp: string, peerId: string | undefined, now: number, transport?: TransportKind, ingressToken?: string, trace?: P05ReceiveTrace): Promise<void> {
    const pub = this.publicChannel;
    if (!pub) return;
    trace?.('rx-lane');
    const directControl = hopsTravelled(frame) === 1 && frame.ttl > 0 && !frame.ix &&
      transport !== 'internet' && typeof env.ciphertextBase64 === 'string' &&
      env.ciphertextBase64.length <= FRIEND_CONTROL_LIMIT.maxCiphertextBase64;
    const hinted = frame.pc === 1;
    if (hinted && (!directControl || !Number.isFinite(env.timestampMs) || Math.abs(now - env.timestampMs) > 120000)) return;
    let scopedRequest: string | undefined;
    if (hinted) {
      if (this.inspectedControls.hasSame(frame.id, fp, now) || !this.controlIngress.mayInspect(peerId,now)) return;
      const direct = transport === 'nearby' && frame.ttl === 1 && frame.t0 === 1
        ? this.liveIngressToken(ingressToken) : undefined;
      const eligibility = pub.friendContinuationAdmission?.(direct,now,{
        frameId:frame.id, tag:frame.fc, authorizeTag:() => this.controlIngress.authorizeTagCheck(peerId,now),
      });
      const permit = direct ? eligibility?.permit : undefined;
      if (permit && this.controlIngress.inspectContinuation(peerId,now,permit.endpointKey)) {
        scopedRequest = permit.requestId;
      } else if (!this.controlIngress.inspect(peerId,now,eligibility?.reserved)) return;
      // Reserve before awaiting decryption; concurrent copies cannot multiply inspection work.
      this.inspectedControls.add(frame.id, fp, now);
    } else if (this.friendLaneRejected.hasSame(frame.id, fp, now)) {
      trace?.('rx-lane-known-reject');
      return;
    }
    const open = async (): Promise<unknown> => {
      trace?.('rx-open-start');
      const body: unknown = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(env, pub.keyBase64, trace)));
      trace?.('rx-open-done');
      return body;
    };
    const generation = this.startGeneration;
    const channel = this.publicChannelGeneration;
    const pending = hinted ? open() : this.friendLane.openOnce(
      JSON.stringify([generation,channel,frame.id,fp]),
      JSON.stringify([transport,this.liveIngressToken(ingressToken),frame.ttl]),
      peerId,now,open,
    );
    if (!pending) {
      trace?.(pending === null ? 'rx-duplicate' : 'rx-lane-budget');
      return;
    }
    let body: unknown;
    try {
      body = await pending;
    } catch {
      if (!hinted) this.friendLaneRejected.add(frame.id, fp, now);
      return;
    }
    if (!this.running || this.startGeneration !== generation || this.publicChannelGeneration !== channel ||
        (ingressToken && transport === 'nearby' && !this.liveIngressToken(ingressToken)) ||
        (!hinted && this.seenForeign.hasSame(frame.id, fp, now))) return;
    const control = directControl ? provisionalControl(body, this.getNearbySenderId(now)) : null;
    if (scopedRequest !== undefined &&
        (!control || !('frBox' in control) || control.frBox !== 'reply' ||
          !this.liveIngressToken(ingressToken) ||
          pub.friendContinuationAdmission?.(ingressToken,Date.now(),{requestId:scopedRequest}).permit?.requestId !== scopedRequest)) return;
    if (control) {
      if (!this.admitOpenedFriendControl(control, peerId, now)) return;
      body = control;
    } else {
      const mine = [profileIdentity.userId(), this.profile?.userId];
      if (hinted) return;
      if (!mine.some(id => id && isFriendTrafficTo(body, id))) {
        this.friendLaneRejected.add(frame.id, fp, now);
        return;
      }
      if (!this.friendLane.accept(peerId, now)) return;
    }
    this.seenForeign.add(frame.id, fp, now);
    if (!zeroTrustSecurity.acceptFresh(env)) return;
    try {
      const token = this.liveIngressToken(ingressToken);
      if (control && pub.onPrivateFriendBox?.(control, env.senderId, now, transport, token,
        scopedRequest === undefined ? true : {requestId:scopedRequest})) return;
      if (scopedRequest !== undefined) return;
      trace?.('rx-dispatch');
      friendWireQa('dm_wire_received',body,frame.id,transport);
      pub.onBody(body, env.senderId, hopsTravelled(frame), frame.id, transport, token);
    } catch { /* The inner handler owns authentication and policy. */ }
  }

  private async processOwnFrame(frame: WireFrame, env: SignedMeshEnvelope, peerId: string | undefined, transport: TransportKind, now: number): Promise<void> {
    const group = this.group;
    if (!group) return;
    let body: Body;
    try {
      body = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(env, group.groupKeyBase64))) as Body;
    } catch {
      return;
    }
    // Review H08: the decrypted body is validated BEFORE the frame may enter DTN, relay or the internet bridge.
    if (this.group !== group || !body || typeof body !== 'object' || Array.isArray(body)) return;
    // Review C01: a relay that rewrote the channel or raised the hop budget is rejected (nothing is marked as seen,
    // so the genuine copy still gets through).
    const binding = checkWireBinding(frame, body);
    if (binding === 'bad') return;
    delete (body as Record<string, unknown>)[WIRE_BINDING_KEY];
    // Preserve relaying of opaque scoped ciphertext without redistributing older addressed plaintext.
    if (addressedContentChannels.has(frame.ch) && (body.to !== undefined || body.audience !== undefined) &&
        !canSendGroupAudience(body, group.groupId)) return;
    // Replay window + nonce, marked only now that the frame is authentic and well-formed.
    this.seenFrames.add(frame.id, now);
    if (!zeroTrustSecurity.acceptFresh(env)) return;
    if (peerId) {
      this.peerScores.noteFrame(peerId, true, now);
      if (frame.ch === 'ack') this.peerScores.noteAcked(peerId, now);
    }
    const relay = frame.ttl > 0 ? { ...frame, ttl: frame.ttl - 1 } : null;
    const directOnly = frame.ch === 'media_hd' || frame.ch === 'hist_sync';
    const isSos = frame.ch === 'sos' || frame.ch === 'sos_cancel';
    // B3.4 review: a relayed SOS / stillness beacon is a member's emergency location (Emergency relay on every hop).
    // B3.4 task D (device defect (c)): so is an ack of a member's SOS, so the SOS sender learns who has the alert.
    if (frame.ch === 'sos' && typeof body.id === 'string') this.groupSosIds.add(body.id, now);
    const emergency = (frame.ch === 'beacon_relay' && this.beaconRelayIsEmergency(body, this.group.groupKeyBase64)) ||
      (frame.ch === 'ack' && ackCoversOnlySos(body, (id) => this.groupSosIds.has(id, now)));
    if (!directOnly && transport !== 'internet') {
      this.offerRelayedToInternet(frame, 'own', peerId, isSos, now, typeof body.id === 'string' ? body.id : undefined, emergency);
    }
    // B3.4 (owner decision 2026-12-03): passing another member's frame on (flood, DTN carry) is Offline group relay
    // (a member's SOS or emergency beacon: Emergency relay); it never decides whether this phone receives the message.
    const fromInternet = transport === 'internet';
    if (!directOnly && relay && this.radioCarryAllowed(relay, false, { fromInternet, emergency })) {
      this.dtnCache.add(relay, false, now, { ingressPeer: peerId, emergency });
      this.scheduleRelay(relay, frame.ttl, false, { ingress: peerId, fromInternet, emergency });
    }
    this.rememberForCatchup(frame, body, now);
    if (typeof body.id === 'string') this.dtnCache.indexBody(frame.id, body.id);
    const hops = hopsTravelled(frame);
    // rm-ie-v1: the sidecar is read only from the outer body of own-group chat frames (never from e2e plaintext).
    let ie: InboundIe | undefined;
    if (frame.ch === 'chat' && IE_BODY_KEY_LITERAL in body) {
      try {
        if (!this.ie && this.ieStarting && !body.smazB64) await this.ieStarting.catch(() => undefined);
        ie = this.ie?.takeInbound(body, binding === 'ok');
      } catch {
        ie = undefined;
      }
    }
    try {
      await this.deliver(frame.ch, body, env, hops, transport, now, ie, presenceTransport(frame, transport));
    } catch {
      /* a bad body never breaks the receive loop */
    }
  }

  private async deliver(ch: MeshChannel, body: Body, env: SignedMeshEnvelope, hops: number, transport: TransportKind, now: number, ie?: InboundIe, heardVia?: TransportKind) {
    const from = env.senderId;
    // B3.3 item 14: presence (member hearings) uses the presence transport; everything else the real one.
    const via: TransportKind = heardVia ?? transport;
    if (ch === 'interop') {
      // v11.3.1-interop: opaque foreign PUBLIC packet tunnelled by a member's gateway. Only used when the user turned a
      // linked network on (the handler is null otherwise). Our normal relay already re-floods the frame.
      if (from !== (this.profile?.memberId ?? 0)) {
        try {
          this.interopHandler?.(body, now);
        } catch {
          /* never break delivery */
        }
      }
      return;
    }
    if (ch === 'beacon_relay') {
      // The relaying phone itself is in reach too.
      this.noteHeard({ memberId: from, lastHeardMs: now, hops, transport: via });
      this.handleRelayedBeacon(body, hops, now, via);
      return;
    }
    const name = typeof body.senderName === 'string' ? body.senderName : typeof body.name === 'string' ? body.name : undefined;
    const link = useMeshLinkStore.getState();
    const pk = ch === 'hello' && isPublicKey(body.pk) ? body.pk : undefined;
    const rpk = ch === 'hello' && isRosterPublicKeyHex(body.rpk) ? body.rpk.toLowerCase() : undefined;
    const av = ch === 'hello' && typeof body.av === 'string' ? body.av.slice(0, 16) : undefined;
    const phone = ch === 'hello' ? parseHelloPhone(body.ph) : undefined;
    const jm = ch === 'hello' ? parseJoinMethod(body.jm) : undefined;
    const jat = ch === 'hello' && typeof body.jat === 'number' && Number.isFinite(body.jat) ? body.jat : undefined;
    const med = ch === 'hello' ? parseHelloMedical(body.med) : undefined;
    const role = ch === 'hello' && (body.role === 'leader' || body.role === 'member' || body.role === 'elderly') ? body.role : undefined;
    const prevMember = link.members[from];
    if (ch === 'hello') this.gateways.noteMember(from, body.gw === 1, now);
    if (ch === 'hello') this.engineCaps?.note(from, body.ief, now);
    const announceJoin = ch === 'hello' && from !== (this.profile?.memberId ?? 0) && shouldAnnounceJoin(prevMember, jm, jat, now);
    this.noteHeard({ memberId: from, name, lastHeardMs: now, hops, transport: via, pk, rpk, av, phone, jm, jat, med, role, batteryPct: typeof body.batt === 'number' ? body.batt : typeof body.battery === 'number' ? body.battery : undefined });
    if (announceJoin && jm && this.group) {
      const strings = t(useAppStore.getState().language);
      const who = name ?? `Member #${from}`;
      const tpl = jm === 'qr' ? strings.joinedViaQrNotice : jm === 'code' ? strings.joinedViaCodeNotice : strings.joinedViaInviteNotice;
      this.callbacks?.onMessageReceived({
        id: `join_${this.group.groupId}_${from}_${jat ?? now}`,
        senderId: from,
        senderName: who,
        type: 'system',
        groupId: this.group.groupId,
        thread: groupThreadId(this.group.groupId),
        text: tpl.replace('{name}', who),
        timestampMs: now,
        hopCount: hops,
        verifiedSignature: true,
      });
    }
    if (name) this.callbacks?.onMemberNamed?.(from, name);
    const selfId = this.profile?.memberId ?? 0;

    if (ch === 'hello') {
      // Their photo changed (or we never got it): ask for it, at most once a minute.
      if (av && av !== (useAvatarStore.getState().members[from]?.h ?? '') && now - (this.avatarReqAt.get(from) ?? 0) > 60_000) {
        this.avatarReqAt.set(from, now);
        void this.transmit('avatar_req', { to: from });
      }
      // Peer advertises an older roster version: push our signed event log (max once per 30s per peer).
      if (this.group && typeof body.rver === 'number' && Number.isInteger(body.rver) && body.rver >= 0) {
        const localLog = rosterSyncBridge.getEventLog(this.group.groupId);
        const localVer = rosterSyncBridge.getRosterState(this.group.groupId)?.ver ?? 0;
        if (localLog.length > 0 && localVer > body.rver && now - (this.rosterSyncAt.get(from) ?? 0) >= ROSTER_SYNC_COOLDOWN_MS) {
          this.rosterSyncAt.set(from, now);
          void this.broadcastRosterEvents(this.group.groupId, localLog);
        }
      }
      return;
    }
    if (ch === 'roster') {
      const gid = typeof body.gid === 'string' ? body.gid : this.group?.groupId;
      if (!gid || !isRosterEventArray(body.events)) return;
      await this.handleIncomingRosterEvents(gid, body.events, from, hops, now);
      return;
    }
    if (ch === 'avatar') {
      if (!isAvatarChunk(body)) return;
      const b64 = this.avatarAssembler.accept(from, body, now);
      if (b64) {
        const uri = await mediaStore.saveBinary(`avatar_${from}_${body.h}`, 'jpg', b64);
        if (uri) useAvatarStore.getState().setMember(from, { h: body.h, uri });
      }
      return;
    }
    if (ch === 'avatar_req') {
      if (parseTo(body.to) === selfId) void this.publishAvatar(true);
      return;
    }
    if (ch === 'typing') {
      const to = parseTo(body.to);
      if (!isVisibleTo(from, to, selfId)) return;
      useChatStore.getState().setTyping(from, threadFor(from, to, selfId), now + 6000);
      return;
    }
    if (ch === 'read') {
      if (!isReadBody(body) || body.from !== from) return;
      const publicIds = body.for.filter(id => useMeshStore.getState().messages.some(message =>
        message.id === id && message.groupId === this.group?.groupId && message.toId === undefined));
      useChatStore.getState().addReadBy(publicIds, from);
      for (const id of publicIds) {
        const pending = link.outbox.find(item => item.msgId === id);
        if (!pending || addressedOutboxRecipient(pending.body) === undefined) link.ack(id, from, now);
      } // read implies delivered
      return;
    }
    if (ch === 'ack') {
      if (!isAckBody(body)) return;
      for (const id of body.for) {
        const pending = link.outbox.find(item => item.msgId === id);
        if (!pending || addressedOutboxRecipient(pending.body) === undefined) link.ack(id, from, now);
      }
      return;
    }
    if (ch === 'sos_cancel') {
      // B3.4 task D: remembered with its sender, also when it arrives before the SOS frame (unordered replay).
      if (typeof body.id === 'string') link.cancelIncomingSos(body.id, from, now);
      this.callbacks?.onMessageReceived({
        id: `sosx_${body.id}`, senderId: from, senderName: name ?? `Member #${from}`, type: 'system',
        text: `${name ?? 'A member'} is safe now — SOS cancelled.`, timestampMs: now, hopCount: hops, verifiedSignature: true,
      });
      return;
    }

    const msgId = typeof body.id === 'string' ? body.id : '';
    // 1.1.3: people I blocked in this group are not shown or notified (their frames were still relayed above).
    if (richChatEngine.isBlockedSender(from, ch)) return;
    // v10.2 private messages: relayed by everyone (already done above), shown and ACKed only by the recipient.
    const to = parseTo(body.to);
    if (!isVisibleTo(from, to, selfId)) return;
    let e2e = false;
    if (addressedContentChannels.has(ch) && (body.to !== undefined || body.audience !== undefined)) {
      const opened = this.openPrivateGroupBody(body, from, ch === 'media_hd' ? 'hd' : ch as AudienceKind);
      if (!opened) return;
      body = { ...opened, id: msgId, to, sentMs: body.sentMs };
      e2e = true;
    }
    if ('guardianPacket' in body) {
      if (e2e && (ch === 'sos' || ch === 'chat_ctrl') &&
          (GUARDIAN_STATUS_V1_ENABLED || GUARDIAN_MANUAL_EMERGENCY_ENABLED)) {
        await this.guardian.receive(from, body.guardianPacket, msgId, ch, now);
      }
      return;
    }
    // ACK every copy of an ackable message (rate-limited), so the sender's retries stop and ticks update. B3.3: only
    // once it could be read here (a sealed DM was opened above).
    const referenceId = ch === 'chat_ctrl' ? body.tid : ch === 'chat' ? body.capFor : undefined;
    if (typeof referenceId === 'string') {
      const source = useMeshStore.getState().messages.find(message => message.id === referenceId);
      if (source && source.groupId !== this.group?.groupId) return;
      if (source?.toId !== undefined && (!e2e || !canReuseGroupContent(to, source, from))) return;
      if (e2e && !source) return;
      if (ch === 'chat' && (!source || source.senderId !== from || source.type !== 'voice')) return;
    }
    if (ch === 'chat_ctrl' && e2e && typeof body.audienceRead === 'string') {
      const source = useMeshStore.getState().messages.find(message => message.id === body.audienceRead &&
        message.groupId === this.group?.groupId && message.senderId === selfId && message.toId === from && message.e2e);
      if (source) {
        useChatStore.getState().addReadBy([source.id], from);
        link.ack(source.id, from, now);
      }
      return;
    }
    if (ch === 'chat_ctrl' && e2e && typeof body.audienceAck === 'string') {
      const pending = link.outbox.find(item => item.msgId === body.audienceAck);
      if (pending && !pending.guardian && addressedOutboxRecipient(pending.body) === from) link.ack(pending.msgId, from, now);
      return;
    }
    if (ch === 'chat_ctrl' && body.k === 'del') {
      const ctrl = parseChatCtrlBody({ ...body, id: msgId || body.id, to: body.to ?? to });
      if (ctrl?.k === 'del') {
        const orig = useMeshStore.getState().messages.find((m) => m.id === ctrl.tid);
        await this.applyIncomingDelete(ctrl, from, orig, to, selfId, now);
      }
      // A reliably re-sealed retry must reach the deletion handler again. Frame and ACK rate limits still apply.
      return;
    }
    // G-R1: a group text (not a voice caption) is ACKed only after it is durably stored (case 'chat' below, and for a
    // repeated copy at the dedup check), so Delivered never shows for a text this phone did not keep.
    // Gate C2 (2026-12-07): the same for a group photo and voice message (cases 'photo' and 'voice' below).
    // Stage 1 (owner directive 2026-12-07): the same for a roll-call row. Every other durable operation (edit, delete,
    // reaction, rich control, voice caption, anchor, Hajj sync) is ACKed by ackDurable once its effect is read back. An
    // SOS is ACKed at once after it is validated and its alert is raised (case 'sos'; never waits for storage). Only ping
    // and the test chime keep the immediate ACK, which means "authenticated and processed here", not "kept".
    const ackable = !!msgId && ACKED_CHANNELS.has(ch) && shouldAckMessage(from, to, selfId);
    const ackAfterStore = ackable && ((ch === 'chat' && typeof body.capFor !== 'string') || ch === 'photo' || ch === 'voice' || ch === 'rollcall');
    const ackEphemeral = ackable && (ch === 'ping' || ch === 'chime');
    // Gate M1: `sent` learns how many links the ACK reached (0 gives its AckLimiter slot back).
    const emitAck = (sent: (links: number | undefined) => void) => {
      if (e2e) {
        const ack = this.buildChatBody(this.newMsgId('ack'), { audienceAck: msgId }, from, 'chat_ctrl');
        if (ack) void this.transmit('chat_ctrl', ack.body).then(sent, () => sent(0));
        else sent(0);
      } else if (to === undefined) void this.sendAck([msgId]).then(sent, () => sent(0));
    };
    if (ackEphemeral && this.ackLimiter.shouldAck(msgId, now)) emitAck(this.ackOutcome(msgId, now));
    const thread = threadFor(from, to, selfId);
    const replyTo = body.re && typeof body.re === 'object' && typeof (body.re as Body).id === 'string'
      ? { id: String((body.re as Body).id), senderName: String((body.re as Body).senderName ?? ''), preview: String((body.re as Body).preview ?? '').slice(0, 120) }
      : undefined;
    const common = { thread, toId: to, e2e: to !== undefined ? e2e : undefined, replyTo, receivedMs: now };
    if (msgId && ch !== 'sos' && ch !== 'media_hd') {
      if (this.seenMessages.has(msgId, now)) {
        // A sender retry (its first ACK may have been lost): ACK again only what is stored, still rate-limited.
        if (ackAfterStore) await this.ackStoredText(msgId, emitAck);
        else if (ackable && !ackEphemeral) {
          // Stage 1: a durable operation is ACKed again once confirmed; one whose write failed is read back again.
          const pending = this.pendingDurable.get(msgId);
          if (pending || this.storedForAck.has(msgId, now)) await this.ackDurable(msgId, pending ?? CONFIRMED_OP, emitAck);
        }
        return;
      }
      this.seenMessages.add(msgId, now);
    }
    const quiet = this.callbacks?.isQuietMode?.() ?? false;
    const ts = typeof body.sentMs === 'number' ? Math.min(now, body.sentMs) : env.timestampMs;

    switch (ch) {
      case 'sos': {
        if (!isSosPayload(body)) return;
        // B3.4 task D: a cancelled SOS (cancel heard before, after a restart, or earlier in an unordered backlog
        // replay) never opens or re-opens an alert, a notification or a pin.
        if (link.isSosCancelled(body.id, from)) {
          link.noteCancelledSosHeard(body.id, from);
          this.seenMessages.add(body.id, now);
          return;
        }
        const isNew = !this.seenMessages.has(body.id, now);
        this.seenMessages.add(body.id, now);
        // 'last update' is the sender's time of this repeat, not when it reached this phone.
        link.upsertIncomingSos({ ...body, memberId: from, receivedMs: now, updatedMs: sosUpdatedAt(env.timestampMs, body.startedMs, now), hops, dismissed: false });
        // Stage 1: the SOS ACK ("Acknowledged by …" on the sender's card) means the validated alert is raised on this
        // phone now. It never waits for storage (the alert is live, not a durable delivery claim); a malformed or
        // cancelled copy raises nothing and is not ACKed. Every copy is still answered, at most once per 3 s.
        if (ackable && this.ackLimiter.shouldAck(msgId, now)) emitAck(this.ackOutcome(msgId, now));
        // Pin their last location on the radar / wayfinder.
        if (typeof body.lat === 'number' && typeof body.lng === 'number') {
          this.callbacks?.onAnchorReceived({
            id: `sos_${body.id}`, kind: 'meeting_point', label: `SOS: ${body.name}${body.landmark ? ` near ${body.landmark}` : ''}`,
            gateId: body.gateId, floor: 'G', coord: { lat: body.lat, lng: body.lng }, pinnedBy: body.name, timestampMs: now,
          } as PinnedAnchor);
        }
        if (isNew) {
          void notificationEngine.onIncoming({
            thread: GROUP_THREAD, isMine: false, kind: 'sos', senderName: body.name,
            text: `${body.landmark ? `Near ${body.landmark}. ` : ''}Battery ${body.battery}%. Tap to see where.`,
          });
          this.callbacks?.onMessageReceived({
            id: `sos_${body.id}`, senderId: from, senderName: body.name, type: 'system',
            text: `SOS — ${body.name} is lost.${body.landmark ? ` Near ${body.landmark}.` : ''} Battery ${body.battery}%.`,
            timestampMs: now, hopCount: hops, verifiedSignature: true,
          });
        }
        return;
      }
      case 'ping':
        return; // the ACK above is the answer
      case 'hist_sync': {
        const hist = parseHistSyncBody(body);
        if (!hist || from === selfId) return;
        if (hist.k === 'offer') {
          const have = new Set<string>([
            ...this.historyCache.recentIds(now),
            ...useMeshStore.getState().messages.map((m) => m.id),
          ]);
          const missing = findMissingIds(have, hist.ids);
          if (missing.length > 0 && canSendOffer(this.lastHistWantMs, now)) {
            this.lastHistWantMs = now;
            void this.transmit('hist_sync', { k: 'want', ids: missing, at: now });
          }
          return;
        }
        if (hist.k === 'want') void this.respondHistWant(hist.ids, now);
        return;
      }
      case 'chat_ctrl': {
        const ctrl = parseChatCtrlBody({ ...body, id: msgId || body.id, to: body.to ?? to });
        // Stage 1: a control whose message is not here yet is not ACKed and its id is forgotten, so the sender keeps it
        // pending (4 h expiry) and its retry is applied once the message arrives. A rejected control is never ACKed.
        if (!ctrl) {
          // 1.1.3 kinds (vote / pin / live / vo_open / mreq / status). Older phones reach this point too and drop them.
          const outcome: RichCtrlOutcome = richChatEngine.receiveCtrl({ ...body, id: msgId || body.id }, from, now) ?? { k: 'rejected' };
          if (outcome.k === 'missing') {
            if (msgId) this.seenMessages.delete(msgId);
            return;
          }
          if (!ackable || outcome.k === 'rejected') return;
          await this.ackDurable(msgId, outcome.k === 'ephemeral' ? CONFIRMED_OP : this.richCtrlOp(outcome), emitAck);
          return;
        }
        const orig = useMeshStore.getState().messages.find((m) => m.id === ctrl.tid);
        if (!orig && ctrl.k !== 'del') {
          if (msgId) this.seenMessages.delete(msgId);
          return;
        }
        if (ctrl.k === 'edit' && orig) {
          if (!canApplyEdit({ senderId: orig.senderId, ts: orig.timestampMs }, from, ctrl.at)) return;
          // An older edit (a resend after a newer one) never overwrites the newer text.
          if ((orig.editedAtMs ?? -Infinity) <= ctrl.at) useMeshStore.getState().editMessage(ctrl.tid, from, ctrl.txt, ctrl.at);
          if (ackable) await this.ackDurable(msgId, this.rowOp(ctrl.tid, ['text', 'editedAtMs', 'deletedForAll'], (m) => m.deletedForAll === true || (m.editedAtMs ?? -Infinity) >= ctrl.at), emitAck);
          return;
        }
        if (ctrl.k === 'react' && orig) {
          // Set or remove exactly as sent (never a toggle): a duplicate after a restart must not undo the reaction.
          if (!orig.deletedForAll) useMeshStore.getState().setReaction(ctrl.tid, from, ctrl.em, ctrl.rm === true);
          if (ackable) await this.ackDurable(msgId, this.rowOp(ctrl.tid, ['reactions', 'deletedForAll']), emitAck);
        }
        return;
      }
      case 'chat': {
        const meta = parseChatMeta(body);
        const decompressed = smazDecompress(base64ToBytes(String(body.smazB64 ?? '')));
        const senderName = name ?? `Member #${from}`;
        // A caption for a voice message (on-device speech-to-text or typed): attach, no extra bubble.
        if (typeof body.capFor === 'string') {
          // Review r2 P1: deleted for everyone is final. A caption that arrives after the delete is not written into the
          // tombstone; it is answered as superseded once the tombstone is on disk, so the sender stops retrying it.
          if (useMeshStore.getState().messages.find((m) => m.id === body.capFor)?.deletedForAll) {
            if (ackable) await this.ackDurable(msgId, this.rowOp(body.capFor, ['deletedForAll'], (m) => m.deletedForAll === true), emitAck);
            return;
          }
          useMeshStore.getState().setCaption(body.capFor, decompressed, body.capAuto === 1);
          if (ackable) await this.ackDurable(msgId, this.rowOp(body.capFor, ['text', 'captionAuto']), emitAck);
          return;
        }
        // Any failure between the dedup add above and a successful store hand-off (the engine open, the view-once save in
        // decorateIncoming, or the hand-off itself) forgets this id, so the sender's retry is processed again, stored and
        // only then ACKed. Deliberate early returns (an engine replay or decode failure) keep the id.
        let settled = false;
        let incoming: MeshMessage;
        let text = '';
        let engineText = '';
        try {
          const fallback =
            meta.loc ? `📍 ${meta.loc.label ?? `${meta.loc.lat.toFixed(5)}, ${meta.loc.lng.toFixed(5)}`}` :
            meta.contact ? `👤 ${meta.contact.name}` :
            meta.file ? `📎 ${meta.file.name}` :
            '';
          // rm-ie-v1: the engine text is used only when there is no usable smazB64 (no build sends such a body).
          let engine: { text: string; wireBytes: number } | null = null;
          if (ie && to === undefined && !decompressed && !meta.loc && !meta.contact && !meta.file && this.ie) {
            const r = await this.ie.openForDisplay({ ...ie, senderId: from, bodyId: msgId });
            if (r.kind === 'replay') { // the earlier copy was delivered
              settled = true;
              if (ackAfterStore) await this.ackStoredText(msgId, emitAck);
              return;
            }
            if (r.kind === 'fail') {
              settled = true;
              this.callbacks?.onMessageReceived({
                id: `ienodec_${msgId}`, senderId: from, senderName, type: 'system', thread,
                text: 'A message could not be shown on this phone.', timestampMs: now, hopCount: hops, verifiedSignature: true,
              });
              return;
            }
            engine = { text: r.text, wireBytes: r.wireBytes };
          }
          engineText = engine?.text ?? '';
          text = decompressed || engineText || fallback;
          const usedEngine = !decompressed && engine !== null;
          incoming = await richChatEngine.decorateIncoming(body, {
            id: msgId, senderId: from, senderName, type: 'text', text,
            compressedBytes: usedEngine && engine ? engine.wireBytes : base64ToBytes(String(body.smazB64 ?? '')).length,
            originalBytes: usedEngine ? new TextEncoder().encode(engineText).length : Number(body.origBytes) || undefined,
            timestampMs: ts, hopCount: hops, verifiedSignature: true, ...common,
            forwarded: meta.fwd,
            mentions: meta.mentions,
            expiresAtMs: meta.expSec ? ts + meta.expSec * 1000 : undefined,
            location: meta.loc,
            contact: meta.contact,
            file: meta.file,
          });
          this.callbacks?.onMessageReceived(incoming);
          settled = true;
        } finally {
          if (!settled && msgId) this.seenMessages.delete(msgId);
        }
        if (useMeshStore.getState().isDeletedMessage(msgId, this.group?.groupId, from, to)) return;
        // A signed friend packet travelling as a private group text is consumed by the friend layer, never stored here.
        // (Required lazily: FriendMeshProtocol imports this module.)
        if (ackAfterStore && incoming.type === 'text' && typeof incoming.text === 'string' &&
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            incoming.text.startsWith((require('@/engines/FriendMeshProtocol') as typeof import('@/engines/FriendMeshProtocol')).FRIEND_PACKET_PREFIX)) {
          this.storedForAck.add(msgId, now);
        }
        if (ackAfterStore) await this.ackStoredText(msgId, emitAck);
        void notificationEngine.onIncoming({ thread, isMine: false, kind: incoming.viewOnce ? 'photo' : 'text', senderName, text: incoming.viewOnce ? '📷 ×1' : text });
        // v11.2.0 elderly: read the message aloud in the user's language (queued, quiet-mode aware).
        const spoken = decompressed || engineText;
        if (spoken && !meta.file && !meta.contact && !incoming.viewOnce && !incoming.bulk) elderlyAnnouncer.offerText({ kind: 'text', id: msgId, senderName, text: spoken });
        // rm-ie-v1 shadow verification: smaz text is already shown; the engine copy only feeds counters (deferred).
        if (ie && to === undefined && decompressed && this.ie) {
          try {
            this.ie.observe({ ...ie, senderId: from, bodyId: msgId, expectedText: decompressed });
          } catch {
            /* counters only */
          }
        }
        return;
      }
      case 'voice': {
        const opus = typeof body.opusBase64 === 'string' ? body.opusBase64 : undefined;
        const senderName = name ?? `Member #${from}`;
        const durationSec = Number(body.durationSec) || 0;
        // Gate C2: as for a text, a failed save or store hand-off forgets this id, so the sender's retry is processed
        // again, stored and only then ACKed (never an ACK for a voice message this phone did not keep).
        let settled = false;
        let opusUri: string | undefined;
        try {
          opusUri = opus ? await mediaStore.saveText(msgId, 'opus64', opus) : undefined;
          this.callbacks?.onMessageReceived({
            id: msgId, senderId: from, senderName, type: 'voice',
            voiceDurationSec: durationSec, opusUri, opusBase64: opusUri ? undefined : opus, compressedBytes: Number(body.opusBytes) || undefined,
            timestampMs: ts, hopCount: hops, verifiedSignature: true, ...common,
          });
          settled = true;
        } finally {
          if (!settled && msgId) this.seenMessages.delete(msgId);
        }
        if (ackAfterStore) await this.ackStoredText(msgId, emitAck);
        // v11.2.0 live walkie: this clip was already heard live -> mark played, never replay it automatically.
        const liveSid = typeof body.liveSid === 'string' ? body.liveSid : undefined;
        if (liveSid && useLivePttStore.getState().heardSids[liveSid]) {
          useChatStore.getState().markPlayed(msgId);
          return;
        }
        // Normal mode: voice never auto-plays (strong vibration + notification; tap to listen).
        // v11.2.0 elderly mode: own-group voice plays by itself (default ON, setting), queued, quiet-mode aware.
        void notificationEngine.onIncoming({ thread, isMine: false, kind: 'voice', senderName, durationSec });
        if (!quiet && (opusUri || opus)) {
          elderlyAnnouncer.offerVoice(from, { kind: 'voice', id: msgId, senderName, opusUri, opusBase64: opusUri ? undefined : opus, durationSec });
        }
        const hdKey = JSON.stringify([this.group?.groupId, from, to, msgId, 'voice']);
        const pendingVoice = this.pendingHd.get(hdKey);
        if (pendingVoice) {
          this.pendingHd.delete(hdKey);
          if (this.group) await this.applyHdUpgrade(pendingVoice, from, to, this.group.groupId);
        }
        return;
      }
      case 'photo': {
        const jpg = typeof body.jpg === 'string' && body.jpg.length <= MAX_PHOTO_B64 ? body.jpg : undefined;
        if (!jpg) return;
        const senderName = name ?? `Member #${from}`;
        const cap = typeof body.cap === 'string' ? body.cap.slice(0, 300) : undefined;
        // Gate C2 (verifier probe C2-G2): the photo is ACKed only once it is saved and durably stored; a failed save
        // forgets this id, so the sender's retry is processed again.
        let settled = false;
        try {
          const imageUri = await mediaStore.saveBinary(msgId, 'jpg', jpg);
          this.callbacks?.onMessageReceived({
            id: msgId, senderId: from, senderName, type: 'photo', imageUri, imageW: Number(body.w) || undefined, imageH: Number(body.h) || undefined, text: cap,
            timestampMs: ts, hopCount: hops, verifiedSignature: true, mediaQuality: 'normal', ...common,
          });
          settled = true;
        } finally {
          if (!settled && msgId) this.seenMessages.delete(msgId);
        }
        if (ackAfterStore) await this.ackStoredText(msgId, emitAck);
        void notificationEngine.onIncoming({ thread, isMine: false, kind: 'photo', senderName, text: cap });
        const hdKey = JSON.stringify([this.group?.groupId, from, to, msgId, 'photo']);
        const pendingPhoto = this.pendingHd.get(hdKey);
        if (pendingPhoto) {
          this.pendingHd.delete(hdKey);
          if (this.group) await this.applyHdUpgrade(pendingPhoto, from, to, this.group.groupId);
        }
        return;
      }
      case 'media_hd': {
        if (to === undefined || e2e) await this.acceptHdChunk(from, to === undefined ? body : body.hd, transport, hops, to);
        return;
      }
      case 'anchor': {
        // Stage 1: a malformed anchor is neither stored nor ACKed; a resend of a kept one does not move the active pin.
        const anchor = parseIncomingAnchor(body.anchor ?? body);
        if (!anchor) return;
        const kept = useMeshStore.getState().anchors.find((a) => a.id === anchor.id);
        if (!kept || JSON.stringify(kept) !== JSON.stringify(anchor)) this.callbacks?.onAnchorReceived(anchor);
        if (ackable) {
          await this.ackDurable(msgId, {
            check: () => isPersistedValueCurrent(useMeshStore, (st) => (st.anchors as PinnedAnchor[] | undefined)?.find((a) => a.id === anchor.id)),
            rewrite: rewriteMeshSnapshot,
          }, emitAck);
        }
        return;
      }
      case 'rollcall': {
        // Stage 1: as for a text, a failed store hand-off forgets this id; the ACK follows the durable read-back.
        let settled = false;
        try {
          this.callbacks?.onMessageReceived({
            id: msgId, senderId: from, senderName: name ?? `Member #${from}`, type: 'rollcall',
            text: `${name ?? 'A member'} is safe • battery ${body.batt}% • near gate ${body.gate}`,
            timestampMs: ts, hopCount: hops, verifiedSignature: true,
          });
          settled = true;
        } finally {
          if (!settled && msgId) this.seenMessages.delete(msgId);
        }
        if (ackAfterStore) await this.ackStoredText(msgId, emitAck);
        return;
      }
      case 'hajj_sync': {
        const day = Number(body.day);
        const apply = this.callbacks?.onHajjStageReceived;
        // Stage 1: an invalid day or a session that cannot apply it changes nothing and is not ACKed.
        if (!Number.isInteger(day) || day < 8 || day > 13 || !apply) return;
        // C4: the notice id comes from the sender and message id, so a resend after a restart (in-memory dedup lost) is
        // recognised by its stored notice and not applied twice, and two syncs in one millisecond keep both notices.
        const noticeId = `hajj_${from}_${msgId || now}`;
        if (!useMeshStore.getState().messages.some((m) => m.id === noticeId)) apply(day, name ?? 'Your group', noticeId);
        if (ackable) {
          await this.ackDurable(msgId, {
            check: async () =>
              (await isPersistedValueCurrent(useMeshStore, (st) => (st.messages as MeshMessage[] | undefined)?.find((m) => m.id === noticeId)?.id)) &&
              isPersistedValueCurrent(useRitualStore, (st) => st.hajjDay),
            rewrite: () => {
              rewriteMeshSnapshot();
              useRitualStore.setState((state) => state);
            },
          }, emitAck);
        }
        return;
      }
      case 'chime':
        if (!quiet) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          await audioVoiceEngine.playTestChime();
        }
        this.callbacks?.onMessageReceived({
          id: msgId, senderId: from, senderName: name ?? `Member #${from}`, type: 'chime',
          text: `Test chime from ${name ?? 'a member'} — your phones are connected.`,
          timestampMs: ts, hopCount: hops, verifiedSignature: true,
        });
        return;
      default:
        return;
    }
  }

  /** v10 phones (wire v1, no relay/ACK) — still understood so a mixed group keeps basic chat. */
  /** v11.2.0: wires the live-walkie transport and the elderly announcer to this session. */
  private configureVoiceHelpers(): void {
    // 1.1.3 rich chat (polls, live location, view-once, video/docs, statuses) goes through this narrow port only.
    richChatEngine.attach({
      selfId: () => this.profile?.memberId ?? 0,
      selfName: () => this.profile?.displayName ?? '',
      group: () => this.group,
      isRunning: () => this.running,
      newId: (prefix) => this.newMsgId(prefix),
      buildChatBody: (id, content, to, kind) => this.buildChatBody(id, content, to, kind),
      localBase: (id, type, to, e2e, replyTo) => this.localBase(id, type, to, e2e, replyTo),
      emitLocal: (msg) => this.callbacks?.onMessageReceived(msg),
      sendReliable: (ch, body, to) => this.sendReliable(ch, body as Body & { id: string }, to),
      transmit: (ch, body) => this.transmit(ch, body as Body),
      sendLive: (body) => this.sendSealedLive(body),
      hasFastLink: () => this.hasFastMediaLink(),
      quickLocation: () => this.quickLocation(),
      // Hajj & Umrah has no Kid mode (adult pilgrim app): every person in the group is allowed, no kid limits apply.
      kidAllows: () => true,
      kidMode: () => false,
    });
    friendCallChannel.configure({
      sendLive: (wire, stillAuthorized) => this.sendFriendCallWire(wire, stillAuthorized),
      // Same id our friends know (derived from our signing key), as the friend chat uses.
      myUserId: () => profileIdentity.userId() || '',
      selfMemberId: () => this.profile?.memberId ?? -1,
      peerAllowed: (userId, memberId) => {
        const friends = useFriendsStore.getState();
        return useFriendsStore.persist.hasHydrated() &&
          friends.friends.some(friend => friend.userId === userId && friend.memberId === memberId) &&
          !friends.isBlocked(userId, memberId);
      },
      deliver: (from, body) => callEngine.accept(from, body, 'friend'),
      random: (n) => Crypto.getRandomBytes(n),
      now: () => Date.now(),
    });
    callEngine.configure({
      send: (b, stillAuthorized) => this.sendLiveSegment(b, stillAuthorized),
      selfId: () => this.profile?.memberId ?? -1,
      selfName: () => this.profile?.displayName ?? '',
    });
    livePttEngine.configure({
      send: (b) => this.sendLiveSegment(b),
      members: () => Object.values(useMeshLinkStore.getState().members ?? {}),
      selfName: () => this.profile?.displayName ?? '',
      isQuiet: () => this.callbacks?.isQuietMode?.() ?? false,
    });
    elderlyAnnouncer.configure({
      enabled: () => useAppStore.getState().elderlyMode === true,
      autoPlayVoice: (senderId) => {
        const app = useAppStore.getState();
        return app.elderlyAutoPlayGroup !== false || (app.elderlyAutoPlayTrusted && app.trustedMemberIds.includes(senderId));
      },
      readAloud: () => useAppStore.getState().elderlyReadAloud !== false,
      quiet: () => this.callbacks?.isQuietMode?.() ?? false,
      busy: () => audioVoiceEngine.isRecording() || useLivePttStore.getState().talker !== null,
      language: () => useAppStore.getState().language,
      template: () => t(useAppStore.getState().language).elderlyTtsMessageFrom,
      markPlayed: (id) => useChatStore.getState().markPlayed(id),
    });
  }

  /** v11.2.0 live walkie segment (fast links only; group-sealed; never relayed, never stored). */
  private async sendFriendCallWire(wire: FriendCallWire, stillAuthorized: () => boolean): Promise<number> {
    if (!this.running || !UmrahP2PBridge.isAvailable() || !stillAuthorized()) return 0;
    try {
      return await UmrahP2PBridge.broadcastPayload('live', bytesToBase64(new TextEncoder().encode(JSON.stringify(wire))));
    } catch {
      return 0;
    }
  }

  /** v11.2.0 live walkie segment (fast links only; group-sealed; never relayed, never stored). */
  private async handleLivePayload(dataBase64: string) {
    if (!this.profile) return;
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(base64ToBytes(dataBase64)));
      // 01B (B3): friend-to-friend call frames need no group (solo radio included).
      if (friendCallChannel.onLive(parsed)) return;
      if (!this.group) return;
      const envelope = parsed as SignedMeshEnvelope;
      if (!envelope || envelope.senderId === this.profile.memberId) return;
      const opened = await zeroTrustSecurity.openPayload(envelope, this.group.groupKeyBase64);
      if (!opened || !opened.verified) return;
      const body: unknown = JSON.parse(new TextDecoder().decode(opened.plaintext));
      if (body && typeof body === 'object' && (body as Body).audience !== undefined) {
        const addressed = this.openPrivateGroupBody(body as Body, envelope.senderId, 'hd');
        if (addressed) await this.acceptHdChunk(envelope.senderId, addressed.hd, 'nearby', 0, this.profile.memberId);
        return;
      }
      if (isHdChunk(body)) {
        // Legacy addressed media cannot enter the unaddressed assembler.
        if ('to' in body) return;
        await this.acceptHdChunk(envelope.senderId, body, 'nearby', 0);
        return;
      }
      // 1.1.3 video / document chunks (fast links only; per-file AEAD; kid-mode + block checks inside).
      if (richChatEngine.acceptLiveBody(envelope.senderId, body)) return;
      // Shared group keys do not authenticate individual speakers. Keep this capability closed until separately qualified.
      if (!groupLiveVoiceEnabled()) return;
      // v11.3.0: the live channel also carries 1:1 call frames ('call' / 'calla').
      if (callEngine.accept(envelope.senderId, body)) return;
      livePttEngine.accept(envelope.senderId, body);
    } catch {
      /* malformed segment */
    }
  }

  /** v11.2.0 live walkie: seals one segment with the group key and sends it on the fast-only native "live" channel. */
  async sendLiveSegment(body: LiveSegmentBody | CallSignalBody | CallAudioBody, stillAuthorized: () => boolean = () => true): Promise<number> {
    if (!groupLiveVoiceEnabled() || !this.group || !this.profile || !UmrahP2PBridge.isAvailable() || !stillAuthorized()) return 0;
    const group = this.group;
    const profile = this.profile;
    const generation = this.startGeneration;
    try {
      const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), group.groupKeyBase64, profile.memberId);
      // Sealing can await native work. Do not submit stale audio after mute, hangup or a radio/group replacement.
      if (!groupLiveVoiceEnabled() || this.startGeneration !== generation || this.group !== group || this.profile !== profile || !stillAuthorized()) return 0;
      return await UmrahP2PBridge.broadcastPayload('live', bytesToBase64(new TextEncoder().encode(JSON.stringify(env))));
    } catch {
      return 0;
    }
  }

  private async handleLegacyPayload(channel: string, dataBase64: string) {
    if (!this.group) return;
    try {
      const envelope = JSON.parse(new TextDecoder().decode(base64ToBytes(dataBase64))) as SignedMeshEnvelope;
      // v10: ignore our own LAN broadcast echo, and de-dup the same message arriving over
      // Nearby + UDP + GATT (v9 could play one voice clip up to three times).
      if (this.profile && envelope.senderId === this.profile.memberId) return;
      const opened = await zeroTrustSecurity.openPayload(envelope, this.group.groupKeyBase64);
      if (!opened) return;
      const body = JSON.parse(new TextDecoder().decode(opened.plaintext));
      const dedupKey = `${channel}:${envelope.senderId}:${body.id ?? envelope.timestampMs}`;
      if (this.seenLegacy.has(dedupKey)) return;
      this.seenLegacy.add(dedupKey);
      if (this.seenLegacy.size > 500) this.seenLegacy = new Set(Array.from(this.seenLegacy).slice(-250));
      const quiet = this.callbacks?.isQuietMode?.() ?? false;

      if (channel === 'chat') {
        const text = smazDecompress(base64ToBytes(body.smazB64));
        this.callbacks?.onMessageReceived({
          id: body.id, senderId: envelope.senderId, senderName: body.senderName, type: 'text', text,
          compressedBytes: base64ToBytes(body.smazB64).length, originalBytes: body.origBytes,
          timestampMs: envelope.timestampMs, hopCount: 1, verifiedSignature: opened.verified,
        });
      } else if (channel === 'voice') {
        this.callbacks?.onMessageReceived({
          id: body.id, senderId: envelope.senderId, senderName: body.senderName, type: 'voice',
          voiceDurationSec: body.durationSec, opusBase64: body.opusBase64, compressedBytes: body.opusBytes,
          timestampMs: envelope.timestampMs, hopCount: 1, verifiedSignature: opened.verified,
        });
        // v10.2: never auto-play (tap to listen).
      } else if (channel === 'anchor') {
        this.callbacks?.onAnchorReceived(body as PinnedAnchor);
      } else if (channel === 'rollcall') {
        this.callbacks?.onMessageReceived({
          id: body.id, senderId: envelope.senderId, senderName: body.senderName, type: 'rollcall',
          text: `${body.senderName} is safe • battery ${body.batt}% • near gate ${body.gate}`,
          timestampMs: envelope.timestampMs, hopCount: 1, verifiedSignature: opened.verified,
        });
      } else if (channel === 'hajj_sync') {
        this.callbacks?.onHajjStageReceived?.(body.day, body.senderName);
      } else if (channel === 'chime') {
        if (!quiet) {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          await audioVoiceEngine.playTestChime();
        }
        this.callbacks?.onMessageReceived({
          id: body.id, senderId: envelope.senderId, senderName: body.senderName, type: 'chime',
          text: `Test chime from ${body.senderName} — your phones are connected.`,
          timestampMs: envelope.timestampMs, hopCount: 1, verifiedSignature: opened.verified,
        });
      }
    } catch {}
  }

  private startDemoSimulation() {
    if (!__DEV__) return;
    let tick = 0;
    const demoPeers = [
      { id: 102, name: 'DEMO · Elderly', role: 'elderly' as const, baseRssi: -64, pDelta: 0.04, batt: 64, bearing: 42, landmark: 'King Fahd Gate 79' },
      { id: 103, name: 'DEMO · Member A', role: 'member' as const, baseRssi: -60, pDelta: 0.0, batt: 81, bearing: 155, landmark: 'Mataf Ground' },
      { id: 104, name: 'DEMO · Member B', role: 'member' as const, baseRssi: -78, pDelta: -0.54, batt: 38, bearing: 278, landmark: '1st Floor Ramp' },
    ];
    const emitTick = () => {
      tick++;
      for (const p of demoPeers) {
        const drift = p.id === 102 ? Math.sin(tick / 4) * 9 : Math.sin(tick / 3 + p.id) * 4;
        const existing = this.peerCache.get(p.id);
        const updated = ekfRadarEngine.updatePeerMeasurement(existing, {
          memberId: p.id, peerId: `sim-${p.id}`, displayName: p.name, role: p.role,
          rawRssi: Math.round(p.baseRssi + drift), localPressureDeltaHpa: 0, peerPressureDeltaHpa: p.pDelta,
          batteryPct: p.batt, isSos: false, isStillnessAlert: false, lastGateId: 79,
          lastSeenLandmark: p.landmark, hopCount: p.id === 104 ? 1 : 0, bearingDeg: (p.bearing + tick * 2) % 360,
          transport: p.id === 103 ? 'lan_udp' : 'ble',
        });
        this.peerCache.set(p.id, updated);
        this.callbacks?.onPeerUpdated(updated);
      }
    };
    emitTick();
    this.simInterval = setInterval(emitTick, 2000);
  }
}

export const p2pMeshController = new P2PMeshController();
