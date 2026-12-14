/**
 * QA 2026-12-01 Hajj UI pass (evidence/claude-2026-12-01/ui/hajj): layout logic, colour-slot choice, string tables,
 * bidi helpers and a11y wiring for each fixed defect. No RN renderer in this Jest setup, so screens are checked
 * through their pure helpers plus a few static source checks.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { THEMES, THEME_IDS } from '@/theme/themes';
import { contrastRatio, readableInk } from '@/theme/contrast';
import { statusBannerSidePadding, FLOATING_BACK_EDGE, FLOATING_BACK_SIZE } from '@/components/statusBannerLayout';
import { threadHeaderLayout, MAX_THREAD_HEADER_ICONS } from '@/components/chat/threadHeaderLayout';
import { chatRowMenuItems, chatsHeaderMenuItems } from '@/features/chat/chatsMenus';
import { meshPillLayout } from '@/features/chat/meshPillLayout';
import { tabLabelFit } from '@/theme/tabBarLayout';
import { themeGridLayout, THEME_TILE_GAP } from '@/features/themes/themeGridLayout';
import { umrahTimerPalette } from '@/features/umrahTimer/umrahTimerPalette';
import { friendlyPermissionList, friendlyProblemDetail, permissionGroup } from '@/features/status/permissionCopy';
import { qaPolish, EN_WELCOME_NOTICE } from '@/i18n/qaPolish1201';
import { tree140 } from '@/i18n/settingsTree140';
import { localizeSystemNotice } from '@/i18n/systemNotices';
import { t } from '@/i18n/translations';
import { isolateLtrRun, signedNumberLabel, stepTitle } from '@/features/status/ltrIsolate';
import { bubbleStatus } from '@/features/status/deliveryCopy';
import { confirmationPresentation } from '@/features/status/confirmationPresentation';
import { AppType } from '@/theme/usePlatinum';
import { resolveFontStyle } from '@/theme/fonts';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const noop = () => undefined;

describe('People tab: top safe area (high)', () => {
  it('the tab pads the top inset itself (like Chats) and the embedded list does not pad it twice', () => {
    const people = read('app/(tabs)/people.tsx');
    expect(people).toMatch(/<SafeAreaView style=\{styles\.safe\} edges=\{\['top'\]\}/);
    expect(people).toContain('<FriendsModalInner section={section} embedded topInsetApplied');
    expect(people).toContain('safe: { flex: 1, backgroundColor: C.bg }');
    expect(read('app/(modals)/friends.tsx')).toContain("edges={embedded ? (topInsetApplied ? [] : ['top']) : undefined}");
  });
});

describe('Group thread header (high)', () => {
  it('keeps at most two trailing icons, the overflow menu last', () => {
    for (const isGroup of [true, false]) {
      for (const canAddMembers of [true, false]) {
        for (const hasPeer of [true, false]) {
          const l = threadHeaderLayout({ isGroup, canAddMembers, hasPeer });
          expect(l.icons.length).toBeLessThanOrEqual(MAX_THREAD_HEADER_ICONS);
          expect(l.icons[l.icons.length - 1]).toBe('menu');
          expect(l.menu).toEqual(expect.arrayContaining(['search', 'mute']));
        }
      }
    }
  });
  it('group: walkie in the header; add members (when allowed), search and mute in the menu', () => {
    expect(threadHeaderLayout({ isGroup: true, canAddMembers: true, hasPeer: false })).toEqual({ icons: ['walkie', 'menu'], menu: ['addMembers', 'search', 'mute'] });
    expect(threadHeaderLayout({ isGroup: true, canAddMembers: false, hasPeer: false }).menu).not.toContain('addMembers');
  });
  it('private chat: call in the header, never add members', () => {
    expect(threadHeaderLayout({ isGroup: false, canAddMembers: true, hasPeer: true })).toEqual({ icons: ['call', 'menu'], menu: ['search', 'mute'] });
  });
  it('title gets most of a 411 dp row (was ~40 px)', () => {
    const row = 411 - 12; // header paddingHorizontal 6
    const icons = threadHeaderLayout({ isGroup: true, canAddMembers: true, hasPeer: false }).icons.length;
    const used = 48 /* back */ + 40 /* avatar */ + icons * 48 + (2 + icons) * 8; /* gaps */
    expect(row - used).toBeGreaterThan(150);
  });
  it('header icons use the app-bar ink; the menu row for add members is accessible and translated', () => {
    const th = read('app/(modals)/thread.tsx');
    const header = th.slice(th.indexOf('<View style={[styles.header'), th.indexOf('{searchOpen ? ('));
    expect(header).not.toMatch(/color="#FFF"|colors\.textStrong/);
    expect(header).toContain('accessibilityLabel={strings.i18nChatMenu}');
    // search opens from the menu, so its bar has its own labelled close button
    expect(th).toMatch(/testID="threadSearchClose"[\s\S]{0,200}accessibilityLabel=\{strings\.close\}/);
    const menu = read('src/components/chat/ThreadModals.tsx');
    expect(menu).not.toContain('Mesh Active');
    expect(menu).not.toContain('Offline Store-and-Forward Ready');
    expect(menu).toMatch(/testID="menuAddMembers"[\s\S]{0,120}accessibilityRole="button"/);
  });
});

