/**
 * §99 step 3, residual R5 (hajj low / device): the round-4 "only radio hearings count as nearby" fix (04f6d51) did not
 * reach every screen. With Bluetooth off on both phones and the bridge online, a peer reached only through the bridge
 * was still shown as nearby by Connection status ("Members (1 in range of 1 known)", "In range", green dot),
 * family-live (inRange), the chat-list row ("In range now — tap to message privately"), the DM header ("Connected")
 * and friend presence ("last seen nearby"). Each now uses radio hearings only; the bridge reach is said as such.
 */
import * as fs from 'fs';
import * as path from 'path';
import { friendLive, nearbyMembersByRadio, type LiveSignals } from '@/mesh/livePresence';
import { friendPresenceLine } from '@/mesh/friendPresenceText';
import { upsertMember, type MemberInfo } from '@/mesh/MeshProtocol';
import { step3Strings } from '@/i18n/step3Strings';

const NOW = 1_800_000_000_000;
const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const sig = (o: Partial<LiveSignals> = {}): LiveSignals => ({ now: NOW, selfId: 1, members: {}, senders: {}, neighbours: {}, friendHeard: {}, nearbyToUser: {}, radioLinks: 0, ...o });
const S = {
  friendNearbyNow: 'nearby now',
  friendViaRelay: 'online via relay',
  friendLastSeenNearby: 'last seen nearby {ago}',
  connStatusSecondsAgo: '{s}s ago',
  connStatusMinutesAgo: '{m} min ago',
  connStatusHoursAgo: '{h} h ago',
  friendLastSeenAny: step3Strings('en').friendLastSeen,
};

describe('R5: nearbyMembersByRadio', () => {
  it('a member heard only over the bridge is reachable but not nearby', () => {
    let members: Record<number, MemberInfo> = {};
    members = upsertMember(members, { memberId: 2, lastHeardMs: NOW - 2_000, hops: 1, transport: 'internet' });
    members = upsertMember(members, { memberId: 3, lastHeardMs: NOW - 2_000, hops: 1, transport: 'ble' });
    members = upsertMember(members, { memberId: 1, lastHeardMs: NOW - 2_000, hops: 1, transport: 'ble' });
    expect(nearbyMembersByRadio(members, NOW, 1).map((m) => m.memberId)).toEqual([3]);
  });
});

describe('R5: friend presence says "nearby" only after a radio hearing', () => {
  it('heard only over the bridge, now stale: "last seen", not "last seen nearby"', () => {
    const live = friendLive({ userId: 'u2', memberId: 2 }, sig({ friendHeard: { u2: { at: NOW - 5 * 60_000, hops: 1, transport: 'internet' } } }));
    expect(live.online).toBe(false);
    expect(friendPresenceLine(live, NOW, S)?.text).toBe('last seen 5 min ago');
  });
  it('last heard by Bluetooth: "last seen nearby"', () => {
    const live = friendLive({ userId: 'u2', memberId: 2 }, sig({ friendHeard: { u2: { at: NOW - 5 * 60_000, hops: 1, transport: 'ble' } } }));
    expect(friendPresenceLine(live, NOW, S)?.text).toBe('last seen nearby 5 min ago');
  });
  it('heard by Bluetooth, then later only over the bridge: "last seen" with the newest time', () => {
    const live = friendLive(
      { userId: 'u2', memberId: 2 },
      sig({ friendHeard: { u2: { at: NOW - 3 * 60_000, hops: 1, transport: 'internet', radioAt: NOW - 20 * 60_000 } } }),
    );
    expect(friendPresenceLine(live, NOW, S)?.text).toBe('last seen 3 min ago');
  });
  it('only a stored lastSeenMs (unknown transport, after a restart): neutral "last seen"', () => {
    const live = friendLive({ userId: 'u2', memberId: 2, lastSeenMs: NOW - 2 * 60_000 }, sig());
    expect(friendPresenceLine(live, NOW, S)?.text).toBe('last seen 2 min ago');
  });
  it('without the step-3 string (old callers) the old text is kept', () => {
    const live = friendLive({ userId: 'u2', memberId: 2 }, sig({ friendHeard: { u2: { at: NOW - 5 * 60_000, hops: 1, transport: 'internet' } } }));
    const { friendLastSeenAny: _drop, ...old } = S;
    expect(friendPresenceLine(live, NOW, old)?.text).toBe('last seen nearby 5 min ago');
  });
});

describe('R5: every nearby claim on screen uses radio hearings', () => {
  it('Connection status: members header count, "In range" label and green dot', () => {
    const src = read('app/(modals)/connection-status.tsx');
    expect(src).not.toMatch(/isInRange\(/);
    expect(src).toMatch(/heardByRadio\(m, now\)/);
  });
  it('family-live inRange', () => {
    const src = read('app/(modals)/family-live.tsx');
    expect(src).toMatch(/useNearbyMembers\(\)/);
    expect(src).not.toMatch(/useReachableMembers\(\)/);
  });
  it('chat-list DM row: "In range now" only for radio-nearby members', () => {
    const src = read('src/hooks/useThreads.ts');
    expect(src).toMatch(/nearbyIds\.has\(id\)\s*\?\s*qaPolish\(language\)\.inRangeTapToMessage/);
  });
  it('DM header: "Connected" only when nearby by radio; bridge-only says so', () => {
    const src = read('app/(modals)/thread.tsx');
    expect(src).toMatch(/connected: peerNearby/);
    expect(src).toMatch(/connectedOverInternet/);
  });
  it('friend presence callers pass the neutral "last seen" text', () => {
    for (const f of ['app/(modals)/friend-chat.tsx', 'app/(tabs)/chat.tsx', 'app/(modals)/connection-status.tsx']) {
      expect([f, /friendLastSeen/.test(read(f))]).toEqual([f, true]);
    }
  });
  it('step-3 strings exist in en, ar and ur', () => {
    for (const l of ['en', 'ar', 'ur']) {
      const s = step3Strings(l);
      expect(s.connectedOverInternet.length).toBeGreaterThan(3);
      expect(s.friendLastSeen).toContain('{ago}');
    }
    expect(step3Strings('ar').connectedOverInternet).not.toBe(step3Strings('en').connectedOverInternet);
    expect(step3Strings('ur').friendLastSeen).not.toBe(step3Strings('en').friendLastSeen);
  });
});
