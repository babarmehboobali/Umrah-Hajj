/**
 * Stage 1 round 4 (device, Hajj): on the Chats tab the rows were hidden under the header cards (emergency row, mesh
 * pill, filters, the "Live group" notice, the smart hint, "Requests from linked networks"). Those cards were fixed above
 * the FlatList, so on a phone-sized screen the list kept a 9-19 px viewport and the rows could not be scrolled into
 * view. The cards are now the top of the list's own scroll content (ListHeaderComponent): they scroll away and every
 * row can be reached. Only the status chip and the title bar stay fixed.
 */
import * as fs from 'fs';
import * as path from 'path';

const src = fs.readFileSync(path.join(__dirname, '..', 'app', '(tabs)', 'chat.tsx'), 'utf8');

function block(from: string, to: string): string {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + from.length);
  expect(a).toBeGreaterThan(0);
  expect(b).toBeGreaterThan(a);
  return src.slice(a, b);
}

describe('R4: Chats header cards scroll with the rows', () => {
  it('the cards are one element (headerCards) holding every card that used to sit above the list', () => {
    const cards = block('const headerCards = (', '\n  );\n');
    for (const marker of ['styles.emergencyRow', 'testID="meshPill"', 'styles.searchWrap', 'chatFilter-', 'styles.noticeBar', 'testID="smartHint"', 'styles.requestsRow']) {
      expect([marker, cards.includes(marker)]).toEqual([marker, true]);
    }
  });

  it('the FlatList renders them as the top of its scroll content', () => {
    const list = block('<FlatList', 'renderItem=');
    expect(list).toMatch(/ListHeaderComponent=\{\s*<View>\s*\{headerCards\}/);
  });

  it('nothing but the status chip and the title bar is fixed above the list', () => {
    const ret = src.slice(src.indexOf('  return (\n    <SafeAreaView style={styles.safe}'));
    const fixed = ret.slice(0, ret.indexOf('{groups.length === 0 && threads.length === 0 ? ('));
    for (const marker of ['styles.emergencyRow', 'testID="meshPill"', 'styles.noticeBar', 'testID="smartHint"', 'styles.requestsRow', 'chatFilter-']) {
      expect([marker, fixed.includes(marker)]).toEqual([marker, false]);
    }
    expect(fixed).toContain('<StatusBanner />');
    expect(fixed).toContain('<View style={styles.header}>');
  });
});