describe('Chats overflow menu (high)', () => {
  const labels = { searchAll: 'Search', status: 'Status', broadcast: 'Broadcast', mute: 'Mute', unmute: 'Unmute' };
  it('the header menu keeps every option, including Mute/Unmute', () => {
    const items = chatsHeaderMenuItems({ labels, muted: false, onSearchAll: noop, onStatus: noop, onBroadcast: noop, onToggleMute: noop });
    expect(items.map((i) => i.key)).toEqual(['searchAll', 'status', 'broadcast', 'mute']);
    expect(items[3]!.label).toBe('Mute');
    expect(chatsHeaderMenuItems({ labels, muted: true, onSearchAll: noop, onStatus: noop, onBroadcast: noop, onToggleMute: noop })[3]!.label).toBe('Unmute');
  });
  it('the row menu keeps all 5-6 options (Android Alerts showed only 3)', () => {
    const base = {
      hasMember: true, muted: false, pinned: false, archived: false, unreadOrMarked: true,
      labels: { mute: 'm', unmute: 'u', call: 'c', editGroup: 'e', pin: 'p', unpin: 'up', archive: 'a', unarchive: 'ua', markRead: 'r', markUnread: 'ur' },
      onToggleMute: noop, onCall: noop, onEditGroup: noop, onTogglePin: noop, onToggleArchive: noop, onToggleUnread: noop,
    };
    expect(chatRowMenuItems({ ...base, kind: 'group' }).map((i) => i.key)).toEqual(['mute', 'editGroup', 'pin', 'archive', 'unread']);
    expect(chatRowMenuItems({ ...base, kind: 'dm' }).map((i) => i.key)).toEqual(['mute', 'call', 'pin', 'archive', 'unread']);
  });
  it('uses the app action sheet (translated Cancel, Back / outside tap close it) instead of Alert', () => {
    const chat = read('app/(tabs)/chat.tsx');
    expect(chat).not.toMatch(/Alert\.alert\(strings\.chatsTitle/);
    expect(chat).not.toMatch(/Alert\.alert\(item\.title/);
    expect(chat).toContain('<MessageActions visible={!!menuSheet}');
    const sheet = read('src/components/chat/MessageActions.tsx');
    expect(sheet).toContain('onRequestClose={onClose}');
    expect(sheet).toMatch(/<Pressable style=\{styles\.backdrop\} onPress=\{onClose\}>/);
    expect(sheet).toContain('{strings.cancel}');
    expect(sheet).not.toMatch(/>\s*Cancel\s*</);
    expect(sheet).toContain('backgroundColor: X.scrim');
  });
});

describe('Wayfinder back button vs connection pill (medium)', () => {
  it('the banner keeps the floating back button corner free, mirrored for RTL', () => {
    const clear = FLOATING_BACK_EDGE + FLOATING_BACK_SIZE;
    expect(statusBannerSidePadding(true, false).paddingLeft).toBeGreaterThan(clear);
    expect(statusBannerSidePadding(true, true).paddingRight).toBeGreaterThan(clear);
    expect(statusBannerSidePadding(true, true).paddingLeft).toBe(16);
    expect(statusBannerSidePadding(false, false)).toEqual({ paddingLeft: 16, paddingRight: 16 });
  });
  it('GuideModalShell provides the context and a 48 dp button', () => {
    const shell = read('src/features/guides/GuideModalShell.tsx');
    expect(shell).toContain('<FloatingBackContext.Provider value>');
    expect(FLOATING_BACK_SIZE).toBeGreaterThanOrEqual(48);
    expect(read('src/components/StatusBanner.tsx')).toContain('statusBannerSidePadding(reserveBack, rtl)');
  });
});

describe('Ritual hub colours and contrast (medium)', () => {
  it('the Start Umrah card takes every colour from the palette', () => {
    const card = read('src/features/umrahTimer/UmrahTimerCard.tsx');
    expect(card).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
    expect(card).toContain('umrahTimerPalette(PlatinumTheme.colors)');
  });
  it('the step info card and + Complete round use palette slots', () => {
    const tawaf = read('app/(tabs)/tawaf.tsx');
    expect(tawaf).not.toContain("#0E242E");
    expect(tawaf).not.toContain("color=\"#FFF\"");
    expect(tawaf).toMatch(/primaryLapBtn: \{[^}]*backgroundColor: PlatinumTheme\.colors\.gold/);
    expect(tawaf).toContain('primaryLapTxt: { color: PlatinumTheme.colors.inkOnGold');
  });
  it.each(THEME_IDS)('%s: Start Umrah card, Complete round and the green-light note pass WCAG AA', (id) => {
    const c = THEMES[id].colors;
    const p = umrahTimerPalette(c);
    expect(contrastRatio(p.onButton, p.button)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.ink, p.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.muted, p.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.accent, p.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.inkOnGold, c.gold)).toBeGreaterThanOrEqual(4.5); // + Complete round
    expect(contrastRatio(c.inkOnGold, c.emerald)).toBeGreaterThanOrEqual(4.5); // green-light note
    expect(contrastRatio(c.gold, c.surfaceElevated)).toBeGreaterThanOrEqual(4.5); // step info title
    expect(contrastRatio(c.textPrimary, c.surfaceElevated)).toBeGreaterThanOrEqual(4.5); // step info body
  });
  it('the old Daylight pairs really failed (regression guard)', () => {
    const d = THEMES.daylight.colors;
    expect(contrastRatio('#0F1A16', d.emerald)).toBeLessThan(4.5);
    expect(contrastRatio('#000000', d.amber)).toBeLessThan(4.5);
  });
});

describe('Connection-status buttons contrast (medium)', () => {
  it.each(THEME_IDS)('%s: Turn on / Wi-Fi / Settings ink on amber passes AA', (id) => {
    const c = THEMES[id].colors;
    const ink = readableInk(c.amber, [c.inkOnGold, c.bg, c.surface, c.textStrong]);
    expect(contrastRatio(ink, c.amber)).toBeGreaterThanOrEqual(4.5);
  });
  it('readableInk skips non-hex candidates and falls back to the first', () => {
    expect(readableInk('#FFFFFF', ['rgba(0,0,0,1)', '#000000'])).toBe('#000000');
    expect(readableInk('#FFFFFF', [])).toBe('#000000');
  });
  it('no fixed black on the warning buttons', () => {
    const scr = read('app/(modals)/connection-status.tsx');
    expect(scr).not.toContain("color: '#000'");
    expect(scr).toContain('readableInk(PlatinumTheme.colors.amber');
  });
});

describe('Raw permission constants and error codes (medium)', () => {
  it('maps Android permissions to the names shown in system settings', () => {
    expect(permissionGroup('android.permission.ACCESS_FINE_LOCATION')).toBe('location');
    expect(permissionGroup('BLUETOOTH_SCAN')).toBe('nearbyDevices');
    expect(permissionGroup('NEARBY_WIFI_DEVICES')).toBe('nearbyDevices');
    expect(permissionGroup('POST_NOTIFICATIONS')).toBe('notifications');
    expect(permissionGroup('SOMETHING_NEW')).toBe('other');
  });
  it('de-duplicates and translates the list', () => {
    const raw = ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'BLUETOOTH_SCAN', 'BLUETOOTH_ADVERTISE', 'BLUETOOTH_CONNECT', 'NEARBY_WIFI_DEVICES'];
    expect(friendlyPermissionList(raw, 'en')).toBe('Location, Nearby devices');
    expect(friendlyPermissionList(raw, 'ar')).toBe('الموقع، الأجهزة القريبة');
    expect(friendlyPermissionList(['X_UNKNOWN', 'CAMERA'], 'en')).toBe('Camera, Other permissions');
    expect(friendlyPermissionList(raw, 'en')).not.toMatch(/[A-Z]{2,}_/);
  });
  it('Problems rows never show codes or constants', () => {
    expect(friendlyProblemDetail('Nearby discovery failed: 8029: MISSING_PERMISSION_NEARBY_WIFI_DEVICES', 'en')).toBe(qaPolish('en').problemMissingPermission);
    expect(friendlyProblemDetail('Nearby discovery failed: 8029: MISSING_PERMISSION_NEARBY_WIFI_DEVICES', 'ur')).toBe(qaPolish('ur').problemMissingPermission);
    expect(friendlyProblemDetail('advertise failed: 13: STATUS_ALREADY_ADVERTISING', 'en')).toBe(qaPolish('en').problemRadioCode);
    expect(friendlyProblemDetail('Busy, retrying', 'en')).toBe('Busy, retrying');
  });
  it('the screen uses the helpers', () => {
    const scr = read('app/(modals)/connection-status.tsx');
    expect(scr).not.toContain("denied.join(', ')");
    expect(scr).toContain('friendlyPermissionList(denied, language)');
    expect(scr).toContain('friendlyProblemDetail(');
  });
});

