/** t612u: tapping any person opens a WhatsApp-style profile; admins get admin tools only for members of their group. */
import { readFileSync } from 'fs';
import { join } from 'path';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import {
  groupsInCommon,
  keyFingerprint,
  muteThreadId,
  parsePersonRef,
  personRoute,
  presenceOf,
  profileActions,
  safetyNumberFor,
  type ActionInput,
} from '@/features/profile/personProfile';
import { safetyNumber as chatSafetyNumber } from '@/features/field/fieldSuite';
import { ui140 } from '@/i18n/ui140';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const key = () => bytesToHex(ed25519.getPublicKey(ed25519.utils.randomPrivateKey()));

describe('person route', () => {
  it('round-trips member / friend / nearby references', () => {
    for (const ref of [
      { kind: 'member' as const, memberId: 1234, groupId: 'g-1' },
      { kind: 'member' as const, memberId: 77 },
      { kind: 'friend' as const, userId: 'HUR-AB12' },
      { kind: 'nearby' as const, nearbyId: 4821 },
    ]) {
      const r = personRoute(ref);
      expect(r.pathname).toBe('/(modals)/person-profile');
      expect(parsePersonRef({ kind: r.params.kind, id: r.params.id, groupId: r.params.groupId })).toEqual(ref);
    }
  });
  it('rejects garbage', () => {
    expect(parsePersonRef({})).toBeNull();
    expect(parsePersonRef({ kind: 'member', id: 'abc' })).toBeNull();
    expect(parsePersonRef({ kind: 'member', id: '-4' })).toBeNull();
    expect(parsePersonRef({ kind: 'nearby', id: '0' })).toBeNull();
    expect(parsePersonRef({ kind: 'friend', id: 'x'.repeat(80) })).toBeNull();
    expect(parsePersonRef({ kind: 'other', id: '5' })).toBeNull();
  });
});

describe('safety number', () => {
  const a = key();
  const b = key();
  it('is the same on both phones and identical to the one the friend chat shows', () => {
    const mine = safetyNumberFor({ id: 'HUR-AAAA', keyHex: a }, { id: 'HUR-BBBB', keyHex: b });
    const theirs = safetyNumberFor({ id: 'HUR-BBBB', keyHex: b }, { id: 'HUR-AAAA', keyHex: a });
    expect(mine).toBe(theirs);
    expect(mine).toBe(chatSafetyNumber({ userId: 'HUR-AAAA', ed25519Hex: a }, { userId: 'HUR-BBBB', ed25519Hex: b }));
    expect(mine).toMatch(/^(\d{5} ){5}\d{5}$/);
  });
  it('changes when the other key changes, and is null without both keys', () => {
    const other = safetyNumberFor({ id: 'HUR-AAAA', keyHex: a }, { id: 'HUR-BBBB', keyHex: key() });
    expect(other).not.toBe(safetyNumberFor({ id: 'HUR-AAAA', keyHex: a }, { id: 'HUR-BBBB', keyHex: b }));
    expect(safetyNumberFor({ id: 'x', keyHex: a }, { id: 'y', keyHex: undefined })).toBeNull();
    expect(safetyNumberFor({ id: 'x', keyHex: 'zz' }, { id: 'y', keyHex: b })).toBeNull();
  });
  it('fingerprint is speakable and stable', () => {
    expect(keyFingerprint(a)).toMatch(/^([0-9A-F]{4} ){7}[0-9A-F]{4}$/);
    expect(keyFingerprint(a)).toBe(keyFingerprint(a.toUpperCase()));
    expect(keyFingerprint('nope')).toBeNull();
  });
});

describe('presence', () => {
  const now = 100_000_000;
  it('nearby now / recent / offline / unknown', () => {
    expect(presenceOf(now - 5_000, now, false).kind).toBe('nearby');
    expect(presenceOf(now - 600_000, now, false).kind).toBe('recent');
    expect(presenceOf(now - 3 * 3600_000, now, false).kind).toBe('offline');
    expect(presenceOf(undefined, now, false).kind).toBe('unknown');
    expect(presenceOf(undefined, now, true).kind).toBe('nearby');
  });
});

