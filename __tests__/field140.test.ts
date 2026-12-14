/** 1.4.0 / 11.9.0 field fixes (t600u-t604u): bubbles, People nearby + Add friend without a group, New chat, Add members, Requests. */
import * as fs from 'fs';
import * as path from 'path';
import { senderLabel } from '@/mesh/bubbleLabels';
import { buildNearbyPeople, nearbyIdOf, unnamedCount } from '@/mesh/nearbyPeople';
import { announcedNickOrName } from '@/features/nearby/nearbyFriendsPolicy';
import { sanitizeNick } from '@/features/nearby/nearbyPolicy';
import { isDeveloperTestContact } from '@/interop/contacts/foreignContacts';
import { canAddMembers, parseGroupInviteText, withGroupInviteMark } from '@/engines/FriendGroupInvite';
import { ui140 } from '@/i18n/ui140';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('message bubbles are never crushed (t600u)', () => {
  it('the swipe row fills the line and the bubble hugs the right edge, so % max-width resolves against the full width', () => {
    const row = read('src/components/chat/SwipeableMessageRow.tsx');
    expect(row).toContain("side?: 'start' | 'end'");
    expect(row).toMatch(/fill: \{ flex: 1/);
    expect(read('app/(modals)/thread.tsx')).toMatch(/<SwipeableMessageRow[\s\S]{0,160}side=\{/);
  });
  it('bubbles have a minimum width, 82% max width, a one-line time and a one-line sender', () => {
    const th = read('app/(modals)/thread.tsx');
    expect(th).toMatch(/bubble: \{ maxWidth: '82%', minWidth: 64/);
    expect(th).toMatch(/numberOfLines=\{1\}[^>]*style=\{\[styles\.time/);
    expect(th).toMatch(/numberOfLines=\{1\} ellipsizeMode="tail" style=\{\[styles\.sender/);
    expect(read('src/components/chat/ChatBubble.tsx')).toContain('minWidth: 64');
  });
  it('a message from the user\'s other phone is never shown as a bare "Me" on the left', () => {
    expect(senderLabel('Me', 4821, 'Me', 'Me')).toBe('Me · 4821');
    expect(senderLabel('Ali', 77, 'Me', 'Me')).toBe('Ali');
    expect(senderLabel('', 12345, 'Me', 'Me')).toBe('#2345');
  });
});

describe('People nearby + Add friend without a group (t601u/t602u)', () => {
  const now = 1_000_000;
  const person = (id: number, nick: string, seen = now - 1_000, hops = 1) => ({ senderKey: `m${id}`, nick, lastSeen: seen, hops });
  it('lists every phone that announced a name, with the right action', () => {
    const rows = buildNearbyPeople({
      people: { m1: person(1, 'Qadeer'), m2: person(2, 'Juman'), m3: person(3, 'Abdul'), m4: person(4, 'Old', now - 200_000), m5: person(5, 'Blocked') },
      blocked: ['m5'],
      nearbyToUser: { 2: 'u-juman' },
      requested: { 3: now - 5_000 },
      friends: [{ userId: 'u-juman', displayName: 'Juman Ali' }],
      now,
    });
    expect(rows.map((r) => [r.name, r.state])).toEqual([
      ['Qadeer', 'new'],
      ['Juman Ali', 'friend'],
      ['Abdul', 'requested'],
    ]);
    expect(rows[1]!.friendUserId).toBe('u-juman');
    expect(nearbyIdOf('m1234')).toBe(1234);
    expect(unnamedCount(4, 3)).toBe(1);
    expect(unnamedCount(1, 3)).toBe(0);
  });
  it('the same friend heard under an old and a new anonymous id is listed once', () => {
    const rows = buildNearbyPeople({
      people: { m2: person(2, 'J', now - 50_000), m9: person(9, 'J', now - 1_000) },
      blocked: [], nearbyToUser: { 2: 'u', 9: 'u' }, requested: {}, friends: [{ userId: 'u', displayName: 'Juman' }], now,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.nearbyId).toBe(9);
  });
  it('announces the chosen nickname, else the profile name, never a placeholder', () => {
    expect(announcedNickOrName('Boby', 'custom', 'Mehboob', sanitizeNick)).toBe('Boby');
    expect(announcedNickOrName('', 'unset', 'Mehboob', sanitizeNick)).toBe('Mehboob');
    expect(announcedNickOrName('', 'unset', 'Member #12', sanitizeNick)).toBe('');
    expect(announcedNickOrName('Guest-1234', 'generated', '', sanitizeNick)).toBe('');
  });
  it('Hajj: friend chat always listens; presence + requests follow the default-on "Show me to people nearby" switch', () => {
    const fr = read('src/features/nearby/nearbyFriends.ts');
    expect(fr).toMatch(/function roomAllowed\(\): boolean \{\s*return nearbyAllowed\(\);/);
    expect(fr).toMatch(/export function friendChatAllowed\(\): boolean \{\s*return true;/);
    const svc = read('src/features/nearby/peopleNearbyService.ts');
    expect(svc).toContain('makePresenceBody(myPresenceNick(), now)');
    expect(svc).toContain('announcedNickOrName(');
  });
  it('the Friends screen and the New chat screen both show the list; the Add button sends a friend request', () => {
    expect(read('app/(modals)/friends.tsx')).toContain('<NearbyPeopleList />');
    expect(read('app/(modals)/new-chat.tsx')).toContain('<NearbyPeopleList />');
    const c = read('src/components/NearbyPeopleList.tsx');
    expect(c).toContain('sendNearbyFriendRequest(nid)');
    expect(c).toContain("router.push({ pathname: '/(modals)/friend-chat'");
  });
  it('Visible to others still decides: only Everyone announces a name', () => {
    expect(read('src/features/nearby/peopleNearbyService.ts')).toContain('publicNickFor(app.visibility');
  });
});

describe('Chats: New chat button, no "create a group" push (t601u)', () => {
  const chat = read('app/(tabs)/chat.tsx');
  it('a floating New chat button is always there and opens Nearby people / Friends / New group / Scan QR', () => {
    expect(chat).toContain('testID="newChatFab"');
    const sheet = read('src/components/NewChatSheet.tsx');
    for (const k of ["'nearby'", "'friends'", "'group'", "'qr'"]) expect(sheet).toContain(`key: ${k}`);
    expect(sheet).toContain("/(modals)/new-chat");
    expect(sheet).toContain("/(modals)/profile-qr-scan");
    expect(sheet).toContain("/(modals)/group-create");
  });
  it('the empty state offers New chat instead of Create a group, and friend chats are shown without any group', () => {
    const hero = chat.slice(chat.indexOf('groups.length === 0 && threads.length === 0'), chat.indexOf('<InviteNearbyCard />'));
    expect(hero).toContain('emptyNewChat');
    expect(hero).not.toContain('createGroup');
    expect(hero).not.toContain("/(modals)/group-create");
  });
});

describe('Add members from friends (t603u)', () => {
  it('only the creator / an admin sees the prominent row in Group info and the header button', () => {
    const roster = read('app/(modals)/group-roster.tsx');
    expect(roster).toContain('testID="addMembersBtn"');
    expect(roster).toContain('canAddMembers(group, selfMemberId)');
    expect(roster).toContain("addFriends: '1'");
    const th = read('app/(modals)/thread.tsx');
    // QA 2026-12-01: "Add members" moved from the crowded header into the thread overflow menu (same permission check).
    expect(th).toContain("addMembersLabel={headerLayout.menu.includes('addMembers')");
    expect(th).toContain('canAddMembers(group, selfId)');
    expect(read('src/components/chat/ThreadModals.tsx')).toContain('testID="menuAddMembers"');
    // tapping the group title opens Group info
    // Stage 1 round 2: the header also tells Group info which thread opened it (rosterThreadNav).
    expect(th).toContain("isGroup ? router.push({ pathname: '/(modals)/group-roster', params: { fromThread: thread } })");
  });
  it('the invite goes to the verified friend over their sealed friend chat (any transport) and the friend list is not limited to group members', () => {
    const m = read('src/components/group/InviteFriendsModal.tsx');
    expect(m).toContain('sendFriendDm(f.userId, withGroupInviteMark(message))');
    expect(m).toContain('friendsNotInGroup(friends, groupMemberIds)');
    expect(read('app/(modals)/group-edit.tsx')).toContain("params.addFriends === '1'");
  });
  it('a marked friend message is recognised as an invite; admin check', () => {
    const link = 'roam://join?room=g1&k=AAAAAAAAAAAAAAAAAAAAAAAA&name=Test';
    expect(parseGroupInviteText(withGroupInviteMark(`Join ${link}`))?.name).toBe('Test');
    expect(parseGroupInviteText(`Join ${link}`)).toBeNull();
    expect(canAddMembers(null, 1)).toBe(false);
  });
});

describe('Requests hides the developer row (t601u)', () => {
  it('the bridge probe contact is a developer row, a real person is not', () => {
    expect(isDeveloperTestContact({ senderId: '@hajj-umrah-offline-bridge:matrix.org', displayName: '', preview: 'Inbound round-trip test' })).toBe(true);
    expect(isDeveloperTestContact({ senderId: 'abc', displayName: 'X', preview: 'Inbound round-trip test 12:01' })).toBe(true);
    expect(isDeveloperTestContact({ senderId: 'abc', displayName: 'Ali', preview: 'salam' })).toBe(false);
  });
});

describe('friends survive the update (t601u)', () => {
  it('the friends store keeps its on-disk name and fields (no migration drops them)', () => {
    const s = read('src/store/useFriendsStore.ts');
    expect(s).toContain("name: 'umrah-friends-store-v10_2'");
    const fields = /partialize: \(s\) => \(\{([^}]+)\}\)/.exec(s)?.[1];
    expect(fields).toBeDefined();
    for (const field of ['friends', 'accountKeys', 'requests', 'blocked']) {
      expect(fields).toMatch(new RegExp(`\\b${field}: s\\.${field},`));
    }
    expect(s).not.toMatch(/version:\s*\d/);
  });
});

describe('copy', () => {
  it('has English for every key and translations that keep {n}', () => {
    const en = ui140('en');
    for (const v of Object.values(en)) expect(typeof v === 'string' && v.length > 0).toBe(true);
    for (const l of ['ar', 'ur', 'fr', 'es', 'tr', 'id', 'hi', 'bn', 'fa', 'ms', 'de', 'ru', 'zh', 'sw'] as const) {
      expect(ui140(l).morePhones).toContain('{n}');
      expect(ui140(l).addFriend).not.toBe(en.addFriend);
    }
    expect(ui140('kk').addFriend).toBe(en.addFriend); // falls back to English
  });
});