describe('Advisor card and Files typeface (medium)', () => {
  it('AppType carries no font family, so it resolves exactly like the rest of the app', () => {
    for (const style of Object.values(AppType)) {
      expect((style as { fontFamily?: string }).fontFamily).toBeUndefined();
      const plain = { fontSize: style.fontSize, fontWeight: style.fontWeight };
      expect(resolveFontStyle({ ...style }, false)?.fontFamily).toBe(resolveFontStyle(plain, false)?.fontFamily);
    }
  });
  it.each(['src/components/mesh/AdvisorCard.tsx', 'app/(modals)/files.tsx', 'src/components/ui/PlatinumListRow.tsx', 'src/components/ui/PlatinumEmptyState.tsx'])(
    '%s uses the app type scale (no explicit Plus Jakarta Sans)',
    (p) => {
      const src = read(p);
      expect(src).not.toMatch(/\bPType\b|fontFamily|FONT_FAMILIES/);
      expect(src).toContain('AppType.');
    },
  );
});

describe('English left in ar/ur (medium)', () => {
  const enStrings = qaPolish('en');
  it.each(['ar', 'ur'] as const)('%s: the new small table is fully translated', (lang) => {
    const s = qaPolish(lang);
    for (const k of ['meshMenuOffline', 'tapToMessage', 'inRangeTapToMessage', 'welcomeNotice', 'mutedA11y', 'problemMissingPermission', 'problemRadioCode'] as const) {
      expect(s[k]).not.toBe(enStrings[k]);
    }
    expect(s.meshMenuActive(3)).not.toBe(enStrings.meshMenuActive(3));
    for (const k of Object.keys(enStrings.permission) as (keyof typeof enStrings.permission)[]) expect(s.permission[k]).not.toBe(enStrings.permission[k]);
  });
  it('other languages fall back to English', () => {
    expect(qaPolish('fr')).toBe(enStrings);
  });
  it.each(['ar', 'ur'] as const)('%s: Settings section subtitles and row labels are translated', (lang) => {
    const en = tree140('en');
    const tr = tree140(lang);
    for (const k of Object.keys(en.secSub) as (keyof typeof en.secSub)[]) expect(tr.secSub[k]).not.toBe(en.secSub[k]);
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      if (k === 'secSub' || k === 'secTitle') continue;
      expect([k, tr[k]]).not.toEqual([k, en[k]]);
    }
  });
  it('the chat list preview and thread notices use the tables', () => {
    expect(read('src/hooks/useThreads.ts')).not.toContain("'Tap to message privately'");
    expect(read('app/(modals)/thread.tsx')).toContain('localizeSystemNotice(m, language)');
  });
  it('join notices stored in English are shown in the reader language', () => {
    const name = 'QA_Alpha';
    const stored = t('en').joinedViaInviteNotice.replace('{name}', name);
    expect(localizeSystemNotice({ id: 'join_g1_7_123', type: 'system', text: stored, senderName: name }, 'ar')).toBe(t('ar').joinedViaInviteNotice.replace('{name}', name));
    expect(localizeSystemNotice({ id: 'join_g1_7_123', type: 'system', text: t('ur').joinedViaQrNotice.replace('{name}', name), senderName: name }, 'en')).toBe(`${name} joined via QR code`);
  });
  it('the built-in welcome notice follows the language; unknown notices pass through', () => {
    expect(localizeSystemNotice({ id: 'welcome-sys', text: EN_WELCOME_NOTICE }, 'ur')).toBe(qaPolish('ur').welcomeNotice);
    expect(localizeSystemNotice({ id: 'welcome-sys', text: EN_WELCOME_NOTICE }, 'en')).toBe(EN_WELCOME_NOTICE);
    expect(localizeSystemNotice({ id: 'x1', text: 'custom' }, 'ar')).toBe('custom');
  });
});