describe('groups in common', () => {
  const groups = [
    { groupId: 'g1', groupName: 'Family', admins: [1] },
    { groupId: 'g2', groupName: 'Hajj 2026', admins: [2] },
    { groupId: 'g3', groupName: 'Work', admins: [3] },
    { groupId: 'solo:x', groupName: 'Solo', admins: [] },
  ];
  it('counts groups where they spoke or are admin, and the active group where they are a peer; never solo', () => {
    const msgs = [{ groupId: 'g1', senderId: 9 }, { groupId: 'g3', senderId: 8 }, { groupId: 'solo:x', senderId: 9 }];
    expect(groupsInCommon(9, groups, msgs).map((g) => g.groupId)).toEqual(['g1']);
    expect(groupsInCommon(2, groups, msgs).map((g) => g.groupId)).toEqual(['g2']);
    expect(groupsInCommon(5, groups, msgs, [5], 'g3').map((g) => g.groupId)).toEqual(['g3']);
    expect(groupsInCommon(42, groups, msgs)).toEqual([]);
  });
});

describe('buttons', () => {
  const base: ActionInput = { kind: 'member', isSelf: false, isFriend: false, blocked: false, muted: false, viewerIsGroupAdmin: false, targetIsAdmin: false, fromGroup: true };
  it('everybody gets Message, Add friend, Mute, Block, Report', () => {
    expect(profileActions(base)).toEqual(['message', 'addFriend', 'mute', 'block', 'report']);
  });
  it('friends show Friends ✓ instead of Add friend; blocked/muted flip to Unblock/Unmute', () => {
    expect(profileActions({ ...base, isFriend: true, muted: true, blocked: true })).toEqual(['message', 'friends', 'unmute', 'unblock', 'report']);
  });
  it('admins opening a member from Group info also get Make admin + Remove from group (Remove as admin for admins)', () => {
    expect(profileActions({ ...base, viewerIsGroupAdmin: true })).toEqual(['message', 'addFriend', 'mute', 'block', 'report', 'makeAdmin', 'removeFromGroup']);
    expect(profileActions({ ...base, viewerIsGroupAdmin: true, targetIsAdmin: true })).toContain('removeAdmin');
  });
  it('non-admins, friends/nearby profiles, and profiles not opened from a group never get admin tools', () => {
    expect(profileActions({ ...base, viewerIsGroupAdmin: false })).not.toContain('makeAdmin');
    expect(profileActions({ ...base, kind: 'friend', viewerIsGroupAdmin: true })).not.toContain('removeFromGroup');
    expect(profileActions({ ...base, kind: 'nearby', viewerIsGroupAdmin: true })).not.toContain('makeAdmin');
    expect(profileActions({ ...base, fromGroup: false, viewerIsGroupAdmin: true })).not.toContain('removeFromGroup');
  });
  it('my own profile has no buttons', () => {
    expect(profileActions({ ...base, isSelf: true })).toEqual([]);
  });
  it('mute uses the friend thread for friends and the group DM for members', () => {
    expect(muteThreadId({ kind: 'friend', userId: 'HUR-1' }, 'friend:HUR-1', null)).toBe('friend:HUR-1');
    expect(muteThreadId({ kind: 'member', memberId: 3 }, null, 'g:dm:3')).toBe('g:dm:3');
    expect(muteThreadId({ kind: 'nearby', nearbyId: 3 }, null, null)).toBeNull();
  });
});

