/**
 * v9/v10.3: one place that starts/stops the offline radar with the app stores wired in.
 * Supports multiple stored groups while keeping exactly ONE group radio-active at a time
 * (native `umrah-p2p-bridge` filters on a single group hash).
 */
import { FRIEND_PACKET_PREFIX, handleIncomingFriendMeshText } from '@/engines/FriendMeshProtocol';
import { maybeAskForReview, noteSuccessfulSession } from '@/features/review/inAppReview';
import type { HotelAnchor, MeshGroup } from '@/types';
import { rosterSyncBridge } from '@/engines/RosterSyncBridge';
import { isRestoredGroupPending } from './RestoredGroupVerification';
import { isAdminRole } from './RoleMapper';
import { ensureRosterIdentity, hydrateRosterLog, persistRosterLog } from '@/engines/RosterIdentity';
import { identityAuthorityFence } from '@/engines/IdentityRestoreJournal';
import { isMeshHeadless, isRelayOnlyGroupId, p2pMeshController, RELAY_ONLY_GROUP_PREFIX } from './P2PMeshBridge';
import { migrateRadioDefault, shouldRunRadio } from './relayDefaults';
import { zeroTrustSecurity } from './ZeroTrustSecurity';
import { secureKeyVault } from './SecureKeyVault';
import { generateInviteCode, INVITE_CODE_TTL_MS } from './GroupInvite';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { nearbyAllowed } from '@/features/nearby/usePeopleNearbyStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useRitualStore } from '@/store/useRitualStore';
import { Alert, Platform } from 'react-native';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { shouldAcceptPeer } from '@/billing/entitlements';
import { useChatStore } from '@/store/useChatStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { setEmergencyActive } from '@/ads/adsGate';
import { groupThreadId } from '@/mesh/ChatModel';
import { isJoinConfirmOpen } from '@/features/share/joinLinkConfirm';
import { volunteerConsentActive, volunteerConsentValid } from '@/mesh/relayAccounting/volunteerLedger';

/** Neutral placeholder: the user fills in their own hotel in Profile. Coordinates = Masjid al-Haram courtyard. */
export function blankHotel(city: HotelAnchor['city'] = 'Makkah'): HotelAnchor {
  return {
    name: '',
    city,
    addressArabic: '',
    roomNumber: '',
    leaderPhone: useAppStore.getState().profile.emergencyPhone,
    coord: city === 'Madinah' ? { lat: 24.4672, lng: 39.6112 } : { lat: 21.4225, lng: 39.8262 },
  };
}

/** v11.2.0: tags a group with how this phone joined it (kept only the first time; see normalizeGroupRecord). */
export function withJoinMethod(group: MeshGroup, method: NonNullable<MeshGroup['joinMethod']>, nowMs = Date.now()): MeshGroup {
  return { ...group, joinMethod: method, joinedAtMs: nowMs };
}

export interface CreateGroupOptions {
  photoUri?: string;
  description?: string;
}

