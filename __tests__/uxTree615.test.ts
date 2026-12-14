import * as fs from 'fs';
import * as path from 'path';
import { SETTINGS_SECTION_IDS, parseSettingsSection } from '../src/settings/settingsTree';
import { tree140 } from '../src/i18n/settingsTree140';
import { filterThreads } from '../src/features/chat/threadFilter';
import { BUBBLE, TOKENS, bubbleMaxWidth, SIZES } from '../src/theme/designTokens';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const exists = (p: string) => fs.existsSync(path.join(__dirname, '..', p));
const HAJJ = exists('app/(tabs)/prefs.tsx');

describe('t615u: Settings tree (UX spec §4, exact order)', () => {
  it('has the 12 sections in the specified order', () => {
    expect([...SETTINGS_SECTION_IDS]).toEqual(['profile', 'privacy', 'connections', 'notifications', 'walkie', 'appearance', 'language', 'battery', 'storage', 'ads', 'help', 'about']);
  });
  it('English titles match the spec; unknown languages fall back to English', () => {
    const en = tree140('en' as never);
    expect(SETTINGS_SECTION_IDS.map((id) => en.secTitle[id])).toEqual(['My profile', 'Privacy & security', 'Connections & mesh', 'Notifications', 'Walkie-talkie', 'Appearance', 'Language', 'Battery & data', 'Storage', 'Remove ads', 'Help & support', 'About']);
    expect(tree140('xx' as never).secTitle.privacy).toBe('Privacy & security');
    expect(tree140('ar' as never).secTitle.privacy).not.toBe('Privacy & security');
  });
  it('parseSettingsSection accepts only known ids', () => {
    expect(parseSettingsSection('walkie')).toBe('walkie');
    expect(parseSettingsSection(['ads'])).toBe('ads');
    expect(parseSettingsSection('nope')).toBeNull();
    expect(parseSettingsSection(undefined)).toBeNull();
  });
  it('settings screen renders one block per section and the hub when no section is given', () => {
    const s = read('app/(modals)/settings.tsx');
    expect(s).toContain('<SettingsHub');
    for (const id of SETTINGS_SECTION_IDS) expect(s).toContain(`sec === '${id}'`);
  });
  it('every relay / courier / bridge / visibility / battery / walkie / ads control lives in settings.tsx only', () => {
    const s = read('app/(modals)/settings.tsx');
    // B3.4 RC: the relay and bridge switches live in RelayControlsSection, which only settings.tsx renders.
    for (const k of ['<NetworkCenterCard', '<RelayControlsSection', 'VisibilityPicker', 'setBatterySaver', 'WalkieSettingsBlock', 'RemoveAdsCard']) expect(s).toContain(k);
    const sec = read('src/components/mesh/RelayControlsSection.tsx');
    for (const k of ['setCommunityRelay', 'setInternetBridge']) expect(sec).toContain(k);
    const dirs = ['app/(tabs)', 'app/(modals)'];
    const offenders: string[] = [];
    for (const d of dirs) {
      for (const f of fs.readdirSync(path.join(__dirname, '..', d))) {
        if (!/\.tsx$/.test(f) || f === 'settings.tsx' || f === 'radio-diagnostics.tsx' || f === 'trip-pass.tsx') continue;
        const txt = read(`${d}/${f}`);
        if (/<NetworkCenterCard|<WalkieSettingsBlock|<VisibilityPicker|<RemoveAdsCard|setCommunityRelay\(|setInternetBridge\(/.test(txt)) offenders.push(`${d}/${f}`);
      }
    }
    expect(offenders).toEqual([]);
  });
  it('Connections & mesh keeps the courier card on top and relay/bridge under Advanced', () => {
    const s = read('app/(modals)/settings.tsx');
    const conn = s.slice(s.indexOf("sec === 'connections'"), s.indexOf("sec === 'notifications'"));
    expect(conn).toContain('rangeSectionTitle');
    expect(conn.indexOf('<NetworkCenterCard')).toBeGreaterThan(-1);
    expect(conn.indexOf('<NetworkCenterCard')).toBeLessThan(conn.indexOf('advancedOpen ? ('));
    // B3.4 RC (owner directive INTERNET_BRIDGE_ENABLEMENT item 6): the four volunteer controls and the bridge switch moved
    // OUT of Advanced into one accessible section above the courier card; Advanced keeps the station and the mailbox.
    expect(conn.indexOf('<RelayControlsSection')).toBeLessThan(conn.indexOf('<NetworkCenterCard'));
    expect(conn.slice(conn.indexOf('advancedOpen ? ('))).not.toMatch(/settingsCommunityRelay|settingsInternetBridge/);
    expect(conn.slice(conn.indexOf('advancedOpen ? ('))).toMatch(/stationTitle[\s\S]*mailboxTitle/);
  });
  it('the Settings tab shows the hub; the Settings tab and People tab exist', () => {
    const tab = read(HAJJ ? 'app/(tabs)/prefs.tsx' : 'app/(tabs)/more.tsx');
    expect(tab).toContain('<SettingsHub');
    expect(exists('app/(tabs)/people.tsx')).toBe(true);
  });
});

describe('t615u: navigation (parent decision overrides spec: Settings stays a tab)', () => {
  const layout = read('app/(tabs)/_layout.tsx');
  const visible = (name: string) => new RegExp(`name="${name}"[\\s\\S]{0,420}?/>`).exec(layout)?.[0] ?? '';
  it('Roam: Chats, People, SOS, Settings. Hajj: Chats, People, Hajj & Umrah guides, SOS, Settings', () => {
    const order = [...layout.matchAll(/<Tabs\.Screen\s+name="(\w+)"/g)].map((m) => m[1] as string);
    const shown = order.filter((n) => !/href: null/.test(visible(n)));
    if (HAJJ) expect(shown).toEqual(['chat', 'people', 'tawaf', 'radar', 'prefs']);
    else expect(shown).toEqual(['chat', 'people', 'radar', 'more']);
  });
  it('SOS stays one tap from Chats and ad-free', () => {
    expect(read('app/(tabs)/chat.tsx')).toContain("router.push('/(modals)/sos-lost-card')");
    expect(read('app/(tabs)/radar.tsx')).not.toMatch(/BannerAdSlot|RewardedAd|showInterstitial/);
  });
});

describe('t615u: People tab', () => {
  it('has Nearby / Friends / Requests segments built from the shared friends content', () => {
    const p = read('app/(tabs)/people.tsx');
    expect(p).toContain('people-seg-');
    for (const id of ['nearby', 'friends', 'requests']) expect(p).toContain(`id: '${id}'`);
    expect(p).toContain('FriendsModalInner');
    const f = read('app/(modals)/friends.tsx');
    expect(f).toContain("show('nearby')");
    expect(f).toContain("show('friends')");
    expect(f).toContain("show('requests')");
    expect(f).toContain('<NearbyPeopleList');
  });
});

describe('t615u: Chats list filters and header', () => {
  const items = [
    { id: 'a', kind: 'friend' as const, unread: 2 },
    { id: 'b', kind: 'group' as const, unread: 0 },
    { id: 'c', kind: 'dm' as const, unread: 0 },
    { id: 'd', kind: 'group' as const, unread: 5 },
  ];
  it('filters All / Unread / Friends / Groups', () => {
    expect(filterThreads(items, 'all')).toHaveLength(4);
    expect(filterThreads(items, 'unread').map((i) => i.id)).toEqual(['a', 'd']);
    expect(filterThreads(items, 'unread', { c: true }).map((i) => i.id)).toEqual(['a', 'c', 'd']);
    expect(filterThreads(items, 'friends').map((i) => i.id)).toEqual(['a']);
    expect(filterThreads(items, 'groups').map((i) => i.id)).toEqual(['b', 'd']);
  });
  it('header has QR, search and a profile avatar that opens My profile; FAB and SOS shortcut remain', () => {
    const c = read('app/(tabs)/chat.tsx');
    expect(c).toContain('testID="headerScanQr"');
    expect(c).toContain('testID="headerProfile"');
    expect(c).toContain("openMemberProfile('self')");
    expect(c).toContain('newChatFab');
    expect(c).toContain('testID="sosShortcut"');
    expect(c).toContain('chatFilter-');
  });
});

describe('t615u: bubble spec and tokens', () => {
  it('tokens match the spec', () => {
    expect(BUBBLE).toMatchObject({ maxWidthPct: 0.82, groupIncomingMaxPct: 0.78, minWidth: 64, padH: 12, padV: 9, fontSize: 16, lineHeight: 22, timeSize: 11, senderNameSize: 13, radius: 16, groupAvatar: 30 });
    expect(TOKENS.light.primary).toBe('#047857');
    expect(TOKENS.dark.outgoing).toBe('#075E4D');
    expect(SIZES.touchTarget).toBe(48);
    expect(bubbleMaxWidth(360, false)).toBe(295);
    expect(bubbleMaxWidth(360, true)).toBe(280);
  });
  it('thread and ChatBubble implement the spec numbers (no fixed height, wrapping text)', () => {
    const th = read('app/(modals)/thread.tsx');
    expect(th).toMatch(/bubble: \{ maxWidth: '82%', minWidth: 64, borderRadius: 16, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 9 \}/);
    expect(th).toMatch(/text: \{[^}]*fontSize: 16, lineHeight: 22/);
    expect(th).toContain('bubbleStyle(mine, firstOfRun, rtl, isGroup && !mine)');
    const cb = read('src/components/chat/ChatBubble.tsx');
    expect(cb).toContain("groupIncoming ? '78%' : '82%'");
    expect(cb).not.toMatch(/height:\s*\d/);
  });
});