describe('every place a person can be tapped opens the profile', () => {
  it('openMemberProfile / friend / nearby push the person-profile route; only "self" keeps the sheet', () => {
    const s = read('src/features/profile/useMemberSheetStore.ts');
    expect(s).toContain("personRoute({ kind: 'member'");
    expect(s).toContain("personRoute({ kind: 'friend'");
    expect(s).toContain("personRoute({ kind: 'nearby'");
    expect(s).toMatch(/if \(id === 'self'\) \{\s*useMemberSheetStore\.getState\(\)\.show\('self'\)/);
  });
  it('chat header (DM) and its avatar, and the friend chat header', () => {
    const t = read('app/(modals)/thread.tsx');
    expect(t).toMatch(/peerId \? openMemberProfile\(peerId, group\?\.groupId\)/);
    // Stage 1 round 2: the group header also tells Group info which thread opened it (rosterThreadNav).
    expect(t).toMatch(/onPress=\{\(\) => \(isGroup \? router\.push\(\{ pathname: '\/\(modals\)\/group-roster', params: \{ fromThread: thread \} \}\) : peerId \? openMemberProfile/);
    expect(read('app/(modals)/friend-chat.tsx')).toContain('openFriendProfile(String(userId))');
  });
  it('group message sender name and avatar', () => {
    const t = read('app/(modals)/thread.tsx');
    expect(t).toContain('testID="senderNameProfile"');
    expect(t).toContain('const senderGroupId = m.groupId ?? parseThreadId(thread).groupId ?? group?.groupId;');
    expect(t).toContain('openMemberProfile(m.senderId, senderGroupId)');
    expect(t).not.toContain('isGroup && firstOfRun ? (\n          <Pressable');
    expect(t).toContain('<ProfileAvatar memberId={m.senderId} name={senderName} size={30} groupId={senderGroupId} />');
  });
  it('group member list (name and avatar, with the group so admins get admin tools)', () => {
    const g = read('app/(modals)/group-roster.tsx');
    expect(g).toContain('openMemberProfile(p.memberId, group?.groupId)');
    expect(g).toContain('<ProfileAvatar memberId={p.memberId} name={p.displayName} size={36} groupId={group?.groupId} />');
  });
  it('People nearby, Friends (list + incoming) and Requests', () => {
    const n = read('src/components/NearbyPeopleList.tsx');
    expect(n).toContain('openFriendProfile(p.friendUserId) : openNearbyProfile(p.nearbyId)');
    const f = read('app/(modals)/friends.tsx');
    expect(f).toContain('openFriendProfile(f.userId)');
    expect(f).toContain('openFriendProfile(req.userId)');
    expect(read('app/(modals)/requests.tsx')).toContain('openFriendProfile(r.userId)');
  });
  it('the screen is registered and carries every button', () => {
    expect(read('app/_layout.tsx')).toContain('(modals)/person-profile');
    const p = read('app/(modals)/person-profile.tsx');
    for (const id of ['profile-message', 'profile-add-friend', 'profile-friends', 'profile-mute', 'profile-block', 'profile-report', 'profile-admin', 'profile-remove', 'profile-safety-number']) {
      expect(p).toContain(`testID="${id}"`);
    }
    expect(p).toContain('groupsInCommon(');
    expect(p).toContain('profilePresence('); // round 2: presenceOf plus the radio stamp (honest 'nearby')
    expect(p).toContain('setMemberAdmin(');
    expect(p).toContain('isUserGroupAdmin(group, selfId)');
  });
  it('Group edit reuses the same signed admin action', () => {
    expect(read('app/(modals)/group-edit.tsx')).toContain('setMemberAdmin(');
    expect(read('src/engines/GroupAdminActions.ts')).toContain('createPromoteEvent');
  });
  it('copy exists in English and the main languages', () => {
    expect(ui140('en').safetyNumber).toBe('Safety number');
    for (const l of ['ar', 'ur', 'hi', 'fr', 'es'] as const) {
      expect(ui140(l).profile.length).toBeGreaterThan(1);
      expect(ui140(l).groupsInCommon).not.toBe(ui140('en').groupsInCommon);
    }
  });
});