describe('Font scale 2.0 and pill truncation (medium / low)', () => {
  it('keeps the label-fit helper compatible while navigation labels grow without shrinking or caps', () => {
    expect(tabLabelFit('Settings')).toEqual({ lines: 1, shrinkToFit: true });
    expect(tabLabelFit('الإعدادات')).toEqual({ lines: 1, shrinkToFit: true });
    expect(tabLabelFit('Hajj & Umrah')).toEqual({ lines: 2, shrinkToFit: false });
    const tabBar = read('src/components/ui/PlatinumTabBar.tsx');
    const label = tabBar.match(/<Text\b[^>]*>\{label\}<\/Text>/)?.[0] ?? '';
    expect(label).toContain('allowFontScaling');
    expect(label).not.toMatch(/adjustsFontSizeToFit|numberOfLines|maxFontSizeMultiplier/);
    expect(tabBar).toContain('event.nativeEvent.layout.height');
    const chat = read('app/(tabs)/chat.tsx');
    expect(chat).toContain('const tabBarHeight = useBottomTabBarHeight();');
    expect(chat).not.toContain('tabBarOccupiedHeight(');
  });
  it('the mesh pill wraps the advice at normal size and stacks at large font scales', () => {
    expect(meshPillLayout(1)).toEqual({ stacked: false, statusLines: 2, adviceLines: 2 });
    expect(meshPillLayout(2)).toEqual({ stacked: true, statusLines: 3, adviceLines: 2 });
    expect(meshPillLayout(Number.NaN).stacked).toBe(false);
  });
  it('the linked-networks requests title may wrap to two lines', () => {
    expect(read('app/(tabs)/chat.tsx')).toMatch(/styles\.requestsTitle, textAlignStyle\]\} numberOfLines=\{2\}/);
  });
});

