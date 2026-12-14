import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const has = (p: string) => fs.existsSync(path.join(__dirname, '..', p));

/** t615u: one place that proves every earlier field item is still wired (behaviour is covered by the named suites). */
describe('acceptance: earlier items still wired', () => {
  it('nearby list uses the same source as the counter; Add friend > Accept > Message with no group (field140, friendAcceptRetry140)', () => {
    const list = read('src/components/NearbyPeopleList.tsx');
    expect(list).toContain('buildNearbyPeople');
    // One phone may have multiple links. Counting anonymous people from radios is invalid.
    expect(list).toContain('radioLinkLabel(language, radioLinks)');
    expect(list).not.toContain('unnamedCount(radioLinks');
    expect(list).not.toContain('u.morePhones');
    expect(list).toContain('sendNearbyFriendRequest');
    expect(read('app/(modals)/friends.tsx')).toContain('sendNearbyFriendAck');
    expect(has('__tests__/friendAcceptRetry140.test.ts')).toBe(true);
  });
  it('New chat FAB and sheet', () => {
    expect(read('app/(tabs)/chat.tsx')).toContain('newChatFab');
    expect(has('app/(modals)/new-chat.tsx')).toBe(true);
  });
  it('friends persist (store name unchanged, friends/requests/blocked persisted)', () => {
    const s = read('src/store/useFriendsStore.ts');
    expect(s).toContain("name: 'umrah-friends-store-v10_2'");
    expect(s).toMatch(/partialize[\s\S]{0,200}friends: s\.friends/);
  });
  it('Matrix developer row is hidden from Requests', () => {
    expect(read('src/interop/contacts/foreignContacts.ts')).toMatch(/pendingIncoming[\s\S]{0,200}!isDeveloperTestContact/);
  });
  it('Add members from friends, You were added notice, Leave group', () => {
    expect(read('app/(modals)/thread.tsx')).toContain('onAddMembers='); // QA 2026-12-01: in the overflow menu
    expect(read('app/(modals)/friend-chat.tsx')).toContain('groupAddedByFriend');
    expect(read('app/(modals)/group-roster.tsx')).toContain('confirmLeaveGroup(group.groupId, strings');
  });
  it('admin delete-for-everyone with signed tombstone and a forged-delete test', () => {
    expect(has('src/mesh/AdminDelete.ts')).toBe(true);
    const t = read('__tests__/adminDelete140.test.ts');
    expect(t).toContain('rejects a forged signature made by a non-admin');
    expect(read('src/store/useMeshStore.ts')).toContain('tombstone');
  });
  it('internet bridge ON by default on fresh install and on upgrade (t610u)', () => {
    const t = read('__tests__/internetBridgeDefault140.test.ts');
    expect(t).toContain('fresh install: ON');
    expect(t).toContain('upgrade from 1.3.0 / 11.8.0');
    expect(read('src/store/useAppStore.ts')).toContain('internetBridgeUserOff');
  });
  it('a profile opens from every tap target', () => {
    expect(has('app/(modals)/person-profile.tsx')).toBe(true);
    for (const f of ['app/(modals)/thread.tsx', 'app/(modals)/group-roster.tsx', 'app/(modals)/friends.tsx', 'app/(modals)/requests.tsx', 'src/components/NearbyPeopleList.tsx']) {
      expect(read(f)).toMatch(/openMemberProfile|openFriendProfile|openNearbyProfile/);
    }
  });
  it('group chat and group info carry no settings cards; walkie sits behind a header icon', () => {
    const th = read('app/(modals)/thread.tsx');
    expect(th).not.toMatch(/<NetworkCenterCard|<WalkieHoldToTalk|<WalkieSettingsBlock|<RemoveAdsCard/);
    expect(th).toContain('testID="headerWalkie"');
    expect(read('app/(modals)/group-roster.tsx')).not.toMatch(/<NetworkCenterCard|<WalkieHoldToTalk/);
  });
});
