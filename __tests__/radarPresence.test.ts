/** User report (t368u): stale radar peers + tap a radar dot to open the profile. Mocked clock throughout. */
import * as fs from 'fs';
import * as path from 'path';
import {
  PRESENCE_FADE_MS,
  PRESENCE_REMOVE_MS,
  RADAR_TOUCH_PX,
  expiredPeerIds,
  liveRadarPeers,
  presenceOf,
  radarHitTest,
  visibleRadarPeers,
} from '../src/mesh/radarPresence';

const T0 = 1_800_000_000_000;
const peer = (memberId: number, agoMs: number) => ({ memberId, lastSeenMs: T0 - agoMs });

describe('radar presence expiry (mocked clock)', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(T0));
  afterEach(() => jest.useRealTimers());

  it('live < 60 s, fading 60 s–3 min, gone after 3 min', () => {
    expect(PRESENCE_FADE_MS).toBe(60_000);
    expect(PRESENCE_REMOVE_MS).toBe(180_000);
    expect(presenceOf(T0 - 59_999, Date.now())).toBe('live');
    expect(presenceOf(T0 - 60_000, Date.now())).toBe('fading');
    expect(presenceOf(T0 - 179_999, Date.now())).toBe('fading');
    expect(presenceOf(T0 - 180_000, Date.now())).toBe('gone');
    expect(presenceOf(0, Date.now())).toBe('gone');
  });

  it('a peer walks out of range: shown, then faded, then off the radar as the clock advances', () => {
    const peers = [peer(7, 0)];
    expect(liveRadarPeers(peers, Date.now())).toHaveLength(1);
    jest.advanceTimersByTime(61_000);
    expect(liveRadarPeers(peers, Date.now())).toHaveLength(0); // "in range" counter drops at once
    expect(visibleRadarPeers(peers, Date.now())).toHaveLength(1); // still drawn, faded
    jest.advanceTimersByTime(120_000);
    expect(visibleRadarPeers(peers, Date.now())).toHaveLength(0);
    expect(expiredPeerIds({ 7: peers[0]! }, Date.now())).toEqual([7]);
  });

  it('only stale peers expire', () => {
    expect(expiredPeerIds({ 1: peer(1, 5_000), 2: peer(2, 200_000), 3: peer(3, 90_000) }, T0)).toEqual([2]);
  });
});

describe('tap a radar dot', () => {
  it('one dot under the finger → that member', () => {
    expect(radarHitTest([{ memberId: 1, px: 100, py: 100 }, { memberId: 2, px: 200, py: 200 }], 103, 98)).toEqual([1]);
  });
  it('overlapping dots → all of them, nearest first (picker)', () => {
    const dots = [{ memberId: 5, px: 100, py: 100 }, { memberId: 6, px: 110, py: 104 }, { memberId: 9, px: 300, py: 300 }];
    expect(radarHitTest(dots, 100, 100)).toEqual([5, 6]);
  });
  it('touch target is at least 48 dp', () => {
    expect(RADAR_TOUCH_PX).toBeGreaterThanOrEqual(48);
    expect(radarHitTest([{ memberId: 1, px: 0, py: 0 }], 23, 0)).toEqual([1]);
    expect(radarHitTest([{ memberId: 1, px: 0, py: 0 }], 30, 0)).toEqual([]);
  });
});

describe('wiring', () => {
  const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  it('radar canvas filters stale peers, fades, and opens the profile / picker on tap', () => {
    const src = read('src/components/RadarCanvas.tsx');
    expect(src).toMatch(/visibleRadarPeers\(allPeers, now\)/);
    expect(src).toMatch(/testID=\{`radar-dot-\$\{peer\.memberId\}`\}/);
    expect(src).toMatch(/if \(hits\.length > 1\) setPicker\(hits\);\s*else openMemberProfile\(peer\.memberId\)/);
    expect(src).toMatch(/FADED_OPACITY/);
  });
  it('radar screen counts only live peers as in range', () => {
    expect(read('app/(tabs)/radar.tsx')).toMatch(/\{inRangeCount\} \{strings\.inRangeLabel\}/);
  });
  it('bridge expires stale peers on a timer and clears the radar on radio stop (not on a name-rotation restart)', () => {
    const src = read('src/engines/P2PMeshBridge.ts');
    expect(src).toMatch(/setInterval\(\(\) => this\.expireStalePeers\(Date\.now\(\)\), 30_000\)/);
    expect(src).toMatch(/if \(stopNative\) \{[\s\S]{0,200}useMeshStore\.getState\(\)\.clearPeers\(\)/);
  });
  it('profile sheet has Message, Call, Locate, last seen and signal', () => {
    const src = read('src/features/profile/MemberProfileSheet.tsx');
    for (const k of ['profileMessage', 'CallButton', 'profileLocate', 'seenLabel(', 'profileSignal']) expect(src).toContain(k);
  });
});
