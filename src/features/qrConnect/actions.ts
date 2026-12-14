import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { secureStorageStatus } from '@/store/secureKv';
import { profileIdentity } from '@/engines/ProfileIdentity';
import { identityRestoreGeneration, identityRestoreKnownClear, identityRestoreRunning } from '@/engines/IdentityRestoreJournal';
import { directKeys } from '@/engines/DirectKeys';
import { canAddMembers } from '@/engines/FriendGroupInvite';
import { dispatchFriendPacketOverMesh } from '@/engines/FriendMeshProtocol';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { sendFriendDm } from '@/features/nearby/nearbyFriends';
import { inspectInvitation, buildGroupRequest } from './invitation';
import { findGroupByInviteCode } from '@/engines/GroupInvite';

export function storageReady() {
  return qrPolicyReady() && secureStorageStatus().mode==='encrypted' && identityRestoreKnownClear() && !identityRestoreRunning() &&
    useAppStore.persist.hasHydrated() && useFriendsStore.persist.hasHydrated() && useMeshStore.persist.hasHydrated();
}
export function ownGroupAllowed(id:string) {
  const group=useMeshStore.getState().groups.find(g=>g.groupId===id);
  return !!group && canAddMembers(group,useAppStore.getState().profile.memberId) && !pendingGroup(group);
}
import { pendingGroup,qrPolicyReady } from './groupGate';
export function knownCode(input:string) {
  if(!/^[a-z0-9]{6}$/i.test(input.trim())||!storageReady())return null;
  const match=findGroupByInviteCode(useMeshStore.getState().groups,input);
  return match.expired?'expired':match.group?'known':'code';
}
export async function ownInvitation(groupId?:string) {
  if(!storageReady()) return null;
  const generation=identityRestoreGeneration();
  const owner=await profileIdentity.ensure();
  await directKeys.ensure();
  if(!storageReady()||generation!==identityRestoreGeneration()||profileIdentity.publicKeyHex()!==owner.publicKeyHex) return null;
  const profile=useAppStore.getState().profile;
  const contact=profileIdentity.buildMyProfileQr({...profile,place:undefined},directKeys.publicKey());
  if(!contact || !groupId)return contact;
  const group=useMeshStore.getState().groups.find(g=>g.groupId===groupId);
  if(!group||!ownGroupAllowed(groupId))return null;
  return buildGroupRequest(groupId,group.groupName,contact,text=>profileIdentity.signDetached(text));
}
let working=false;
export async function confirmInvitation(raw:string, action:'add'|'request'|'group') {
  if(working || !storageReady())return 'blocked' as const;
  working=true;
  try {
    const generation=identityRestoreGeneration(), owner=await profileIdentity.ensure();
    const valid=()=>storageReady() && identityRestoreGeneration()===generation && profileIdentity.publicKeyHex()===owner.publicKeyHex;
    if(!valid())return 'blocked';
    const parsed=inspectInvitation(raw);
    if(parsed.kind!=='valid')return parsed.kind;
    const {group,claims,contact}=parsed.value, st=useFriendsStore.getState();
    if(claims.userId===owner.userId)return 'self';
    if(st.isBlocked(claims.userId,claims.memberId)||st.isSessionBlocked(claims.userId)||!st.canUseIdentity(claims))return 'blocked';
    if(!!group!==(action==='group'))return 'invalid';
    const friend=st.friends.find(f=>f.userId===claims.userId);
    if(friend && friend.ed25519PublicKeyHex!==claims.ed25519Pk)return 'blocked';
    if(group && useMeshStore.getState().groups.some(g=>g.groupId===group.id))return 'known';
    if(action==='request') {
      if(friend)return 'already';
      if(st.requests.some(r=>r.userId===claims.userId && r.direction==='outgoing' && r.expiresAtMs>Date.now()))return 'receipt';
      const result=st.sendFriendRequest(claims,false);
      if(!result.ok)return 'blocked';
      if(!valid())return 'blocked';
      const sent=await dispatchFriendPacketOverMesh('friend_req',claims);
      if(!valid())return 'blocked';
      if(sent)useFriendsStore.getState().markRequestDelivered(claims.userId);
      return sent?'sent':'pending';
    }
    if(group && (!useFriendChatStore.persist.hasHydrated()||!claims.x25519Pk))return 'blocked';
    if(!friend && !st.addFriendFromQr(contact,owner.userId).ok)return 'blocked';
    if(!group)return friend?'already':'added';
    // An ordinary encrypted friend DM asks the inviter for administrative review.
    // No call to any membership or key-import API occurs at this trust boundary.
    const tag='[SmartPath group request '+group.id+']';
    if(useFriendChatStore.getState().chats[claims.userId]?.some(row=>row.mine && row.text.startsWith(tag) && row.st!=='failed'))return 'receipt';
    if(!valid() || inspectInvitation(raw).kind!=='valid')return 'blocked';
    const result=await sendFriendDm(claims.userId,tag+' '+group.name);
    if(!valid()||!result.ok)return 'blocked';
    return result.queued?'pending':'sent';
  } finally {working=false;}
}
