import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('t614u: courier/relay card and walkie panel are not on chat-adjacent screens', () => {
  it('Network and SOS screens no longer embed the courier card or the hold-to-talk panel', () => {
    expect(read('app/(modals)/connection-status.tsx')).not.toMatch(/NetworkCenterCard|WalkieHoldToTalk/);
    expect(read('app/(tabs)/radar.tsx')).not.toContain('WalkieHoldToTalk');
  });
  it('courier card lives in Settings > Range & relay', () => {
    expect(read('app/(modals)/settings.tsx')).toContain('<NetworkCenterCard compact />');
  });
  it('group header has a small walkie icon that opens the full walkie screen', () => {
    const s = read('app/(modals)/thread.tsx');
    expect(s).toContain('testID="headerWalkie"');
    expect(s).toContain("router.push('/(modals)/walkie')");
    expect(s).not.toMatch(/<WalkieHoldToTalk|<NetworkCenterCard/);
  });
  it('group info has at most one small carrying line and no card', () => {
    const s = read('app/(modals)/group-roster.tsx');
    expect(s).toContain('testID="groupCarrying"');
    expect(s).not.toMatch(/NetworkCenterCard|WalkieHoldToTalk/);
  });
});