export async function startMeshSession(group: MeshGroup): Promise<void> {
  const app = useAppStore.getState();
  const mesh = useMeshStore.getState();
  const prevActiveId = mesh.activeGroupId ?? mesh.group?.groupId ?? null;

  await secureKeyVault.saveGroupKey(group.groupKeyBase64, group.groupId);

  // Switching active group resets live link peers for the new radio channel, while preserving stored messages, unread
  // timestamps and mutes for other groups. Stage 1 (= RoamMesh D3): the old group's queued messages are parked (sent
  // again when it is opened) and every group's delivery ticks are kept; before, a switch cleared them for ALL groups.
  useMeshLinkStore.getState().switchOutboxGroup(group.groupId, prevActiveId, Date.now());
  if (prevActiveId && prevActiveId !== group.groupId) {
    useChatStore.getState().resetLiveForGroupSwitch();
    useMeshStore.setState({ peers: {}, groupCapHit: false });
  }

  const enriched: MeshGroup = {
    ...group,
    admins: group.admins && group.admins.length > 0 ? group.admins : app.profile.memberId ? [app.profile.memberId] : [],
    inviteCode: group.inviteCode ?? generateInviteCode(group.groupId),
    inviteCodeExpiresMs: group.inviteCodeExpiresMs ?? Date.now() + INVITE_CODE_TTL_MS,
  };
  enriched.invitePayload = zeroTrustSecurity.encodeQrPayload(enriched);

  mesh.setGroup(enriched, app.profile.memberId);

  let sessionCounted = false;
  const ownsStart = await p2pMeshController.start(enriched, app.profile, {
    onPeerUpdated: (p) => {
      const ms = useMeshStore.getState();
      const known = Boolean(ms.peers[p.memberId]);
      if (!shouldAcceptPeer(Object.keys(ms.peers).length, known)) {
        if (!ms.groupCapHit) ms.setGroupCapHit(true);
        return;
      }
      const before = ms.peers[p.memberId];
      ms.upsertPeer(p);
      // v11.2.0 in-app review moments: first peer heard in this session = a working session; a separated member
      // coming back into range = reunited. The gate (install age, launches, 90-day cooldown, no SOS) decides.
      if (!sessionCounted) {
        sessionCounted = true;
        void noteSuccessfulSession();
      }
      if (before && (before.alarmState === 'separated' || before.alarmState === 'signal_lost') && p.alarmState !== 'separated' && p.alarmState !== 'signal_lost' && !p.isSos) {
        void maybeAskForReview('group_reunited');
      }
      const st = useMeshStore.getState();
      setEmergencyActive(st.isSosActive || Object.values(st.peers).some((x) => x.isSos));
    },
    onMessageReceived: (m) => {
      // 1.4.0 / 11.9.0: signed friend request / accept packets that travel as a private group-mesh text are consumed here
      // (never shown as a chat line); before, nothing read them, so an accept sent this way could not be seen.
      if (m.type === 'text' && typeof m.text === 'string' && m.text.startsWith(FRIEND_PACKET_PREFIX)) {
        if (m.senderId !== useAppStore.getState().profile.memberId) handleIncomingFriendMeshText(m.text);
        return;
      }
      const currentActiveId = useMeshStore.getState().activeGroupId ?? enriched.groupId;
      useMeshStore.getState().addMessage({
        ...m,
        groupId: m.groupId ?? currentActiveId,
      });
    },
    onMemberNamed: (memberId, name) => {
      const peer = useMeshStore.getState().peers[memberId];
      if (peer && /^(Member|Companion) #\d+$/.test(peer.displayName)) useMeshStore.getState().renamePeer(memberId, name);
    },
    onAnchorReceived: (a) => useMeshStore.getState().addAnchor(a),
    onHajjStageReceived: (day, senderName, noticeId) => {
      if (day >= 8 && day <= 13) {
        const currentActiveId = useMeshStore.getState().activeGroupId ?? enriched.groupId;
        useRitualStore.getState().setHajjDay(day as 8 | 9 | 10 | 11 | 12 | 13);
        useMeshStore.getState().addMessage({
          id: noticeId ?? `hajj_${Date.now()}`,
          senderId: 0,
          senderName: 'Hajj Roadmap Sync',
          type: 'system',
          groupId: currentActiveId,
          thread: groupThreadId(currentActiveId),
          text: `${senderName} advanced the group to Dhul Hijjah Day ${day}.`,
          timestampMs: Date.now(),
          hopCount: 1,
          verifiedSignature: true,
        });
      }
    },
    onDutyCycleChanged: (m) => useAppStore.getState().setDutyCycleMode(m),
    onLocalTelemetry: ({ pressureHpa, batteryPct }) => useAppStore.getState().setTelemetry(pressureHpa, batteryPct),
    isQuietMode: () => useAppStore.getState().quietMode,
    isAutoPlayWalkieTalkie: () => useAppStore.getState().autoPlayWalkieTalkie,
  });

  if (!ownsStart) return;
  useMeshStore.getState().setMeshActive(p2pMeshController.lastStartIssue === null);
  void promptForRadios();

  if (useMeshLinkStore.getState().mySos && !useMeshStore.getState().isSosActive) {
    useMeshStore.getState().setSosActive(true);
  }
  useAppStore.getState().setRadarArmed(true);
  useAppStore.getState().setRadioUserStopped(false);
}

/**
 * Start a standalone radio for People nearby, private friend chat and any consented volunteer relay.
 * The session uses a throwaway group key, stays out of the group store and uses an opaque native peer name.
 */
export async function startRelayOnlyRadio(): Promise<boolean> {
  const app = useAppStore.getState();
  const base = await zeroTrustSecurity.generateNewGroup('Relay', blankHotel(), app.localPressureHpa);
  const relay: MeshGroup = { ...base, groupId: `${RELAY_ONLY_GROUP_PREFIX}${base.groupId}`, admins: [], joinMethod: 'leader', joinedAtMs: Date.now() };
  const ownsStart = await p2pMeshController.start(relay, app.profile, {
    onPeerUpdated: () => {},
    onMessageReceived: () => {},
    onAnchorReceived: () => {},
    onDutyCycleChanged: (m) => useAppStore.getState().setDutyCycleMode(m),
    onLocalTelemetry: ({ pressureHpa, batteryPct }) => useAppStore.getState().setTelemetry(pressureHpa, batteryPct),
  });
  if (!ownsStart) return false;
  const ok = p2pMeshController.lastStartIssue === null;
  useMeshStore.getState().setMeshActive(ok);
  useAppStore.getState().setRadarArmed(true);
  void promptForRadios();
  return ok;
}

export async function createAndStartGroup(groupName: string, opts?: CreateGroupOptions): Promise<MeshGroup> {
  const app = useAppStore.getState();
  const base = await zeroTrustSecurity.generateNewGroup(
    groupName.trim() || 'My Group',
    blankHotel(),
    app.localPressureHpa
  );
  const group: MeshGroup = {
    ...base,
    photoUri: opts?.photoUri,
    description: opts?.description?.trim() || undefined,
    admins: app.profile.memberId ? [app.profile.memberId] : [],
    inviteCode: generateInviteCode(base.groupId),
    inviteCodeExpiresMs: Date.now() + INVITE_CODE_TTL_MS,
    joinMethod: 'leader',
    joinedAtMs: Date.now(),
  };
  group.invitePayload = zeroTrustSecurity.encodeQrPayload(group);
  await startMeshSession(group);
  try {
    if (!rosterSyncBridge.getRosterState(group.groupId)) {
      const signer = await ensureRosterIdentity();
      rosterSyncBridge.createGroupRoster(group.groupId, group.groupName, {
        actorRole: 'group_leader',
        signer,
      });
    }
    await persistRosterLog(group.groupId);
  } catch {
    /* roster identity/storage is best-effort; the group itself is already started */
  }
  return useMeshStore.getState().groups.find((g) => g.groupId === group.groupId) ?? group;
}

/** Switches the radio-active group without erasing other groups' messages or keys. */
export async function switchActiveGroup(groupId: string): Promise<MeshGroup | null> {
  const mesh = useMeshStore.getState();
  const target = mesh.groups.find((g) => g.groupId === groupId);
  if (!target) return null;
  if (mesh.activeGroupId === groupId && mesh.meshActive && p2pMeshController.isRunning()) {
    return target;
  }
  const storedKey = await secureKeyVault.loadGroupKey(target.groupId, target.groupKeyBase64);
  const hydrated =
    storedKey && storedKey !== target.groupKeyBase64 ? { ...target, groupKeyBase64: storedKey } : target;
  await startMeshSession(hydrated);
  return hydrated;
}

export function stopMeshSession(opts?: { disarm?: boolean }): void {
  p2pMeshController.stop();
  useMeshStore.getState().setMeshActive(false);
  if (opts?.disarm !== false) useAppStore.getState().setRadarArmed(false);
}

/** v11.4.2: the user's own Stop — remembered, so the radio is never auto-started again until they press Start. */
export function userStopRadio(): void {
  stopMeshSession();
  useAppStore.getState().setRadioUserStopped(true);
}

/** v11.4.2: the user's own Start — clears their earlier Stop and starts the group radio (or relay-only radio). */
export async function userStartRadio(): Promise<boolean> {
  useAppStore.getState().setRadioUserStopped(false);
  useAppStore.getState().setRadarArmed(true);
  return ensureMeshRadio();
}

/**
 * Leaves a specific group (defaults to active group): stops radio if that group was live,
 * removes its key from SecureStore and its local messages/mutes, and activates the next stored group if any.
 */
export type LeaveGroupResult = 'left' | 'needs_admin' | 'unavailable';

export async function leaveGroup(gid: string): Promise<LeaveGroupResult> {
  if (!useMeshStore.getState().groups.some(group => group.groupId === gid)) return 'unavailable';
  if (!rosterSyncBridge.getRosterState(gid)) await hydrateRosterLog(gid);
  const signer = await ensureRosterIdentity();
  // A5 r6 correction (Codex SIGN-06): the authority this leave runs under, taken with the signer. A restore reserved,
  // run or recovered while the leave awaits its broadcast withdraws it: the continuation then removes nothing (group,
  // key, outbox, chat state of the restored account stay) and reports 'unavailable'; a fresh leave decides again.
  const authority = identityAuthorityFence();
  if (!authority()) return 'unavailable';
  const mesh = useMeshStore.getState();
  const group = mesh.groups.find(candidate => candidate.groupId === gid);
  if (!group) return 'unavailable';
  // A5 r6 final correction (strict group-membership verification): no signed leave for a restored group without
  // authenticated evidence (this identity's membership is unproven); nothing is removed (history and key are kept).
  if (isRestoredGroupPending(group)) return 'unavailable';
  const roster = rosterSyncBridge.getRosterState(gid);
  if (roster) {
    if (!Object.values(roster.members).some(member => member.pubKey !== signer.publicKeyHex && isAdminRole(member.role))) {
      return 'needs_admin';
    }
    if (roster.members[signer.publicKeyHex]) {
      const {event,state} = rosterSyncBridge.createLeaveEvent(gid, {signer});
      if (!state.acceptedEvents.some(accepted => accepted.sig === event.sig)) return 'unavailable';
      if (mesh.activeGroupId === gid) await p2pMeshController.broadcastRosterEvents(gid,[event],authority).catch(() => 0);
    }
  } else if (!group.admins?.some(id => id !== useAppStore.getState().profile.memberId)) {
    return 'needs_admin';
  }
  if (!authority()) return 'unavailable';
  await removeGroupFromDevice(gid);
  return 'left';
}

async function removeGroupFromDevice(gid: string): Promise<void> {
  const mesh = useMeshStore.getState();
  if (!mesh.groups.some(group => group.groupId === gid)) return;
  const wasActive = mesh.activeGroupId === gid;
  if (wasActive) {
    // v11.4.2: leaving a group is not "turn the radio off" — keep it armed so the phone keeps extending the mesh.
    stopMeshSession({ disarm: false });
    useMeshLinkStore.getState().switchOutboxGroup(gid, gid, Date.now()); // an older build recorded no owner: it is this group
  }
  useMeshLinkStore.getState().forgetGroupOutbox(gid);

  await secureKeyVault.clearGroupKey(gid);
  useChatStore.getState().purgeGroupState(gid);

  const peerIds = Object.keys(mesh.peers).map(Number).filter((id) => id > 0);
  const nextGroup = mesh.removeGroupLocal(gid, peerIds[0]);

  if (wasActive && shouldRunRadio(useAppStore.getState())) {
    if (nextGroup) await startMeshSession(nextGroup);
    else await startRelayOnlyRadio();
  }
}

/**
 * Admin delete: removes the group locally, clears its key, and if radio is currently running on it,
 * broadcasts a quiet system notice before stopping/switching.
 */
export async function deleteGroup(targetGroupId: string): Promise<void> {
  const mesh = useMeshStore.getState();
  const target = mesh.groups.find((g) => g.groupId === targetGroupId);
  if (!target) return;

  const wasActive = mesh.activeGroupId === targetGroupId;
  if (wasActive && p2pMeshController.isRunning()) {
    try {
      await p2pMeshController.sendTextMessage(`Group "${target.groupName}" was closed by an admin.`);
    } catch {}
  }

  await removeGroupFromDevice(targetGroupId);
}

function isRealGroup(g: MeshGroup | null | undefined): g is MeshGroup {
  return Boolean(g && !isRelayOnlyGroupId(g.groupId));
}

function hasPersonalNearbyUse(): boolean {
  return nearbyAllowed() || useFriendsStore.getState().friends.length > 0;
}

/** v11.4.2: one-time upgrade of the radio default (relayDefaults.migrateRadioDefault), run with the groups loaded. */
export function applyRadioDefaultMigration(): void {
  const app = useAppStore.getState();
  const mesh = useMeshStore.getState();
  const hasRealGroup = (mesh.groups ?? []).some((g) => isRealGroup(g)) || isRealGroup(mesh.group);
  const next = migrateRadioDefault({
    radarArmed: app.radarArmed,
    radioUserStopped: app.radioUserStopped,
    radioDefaultVersion: app.radioDefaultVersion,
    hasRealGroup,
  });
  if (
    next.radarArmed !== app.radarArmed ||
    next.radioUserStopped !== app.radioUserStopped ||
    next.radioDefaultVersion !== app.radioDefaultVersion
  ) {
    app.setRadioDefaults(next);
  }
}

/**
 * v11.4.2: start (or keep) the radio so this phone extends the mesh — on the active group if there is one, otherwise
 * relay-only. Respects the user's Stop and only runs after onboarding.
 */
export async function ensureMeshRadio(): Promise<boolean> {
  const app = useAppStore.getState();
  if (!shouldRunRadio(app)) return false;
  if (p2pMeshController.isRunning()) return true;
  const mesh = useMeshStore.getState();
  let group = isRealGroup(mesh.group) ? mesh.group : (mesh.groups ?? []).find((g) => isRealGroup(g)) ?? null;
  if (group) {
    const storedKey = await secureKeyVault.loadGroupKey(group.groupId, group.groupKeyBase64);
    if (storedKey && storedKey !== group.groupKeyBase64) group = { ...group, groupKeyBase64: storedKey };
    await startMeshSession(group);
    return p2pMeshController.isRunning();
  }
  // Finding and messaging friends use the standalone radio independently of volunteer relay consent.
  if (app.communityRelayEnabled !== true && !hasPersonalNearbyUse()) return false;
  return startRelayOnlyRadio();
}

/** Apply community relay consent. Stop a standalone radio only when it has no personal use. */
export async function setCommunityRelayFromSettings(requested: boolean): Promise<void> {
  useAppStore.getState().setCommunityRelayEnabled(requested);
  // Round 2 (review): an explicit OFF also stops the advisor's relay tip for good.
  if (!requested) useAppStore.getState().setRelayAdviceDismissed(true);
  // §99 step 3 (B3.1): the store refuses ON without consent, so the radio follows the stored value, never the request.
  // B3.2: and only with valid volunteer consent in the ledger and no Stop All.
  const on = useAppStore.getState().communityRelayEnabled === true;
  const enabled = on && volunteerConsentActive();
  // B3.4 DF-2: under Stop All (switch on, consent valid) frames already held for others are kept for after Resume.
  p2pMeshController.setCommunityRelay(enabled, on && volunteerConsentValid());
  if (!enabled && p2pMeshController.isRelayOnly() && !hasPersonalNearbyUse()) {
    stopMeshSession({ disarm: false });
    return;
  }
  if (enabled) await ensureMeshRadio();
}

/**
 * B3.2: applies the volunteer switches and the ledger's consent / Stop All to the running engine at once (effective
 * immediately). Called after the consent screen, from Settings, and on every ledger state change. Without valid
 * consent, or with Stop All, nothing is carried for anyone: community relay and courier off, queued uploads for others
 * dropped. The user's own messaging is untouched.
 */
export function applyVolunteerSettingsToEngine(): void {
  const app = useAppStore.getState();
  const active = volunteerConsentActive();
  // B3.4 DF-2 (owner decision 2): Stop All stops forwarding but keeps what is held for others (switch on, consent valid).
  p2pMeshController.setCommunityRelay(app.communityRelayEnabled === true && active, app.communityRelayEnabled === true && volunteerConsentValid());
  // B3.4: the four relay controls (Offline group relay included) apply at once to what is already carried.
  p2pMeshController.applyRelayControls();
  p2pMeshController.applyCourierConsent();
  p2pMeshController.refreshStationPolicy();
  // B3.4 DF-1 (owner decision 2): Stop All keeps queued uploads for others (sent after Resume); withdrawn consent drops.
  if (!volunteerConsentValid()) p2pMeshController.purgeVolunteerUploads();
}

/** Cold-start resume: migrate the radio default once, then run the radio unless the user switched it off. */
export async function resumeMeshIfArmed(): Promise<void> {
  applyRadioDefaultMigration();
  await ensureMeshRadio();
}

let lastRadioPromptMs = 0;
export async function promptForRadios(force = false): Promise<void> {
  if (Platform.OS !== 'android') return;
  // Review C05: no dialogs while the engine runs headless inside the foreground service.
  if (isMeshHeadless()) return;
  // Stage 1 round 2 (H4 cold start): one Alert at a time on Android; a radio prompt must never replace the open
  // "Join this group?" confirmation. Nothing is recorded, so the next call (after the answer) prompts as usual.
  if (isJoinConfirmOpen()) return;
  const now = Date.now();
  if (!force && now - lastRadioPromptMs < 10 * 60_000) return;
  // v11.2.0 hotfix: callers fire-and-forget this; a native error must not become an unhandled rejection.
  let radio: Awaited<ReturnType<typeof UmrahP2PBridge.getRadioState>> | null = null;
  try {
    radio = await UmrahP2PBridge.getRadioState();
  } catch {
    return;
  }
  if (!radio) return;
  if (isJoinConfirmOpen()) return; // the join confirmation opened while the radio state was being read
  if (!radio.bluetoothOn && radio.bluetoothPresent) {
    lastRadioPromptMs = now;
    Alert.alert(
      'Turn on Bluetooth',
      'Your group finds this phone over Bluetooth. Turn it on — no internet or SIM is needed.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Turn on', onPress: () => void UmrahP2PBridge.openBluetoothSettings() },
      ]
    );
    return;
  }
  if (!radio.locationOn) {
    lastRadioPromptMs = now;
    Alert.alert(
      'Turn on Location',
      'Android needs Location ON to discover nearby phones. Your location is never shared outside your group.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Turn on', onPress: () => void UmrahP2PBridge.openLocationSettings() },
      ]
    );
  }
}
