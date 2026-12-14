/**
 * t348u regression: the "People near you" row put avatar + text + Call + Scan in ONE row, so the text column was
 * squeezed to ~0 px and wrapped one letter per line, stretching the card over the whole screen. Guard the fix
 * statically (no RN renderer in this Jest setup): text column can shrink but keeps the row, actions wrap on their own
 * row, and nothing in the card uses a fixed height or flex:1 inside the ScrollView.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const src = readFileSync(join(__dirname, '..', 'app', '(modals)', 'friends.tsx'), 'utf8');
const style = (name: string) => {
  const m = new RegExp(`\\n  ${name}: (\\{[^\\n]*\\}|\\{[\\s\\S]*?\\n  \\}),`).exec(src);
  if (!m) throw new Error(`style ${name} not found`);
  return m[1]!;
};

describe('Friends → People near you layout', () => {
  it('empty list is a compact one-line empty state', () => {
    // 1.4.0: every nearby phone is listed by NearbyPeopleList (its own compact empty state); group-only peers follow it.
    expect(src).toMatch(/<NearbyPeopleList \/>\s*\{nearbyPeers\.length === 0 \? null/);
    expect(readFileSync(join(__dirname, '..', 'src', 'components', 'NearbyPeopleList.tsx'), 'utf8')).toMatch(/empty: \{[^}]*paddingVertical: 28/);
    expect(style('emptyTxt')).not.toMatch(/flex:|height:/);
  });
  it('name/meta column has the row to itself and can shrink without collapsing to 0 px', () => {
    expect(style('personText')).toMatch(/flex: 1/);
    expect(style('personText')).toMatch(/minWidth: 0/);
    const block = src.slice(src.indexOf('nearbyPeers.map'), src.indexOf('{/* Blocked Users */}'));
    const top = block.slice(block.indexOf('styles.personTop'), block.indexOf('styles.personActions'));
    expect(top).not.toMatch(/CallButton|profile-qr-scan/); // actions are NOT in the text row any more
    expect(block).toMatch(/styles\.personActions[\s\S]*CallButton[\s\S]*profile-qr-scan/);
  });
  it('actions wrap; cards wrap their content (no fixed height, no flex:1)', () => {
    expect(style('personActions')).toMatch(/flexWrap: 'wrap'/);
    for (const s of ['personCard', 'card', 'personActions', 'personTop']) {
      expect(style(s)).not.toMatch(/\bheight:|\bflex: 1\b|flexGrow/);
    }
    expect(style('body')).not.toMatch(/flex: 1|flexGrow/);
  });
});
