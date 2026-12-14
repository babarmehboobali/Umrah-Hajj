import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { ensureRosterIdentity } from './RosterIdentity';
import { rosterSyncBridge } from './RosterSyncBridge';
import { isAdminRole } from './RoleMapper';
import type { RosterEvent } from './RosterLog';
import { p2pMeshController } from './P2PMeshBridge';
import { beginIdentityWrite, identityAuthorityFence, identityRestoreGeneration } from './IdentityRestoreJournal';
import { isRestoredGroupPending } from './RestoredGroupVerification';

const isStaleAuthority = (e: unknown) => String((e as Error)?.message ?? e).includes('ROSTER_SIGNER_STALE');

/** True when the signed role change was applied locally. Mesh submission does not confirm the recipient. */
export async function setMemberAdmin(groupId: string, memberId: number, selfId: number, makeAdmin: boolean): Promise<boolean> {
  try {
    const signer = await ensureRosterIdentity();
    // A5 r6 correction (SIGN-01 / SIGN-05): the authority this change runs under, taken with the signer (no await in
    // between). The signed events, local role projection and broadcast below need it to still be open.
    const authority = identityAuthorityFence();
    if (!authority()) return false;
    const mesh = useMeshStore.getState();
    const group = mesh.groups.find((g) => g.groupId === groupId);
    // A5 r6 final correction (strict group-membership verification): a restored group without authenticated evidence
    // grants no admin authority (no signature, no projection, no broadcast).
    if (isRestoredGroupPending(group)) return false;
    const roster = rosterSyncBridge.getRosterState(groupId);
    const actor = roster?.members[signer.publicKeyHex];
    if (!group || !roster || !actor || !isAdminRole(actor.role)) return false;
    const link = useMeshLinkStore.getState();
    // Peer IDs and signing-key hints belong to the active radio group.
    if (memberId !== selfId && (mesh.activeGroupId !== groupId || link.outboxGroupId !== groupId)) return false;
    const subject = (memberId === selfId ? signer.publicKeyHex : link.members[memberId]?.rpk)?.toLowerCase();
    if (!subject || !/^[a-f0-9]{64}$/.test(subject)) return false;
    if (!makeAdmin) {
      const otherAdmin = Object.values(roster.members).some((m) => m.pubKey !== subject && isAdminRole(m.role));
      if (!otherAdmin || (group.admins?.includes(memberId) && !group.admins.some((id) => id !== memberId))) return false;
    }

    const events: RosterEvent[] = [];
    if (!roster.members[subject]) {
      const previouslyRemoved = roster.acceptedEvents.some((e) =>
        (e.type === 'remove' || e.type === 'leave') && (e.subject ?? e.actor) === subject);
      if (!makeAdmin || previouslyRemoved) return false;
      // Include the signed add in the same broadcast so a peer can replay its dependent promotion.
      const add = rosterSyncBridge.createAdminAddEvent(groupId, subject, { role: 'pilgrim', signer });
      if (!add.state.acceptedEvents.some((e) => e.sig === add.event.sig)) return false;
      events.push(add.event);
    }
    const change = makeAdmin
      ? rosterSyncBridge.createPromoteEvent(groupId, subject, { signer })
      : rosterSyncBridge.createDemoteEvent(groupId, subject, { signer });
    if (!change.state.acceptedEvents.some((e) => e.sig === change.event.sig)) return false;
    events.push(change.event);
    // Peers that are offline can subsequently replay the signed log with normal roster sync.
    // A5 r6 correction: a restore during the broadcast withdraws the authority: not persisted, not sent, not "done".
    try {
      await p2pMeshController.broadcastRosterEvents(groupId, events, authority);
    } catch (e) {
      if (isStaleAuthority(e)) return false;
    }
    // A5 r6 final correction (item 4, AUTH-02): the local admin projection (a persisted store write) is made after the
    // broadcast await and only while the authority is still open (before, it was written before the await and stayed
    // under a withdrawn authority). The signed events themselves are quarantined at the fence (RosterSyncBridge).
    if (!authority()) return false;
    return mesh.setGroupAdmin(groupId, memberId, makeAdmin);
  } catch {
    return false;
  }
}

/**
 * A5 r6 correction (Codex SIGN-03, group-edit.tsx): a group-key rotation. Before, a refused roster rotation (signer
 * unavailable or stale, event not accepted) was swallowed and the new key was still written and used. Now, for a group
 * with a signed roster, the rotation is applied (`apply`: write the new key slot and the group record) only after this
 * phone's live roster signer signed a rotate event the roster accepted and its broadcast was not refused; and only while
 * the authority taken with that signer is still open. `apply` runs under the identity write lease of that generation, so
 * a restore reserved meanwhile waits for it or refuses it (the rotated key never lands on restored state). A group
 * without a signed roster (older shape) keeps its earlier behaviour (no roster event), with the same restore fence.
 * Returns false (nothing applied) when not authorized.
 */
export async function rotateGroupKeyAuthorized(groupId: string, apply: () => Promise<void>): Promise<boolean> {
  // A5 r6 final correction (strict group-membership verification): no rotation in a restored group without evidence.
  if (isRestoredGroupPending(useMeshStore.getState().groups.find((g) => g.groupId === groupId))) return false;
  let authority = identityAuthorityFence();
  if (rosterSyncBridge.getRosterState(groupId)) {
    let signer;
    try {
      signer = await ensureRosterIdentity();
    } catch {
      return false;
    }
    authority = identityAuthorityFence();
    if (!authority()) return false;
    try {
      const { event, state } = rosterSyncBridge.createKeyRotateEvent(groupId, undefined, { signer });
      if (!state.acceptedEvents.some((e) => e.sig === event.sig)) return false;
      await p2pMeshController.broadcastRosterEvents(groupId, [event], authority);
    } catch {
      return false;
    }
  }
  if (!authority()) return false;
  const release = beginIdentityWrite(identityRestoreGeneration());
  if (!release) return false;
  try {
    if (!authority()) return false;
    await apply();
    return true;
  } finally {
    release();
  }
}