describe('Bidi ordering in ar/ur (low)', () => {
  it('step titles keep the period between number and title in RTL', () => {
    expect(stepTitle(3, 'Tawaf', false)).toBe('3. Tawaf');
    const rtl = stepTitle(3, 'طواف', true);
    expect(rtl).toBe('‏3.‏ طواف');
    expect(rtl).not.toContain('⁦'); // no LTR isolate around "3."
  });
  it('signed numbers stay one LTR unit ("−1") in RTL labels', () => {
    expect(signedNumberLabel('‎−1 تراجع', true)).toBe('‏⁦−1⁩ تراجع');
    expect(signedNumberLabel('‎−1 واپس', true)).toBe('‏⁦−1⁩ واپس');
    expect(signedNumberLabel('−1 Undo', false)).toBe('−1 Undo');
  });
  it('a time like "6:13 PM" is isolated as one run in RTL', () => {
    expect(isolateLtrRun('6:13 PM', true)).toBe('⁦6:13 PM⁩');
    expect(isolateLtrRun('6:13 PM', false)).toBe('6:13 PM');
  });
});

describe('Read tick vs "Delivered" (low)', () => {
  it('a read message is labelled Read, otherwise the delivery state', () => {
    expect(bubbleStatus('delivered', 'read')).toBe('read');
    expect(bubbleStatus('delivered', 'delivered')).toBe('delivered');
    expect(bubbleStatus('relay', 'sent')).toBe('relay');
    const record = { msgId: 'ui-read-proof', recipients: [1, 2], ackedBy: [1], attempts: 1, lastLinks: 1, expired: false };
    expect(confirmationPresentation(record, [1, 2])).toMatchObject({ phase: 'read', confirmed: 2, total: 2 });
    expect(confirmationPresentation(record)).toMatchObject({ phase: 'partial', confirmed: 1, total: 2 });
    const status = read('src/components/mesh/DeliveryStatus.tsx');
    expect(status).toContain('confirmationPresentation(record, reads, queued)');
    expect(status).toMatch(/state\.phase === 'read'\s*\?\s*t\(language\)\.tickReadA11y/);
    expect(status).toMatch(/state\.phase === 'confirmed' \|\| state\.phase === 'partial'\s*\?\s*countLabel/);
    expect(status).toContain("replace('{count}', String(state.confirmed))");
    expect(status).toContain("replace('{total}', String(state.total))");
  });
});

describe('Theme picker grid (low)', () => {
  it('tiles fill the row evenly (centred grid)', () => {
    for (const w of [343, 379, 411, 600]) {
      const { columns, tileWidth } = themeGridLayout(w);
      const used = columns * tileWidth + (columns - 1) * THEME_TILE_GAP;
      expect(w - used).toBeGreaterThanOrEqual(0);
      expect(w - used).toBeLessThan(columns);
    }
    expect(themeGridLayout(379).columns).toBe(3);
    expect(themeGridLayout(0)).toEqual({ columns: 3, tileWidth: 104 });
  });
  it('the Match system dark half is drawn over the light mock', () => {
    const src = read('src/features/themes/ThemePicker.tsx');
    expect(src.indexOf('styles.mockBtn')).toBeLessThan(src.indexOf('theme-system-dark-half'));
  });
});

describe('Haram map LEVEL badge (low)', () => {
  it.each(THEME_IDS)('%s: gold label on the palette glass surface', (id) => {
    const src = read('src/components/HaramVectorMap.tsx');
    expect(src).toContain('backgroundColor: X.surfaceGlass');
    const c = THEMES[id].colors;
    expect(contrastRatio(c.gold, c.surface)).toBeGreaterThanOrEqual(4.5);
  });
});
