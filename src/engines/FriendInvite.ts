/**
 * v11.1 "Add from friends" — PURE planning logic (unit-tested, no React Native imports).
 *
 * A group invite carries the group's join secret, so it is only sent over the mesh when the private
 * message can be end-to-end sealed for that friend (we hold their X25519 public key and they are linked
 * right now). Everyone else gets the invite through the phone's normal share sheet, which the admin
 * sends to the person they choose.
 */
export interface InviteFriendLike {
  userId: string;
  memberId: number;
  displayName: string;
}

export interface FriendInvitePlan<F extends InviteFriendLike = InviteFriendLike> {
  /** Friends reachable now with an end-to-end sealed private message. */
  meshRecipients: F[];
  /** Friends who need the invite shared another way (WhatsApp, SMS, …). */
  shareRecipients: F[];
}

export function planFriendInvites<F extends InviteFriendLike>(
  friends: F[],
  selectedUserIds: ReadonlySet<string> | string[],
  sealableMemberIds: ReadonlySet<number> | number[],
  selfMemberId?: number
): FriendInvitePlan<F> {
  const selected = selectedUserIds instanceof Set ? selectedUserIds : new Set(selectedUserIds);
  const sealable = sealableMemberIds instanceof Set ? sealableMemberIds : new Set(sealableMemberIds);
  const plan: FriendInvitePlan<F> = { meshRecipients: [], shareRecipients: [] };
  const seen = new Set<string>();
  for (const f of friends) {
    if (!selected.has(f.userId) || seen.has(f.userId)) continue;
    seen.add(f.userId);
    if (selfMemberId !== undefined && f.memberId === selfMemberId) continue;
    if (sealable.has(f.memberId)) plan.meshRecipients.push(f);
    else plan.shareRecipients.push(f);
  }
  return plan;
}

/** Friends that are not already members of the group (by mesh member id). */
export function friendsNotInGroup<F extends InviteFriendLike>(friends: F[], groupMemberIds: Iterable<number>): F[] {
  const inGroup = new Set(groupMemberIds);
  return friends.filter((f) => !inGroup.has(f.memberId));
}

/** Fills the existing `shareGroupInviteMessage` template. */
export function buildFriendInviteMessage(
  template: string,
  args: { groupName: string; deepLink: string; storeUrl: string; codeLine?: string }
): string {
  return template
    .replace('{groupName}', args.groupName)
    .replace('{codeLine}', args.codeLine ?? '')
    .replace('{deepLink}', args.deepLink)
    .replace('{storeUrl}', args.storeUrl);
}
