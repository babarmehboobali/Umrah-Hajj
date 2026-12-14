import * as fs from 'fs';
import * as path from 'path';
import {
  GROUP_INVITE_MARK, canAddMembers, isInvitableFriend, parseGroupInviteText, withGroupInviteMark,
} from '@/engines/FriendGroupInvite';
import { DEFAULT_VISIBILITY, announcesPresence, normalizeVisibility, onlineFlagFor, publicNickFor } from '@/features/privacy/visibility';
import { LOCALE_DICT, t } from '@/i18n/translations';
import type { MeshGroup } from '@/types';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p: string) => fs.existsSync(path.join(root, p));
const KEY = 'A'.repeat(43) + '=';
const link = `://join?room=r1&k=${encodeURIComponent(KEY)}&name=Love`;

describe('group add-members from friends', () => {
  const msg = withGroupInviteMark(`Join my group "Love": x${link}\nGet the app: https://play.google.com/store/apps/details?id=x`);
  test('marker is invisible, idempotent, and the readable invite stays for older versions', () => {
    expect(withGroupInviteMark(msg)).toBe(msg);
    expect(msg.endsWith(GROUP_INVITE_MARK)).toBe(true);
    expect(msg).toContain('Join my group');
    expect(msg).toContain('play.google.com');
    expect(GROUP_INVITE_MARK.replace(/[\u2062\u2063]/g, '')).toBe('');
  });
  test('parses a marked invite; refuses unmarked text, missing/short keys', () => {
    const scheme = exists('app.json') && read('app.json').includes('roammesh') ? 'roammesh' : 'umrahoffline';
    const m = withGroupInviteMark(`hi ${scheme}${link}`);
    const info = parseGroupInviteText(m);
    expect(info).toMatchObject({ room: 'r1', key: KEY, name: 'Love' });
    expect(parseGroupInviteText(`hi ${scheme}${link}`)).toBeNull();
    expect(parseGroupInviteText(withGroupInviteMark(`${scheme}://join?room=r1&k=short`))).toBeNull();
    expect(parseGroupInviteText(withGroupInviteMark('no link here'))).toBeNull();
    expect(parseGroupInviteText(withGroupInviteMark(`${scheme}://join?k=${KEY}`))).toBeNull();
  });
  test('only the creator or an admin can add; only verified friends can be picked', () => {
    const g = { admins: [1001] } as unknown as MeshGroup;
    expect(canAddMembers(g, 1001)).toBe(true);
    expect(canAddMembers(g, 2002)).toBe(false);
    expect(canAddMembers(null, 1001)).toBe(false);
    expect(isInvitableFriend({ userId: 'u1', ed25519PublicKeyHex: 'a'.repeat(64) })).toBe(true);
    expect(isInvitableFriend({ userId: '', ed25519PublicKeyHex: 'a'.repeat(64) })).toBe(false);
    expect(isInvitableFriend({ userId: 'nostr:abc' })).toBe(false); // bitchat / Nostr strangers: no key, never added
    expect(isInvitableFriend(undefined)).toBe(false);
  });
  test('wiring: E2E friend DM with retry, admin gate, Leave button, create-flow, no strangers', () => {
    const modal = read('src/components/group/InviteFriendsModal.tsx');
    expect(modal).toContain('canAddMembers');
    expect(modal).toContain('sendFriendDm');
    expect(modal).toContain('withGroupInviteMark');
    const nf = read('src/features/nearby/nearbyFriends.ts');
    expect(nf).toContain('parseGroupInviteText');
    expect(nf).toContain('joinGroupFromFriend');
    expect(nf).toContain("'groupAdded'");
    const chat = read('app/(modals)/friend-chat.tsx');
    expect(chat).toContain('groupAddedByFriend');
    expect(chat).toContain('leaveGroup');
    const create = read('app/(modals)/group-create.tsx');
    expect(create).toContain('groupCreateChooseFriends');
    expect(create).toContain('groupCreateShowQr'); // QR / invite path for non-friends stays
    expect(read('app/(modals)/group-edit.tsx')).toContain("addFriends");
  });
});

