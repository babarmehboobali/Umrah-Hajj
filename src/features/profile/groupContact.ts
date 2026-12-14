import { hexToBytes } from '@noble/hashes/utils';
import { profileIdentity } from '@/engines/ProfileIdentity';
import { ensureRosterIdentity } from '@/engines/RosterIdentity';
import { isRestoredGroupPending } from '@/engines/RestoredGroupVerification';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { makeContactProof, type GroupContact } from './contactSelection';

export function groupContact(group: string, member: number, rosterKey?: string): GroupContact | null {
  return rosterKey && /^[0-9a-f]{64}$/i.test(rosterKey) ? {group,member,rosterKey:rosterKey.toLowerCase()} : null;
}

export function currentGroupContact(group: string, member: number): GroupContact | null {
  if (!useMeshStore.getState().groups.some(g => g.groupId === group)) return null;
  const link = useMeshLinkStore.getState();
  const members = link.outboxGroupId === group ? link.members : link.membersByGroup[group];
  return groupContact(group,member,members?.[member]?.rpk);
}

export async function ownGroupContactProof(group: string): Promise<string | null> {
  const member = useAppStore.getState().profile.memberId;
  const account = await profileIdentity.ensure();
  const roster = await ensureRosterIdentity();
  const record = useMeshStore.getState().groups.find(g => g.groupId === group);
  // A5 r6 final correction: no signed group contact for a restored group without authenticated evidence.
  if (!record || isRestoredGroupPending(record) ||
      member !== useAppStore.getState().profile.memberId || account.publicKeyHex !== profileIdentity.publicKeyHex()) return null;
  const seed = hexToBytes(roster.privateKeyHex);
  try {
    return makeContactProof({group,member,rosterKey:roster.publicKeyHex},account.publicKeyHex,Date.now(),
      payload => profileIdentity.signDetached(payload),seed);
  } finally {
    seed.fill(0);
  }
}
