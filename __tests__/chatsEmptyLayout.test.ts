/** t542u: Chats empty state must never overlap the "Requests from linked networks" row (any screen / font scale). */
import * as fs from 'fs';
import * as path from 'path';
import { CHATS_EMPTY_TOP_GAP, chatsEmptyStyles, heroTopOffset } from '@/components/chat/chatsEmptyLayout';

const src = fs.readFileSync(path.join(__dirname, '..', 'app', '(tabs)', 'chat.tsx'), 'utf8');

describe('Chats empty state layout (t542u)', () => {
  it('old centred layout overlapped the row when content is taller than the space (large text)', () => {
    // 640 dp of content (Aa large) in 520 dp under the requests row -> hero starts 60 dp ABOVE the row's bottom.
    expect(heroTopOffset(520, 640, true)).toBeLessThan(0);
  });

  it.each([
    [300, 900],
    [520, 640],
    [800, 400],
    [400, 1600],
  ])('new layout keeps a positive gap (available %i, content %i)', (avail, content) => {
    expect(heroTopOffset(avail, content, false)).toBe(CHATS_EMPTY_TOP_GAP);
    expect(heroTopOffset(avail, content, false)).toBeGreaterThan(0);
  });

  it('hero is top-aligned scroll content without absolute positioning or negative margins', () => {
    expect(chatsEmptyStyles.emptyWrap.justifyContent).toBe('flex-start');
    expect(chatsEmptyStyles.emptyWrap.paddingTop).toBeGreaterThanOrEqual(16);
    const all = JSON.stringify(chatsEmptyStyles);
    expect(all).not.toMatch(/absolute|"margin(Top)?":-/);
  });

  it('chat.tsx scrolls the requests header and top-aligned hero together so neither consumes the other viewport', () => {
    const start = src.indexOf('groups.length === 0 && threads.length === 0 ? (');
    expect(start).toBeGreaterThan(0);
    const branch = src.slice(start, src.indexOf('<FlatList', start));
    const scroll = branch.indexOf('<ScrollView');
    const header = branch.indexOf('{headerCards}');
    const hero = branch.indexOf('<View style={styles.emptyWrap}>');
    const close = branch.lastIndexOf('</ScrollView>');
    expect(scroll).toBeGreaterThanOrEqual(0);
    expect(header).toBeGreaterThan(scroll);
    expect(hero).toBeGreaterThan(header);
    expect(close).toBeGreaterThan(hero);
    expect(branch).toContain('style={styles.emptyScroll}');
    expect(src).toContain('styles.requestsRow');
    expect(src).toContain('...chatsEmptyStyles');
  });
});
