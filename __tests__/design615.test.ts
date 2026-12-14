import fs from 'fs';
import path from 'path';
import { PLATINUM_EXTRAS_DAYLIGHT, PLATINUM_EXTRAS_DARK, PLATINUM_DAYLIGHT_THEME } from '../src/theme/platinumTokens';
import { contrastRatio } from '../src/theme/contrast';

const root = path.join(__dirname, '..');
const src = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('t615u design boards', () => {
  it('green app bar carries white text at AA in light and dark', () => {
    for (const e of [PLATINUM_EXTRAS_DAYLIGHT, PLATINUM_EXTRAS_DARK]) {
      expect(contrastRatio(e.appBarText, e.appBar)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('light outgoing bubble is light green with dark text; incoming is white', () => {
    expect(PLATINUM_EXTRAS_DAYLIGHT.bubbleInBg).toBe('#FFFFFF');
    expect(contrastRatio(PLATINUM_EXTRAS_DAYLIGHT.bubbleOutText, PLATINUM_EXTRAS_DAYLIGHT.bubbleOutBg)).toBeGreaterThanOrEqual(7);
    expect(PLATINUM_DAYLIGHT_THEME.primary).toMatch(/^#(0F|15)/i);
  });
  it('a fresh install follows the phone theme (system)', () => {
    expect(src('src/theme/themeBootstrap.ts')).toMatch(/raw == null[^\n]*'system'/);
  });
  it('Chats: mesh pill under the header, green FAB', () => {
    const c = src('app/(tabs)/chat.tsx');
    expect(c).toContain('testID="meshPill"');
    expect(c).toContain('testID="newChatFab"');
  });
  it('People: nearby-phones card', () => {
    expect(src('app/(tabs)/people.tsx')).toContain('people-nearby-card');
  });
  it('Group info: quick actions + red Leave group', () => {
    const g = src('app/(modals)/group-roster.tsx');
    for (const id of ['message', 'walkie', 'search', 'add']) expect(g).toContain(`'${id}'`);
    expect(g).toContain('testID="groupQuickActions"');
    expect(g).toContain('testID="leaveGroupBtn"');
  });
  it('SOS: one big red circle, no ad component on the screen', () => {
    const r = src('app/(tabs)/radar.tsx');
    expect(r).toContain('testID="sosBigButton"');
    expect(r).not.toMatch(/RemoveAdsCard|BannerAd|AdSlot/);
  });
  it('Profile: My QR row on my own profile', () => {
    expect(src('app/(modals)/person-profile.tsx')).toContain('profile-my-qr');
  });
  it('Connections toggles are shown directly', () => {
    expect(src('app/(modals)/settings.tsx')).toMatch(/useState\(true\);[^\n]*Connectivity toggles/);
  });
  it('thread uses wallpaper and the green app bar', () => {
    const t = src('app/(modals)/thread.tsx');
    expect(t).toContain('X.wallpaper');
    expect(t).toContain('X.appBar');
  });
});
