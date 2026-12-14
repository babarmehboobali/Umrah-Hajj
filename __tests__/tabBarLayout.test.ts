import * as fs from 'fs';
import * as path from 'path';
import {
  TAB_BAR_CONTENT_GAP,
  TAB_BAR_MIN_BOTTOM_INSET,
  TAB_BAR_PADDING_TOP,
  tabBarContentHeight,
  tabBarLabelBlockHeight,
  tabBarMinHeight,
  tabBarOccupiedHeight,
  tabBarScrollPadding,
} from '@/theme/tabBarLayout';

describe('tabBarOccupiedHeight', () => {
  it('is taller than the pre-11.4.2 62 dp chrome at the default font scale', () => {
    const inset = 8;
    const occupied = tabBarOccupiedHeight(inset, 1);
    expect(occupied).toBeGreaterThan(62 + inset);
    // 32 icon + 8 gap + 32 two-line labels + 8 + 6 paddingTop + 8 inset = 94
    expect(occupied).toBe(94);
    expect(tabBarMinHeight(inset, 1)).toBe(occupied);
  });

  it('uses the minimum inset when the system reports 0', () => {
    expect(tabBarOccupiedHeight(0, 1)).toBe(tabBarOccupiedHeight(TAB_BAR_MIN_BOTTOM_INSET, 1));
  });

  it('grows with the system font scale so a large-type tab bar is fully padded', () => {
    const inset = 24;
    const normal = tabBarOccupiedHeight(inset, 1);
    const large = tabBarOccupiedHeight(inset, 1.6);
    const huge = tabBarOccupiedHeight(inset, 2);
    expect(large).toBeGreaterThan(normal);
    expect(huge).toBeGreaterThan(large);
    expect(tabBarLabelBlockHeight(2)).toBe(64);
    expect(tabBarScrollPadding(inset, 2)).toBe(huge + TAB_BAR_CONTENT_GAP);
  });

  it('includes paddingTop in both occupied height and minHeight (lockstep)', () => {
    const inset = 48;
    const occupied = tabBarOccupiedHeight(inset, 1);
    expect(occupied).toBe(tabBarContentHeight(1) + TAB_BAR_PADDING_TOP + inset);
    expect(tabBarMinHeight(inset, 1)).toBe(occupied);
  });

  it('treats a non-finite font scale or inset as a safe default', () => {
    expect(tabBarOccupiedHeight(Number.NaN, Number.NaN)).toBe(tabBarOccupiedHeight(TAB_BAR_MIN_BOTTOM_INSET, 1));
    expect(tabBarOccupiedHeight(-4, 0)).toBe(tabBarOccupiedHeight(TAB_BAR_MIN_BOTTOM_INSET, 1));
  });
});

describe('tab screens pad for the two-line bar', () => {
  const root = path.join(__dirname, '..');
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  it('puts the Chats empty state in a ScrollView with listBottomPad', () => {
    const src = read('app/(tabs)/chat.tsx');
    expect(src).toContain('tabBarScrollPadding');
    expect(src).toMatch(/groups\.length === 0[\s\S]*<ScrollView/);
    expect(src).toContain('paddingBottom: listBottomPad');
    // 11.8.0: the empty-state styles live in the shared chatsEmptyLayout module (same as RoamMesh).
    expect(src).toContain('...chatsEmptyStyles');
    const shared = read('src/components/chat/chatsEmptyLayout.ts');
    const wrap = shared.match(/emptyWrap:\s*\{[^}]*\}/);
    expect(wrap?.[0]).toContain('paddingTop: CHATS_EMPTY_TOP_GAP');
    expect(shared).toContain('CHATS_EMPTY_TOP_GAP = 24');
    // Top-aligned only: never centred (centring overflowed upward over the requests row at large text).
    expect(wrap?.[0]).not.toMatch(/justifyContent:\s*'center'/);
    expect(wrap?.[0]).not.toContain('flex: 1');
  });

  it('pads the other tab ScrollViews and docks the Nearby walkie below content', () => {
    for (const rel of [
      'app/(tabs)/radar.tsx',
      'app/(tabs)/tawaf.tsx',
      'app/(tabs)/ziyarah.tsx',
      'app/(tabs)/vault.tsx',
      'app/(tabs)/guide.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('tabBarScrollPadding');
      expect(src).toContain('paddingBottom: listBottomPad');
    }
    const nearby = read('app/(modals)/connection-status.tsx');
    expect(nearby).toContain('walkieDock');
    expect(nearby).toContain('style={styles.scroll}');
  });
});