describe('Visible to others', () => {
  test('default is Everyone nearby; bad values fall back to it', () => {
    expect(DEFAULT_VISIBILITY).toBe('everyone');
    expect(normalizeVisibility('nope')).toBe('everyone');
    expect(normalizeVisibility(undefined)).toBe('everyone');
    expect(normalizeVisibility('friends')).toBe('friends');
    expect(normalizeVisibility('hidden')).toBe('hidden');
  });
  test('only Everyone advertises a name / presence; Hidden also turns the online flag off', () => {
    expect(announcesPresence('everyone')).toBe(true);
    expect(announcesPresence('friends')).toBe(false);
    expect(announcesPresence('hidden')).toBe(false);
    expect(publicNickFor('everyone', 'Sam')).toBe('Sam');
    expect(publicNickFor('friends', 'Sam')).toBe('');
    expect(publicNickFor('hidden', 'Sam')).toBe('');
    expect(onlineFlagFor('everyone', true)).toBe(true);
    expect(onlineFlagFor('friends', true)).toBe(true);
    expect(onlineFlagFor('hidden', true)).toBe(false);
    expect(onlineFlagFor('everyone', false)).toBe(false);
  });
  test('independent of relaying; SOS never consults it', () => {
    const files = ['src/engines/P2PMeshBridge.ts', 'src/engines/MeshSession.ts', 'src/features/safety'].filter(exists);
    const bridge = read('src/engines/P2PMeshBridge.ts');
    const sos = bridge.slice(bridge.indexOf('private async startSosBroadcast'));
    expect(sos.slice(0, 2500)).not.toMatch(/visibility|announcesPresence/);
    expect(files.length).toBeGreaterThan(0);
    const relay = ['src/mesh/smartpathRelay.ts', 'src/features/range/rangeDefaults.ts'].filter(exists).map(read).join('\n');
    expect(relay).not.toMatch(/visibility/);
  });
  test('setting is persisted, shown in Settings and in the first-launch notice', () => {
    const store = read('src/store/useAppStore.ts');
    expect(store).toContain('visibility');
    expect(store).toContain('normalizeVisibility');
    expect(read('app/(modals)/settings.tsx')).toContain('<VisibilityPicker');
    expect(read('src/components/mesh/RangeNoticeBanner.tsx')).toContain('<VisibilityPicker compact');
    const radio = exists('src/features/nearby/nearbyService.ts') ? 'src/features/nearby/nearbyService.ts' : 'src/features/nearby/peopleNearbyService.ts';
    expect(read(radio)).toContain('announcesPresence');
    const pick = read('src/components/mesh/VisibilityPicker.tsx');
    expect(pick).toContain('isRtlLanguage');
    expect(pick).toMatch(/minHeight:\s*48/);
  });
});

describe('simpler navigation and plain words', () => {
  const NEW_KEYS = ['groupAddedByFriend', 'groupCreateAskTitle', 'groupCreateChooseFriends', 'groupCreateShowQr', 'connStatusNoMembersHelp',
    'moreAdvanced', 'visTitle', 'visEveryone', 'visEveryoneDesc', 'visFriends', 'visFriendsDesc', 'visHidden', 'visHiddenDesc', 'visSosNote'];
  const langs = Object.keys(LOCALE_DICT);
  test('new strings exist in all 26 languages', () => {
    expect(langs).toHaveLength(26);
    const bad: string[] = [];
    for (const l of langs) {
      const s = t(l as never) as unknown as Record<string, string>;
      for (const k of NEW_KEYS) if (typeof s[k] !== 'string' || s[k].trim() === '') bad.push(`${l}.${k}`);
    }
    expect(bad).toEqual([]);
  });
  test('main strings avoid the words mesh / DTN / ratchet / capability (English)', () => {
    const en = t('en' as never) as unknown as Record<string, string>;
    const bad = new RegExp('\\b(mesh|dtn|ratchet|capabilit)', 'i');
    const offenders = [...NEW_KEYS, 'addFromFriends', 'connStatusTitle'].filter((k) => bad.test(en[k] ?? ''));
    expect(offenders).toEqual([]);
  });
  test('group-invite text keeps {group}/{name} placeholders in every language', () => {
    for (const l of langs) {
      const v = (t(l as never) as unknown as Record<string, string>).groupAddedByFriend;
      expect(v).toContain('{group}');
      expect(v).toContain('{name}');
    }
  });
  test('three main tabs, SOS one tap, technical screens under Advanced', () => {
    const layout = read('app/(tabs)/_layout.tsx');
    expect(layout).toContain("'SOS'");
    expect(layout).toMatch(/name="(nearby|ziyarah)"[\s\S]{0,300}href: null/);
    expect(read('app/(tabs)/chat.tsx')).toContain("router.push('/(modals)/sos-lost-card')");
    const settingsTab = read('app/(modals)/settings.tsx');
    expect(settingsTab).toContain('tr.advanced');
    expect(settingsTab).toContain('accessibilityState={{ expanded: advancedOpen }}');
    expect(settingsTab).toMatch(/radio-diagnostics/);
    expect(read('app/(modals)/connection-status.tsx')).toContain('connStatusNoMembersHelp');
  });
});
