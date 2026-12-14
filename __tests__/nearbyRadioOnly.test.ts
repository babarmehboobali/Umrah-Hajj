/**
 * Stage 1 round 4 (device, Hajj): with Bluetooth off on both emulators, a peer reached only through the internet
 * bridge was shown as "Nearby chat on · 1 phones connected" and "1 phone nearby · no SIM needed". The count took every
 * group member heard within 45 s, whatever the transport, so a hello that came over the bridge made the peer "nearby".
 * Only radio hearings (BLE, Nearby, LAN, Multipeer; directly or through other phones) count as nearby now. A peer the
 * bridge reaches is still reported honestly by the bridge part of the chip ("No phones nearby · Messages go over the
 * internet bridge" / "· Internet bridge on").
 * Also: a direct hearing used to be kept for ever while relayed (internet) hearings kept arriving within a minute of
 * each other, so one BLE hello made the peer "nearby" for as long as the bridge delivered.
 */
import * as fs from 'fs';
import * as path from 'path';
import { friendLive, heardByRadio, livePhoneCount, putHeard, type Heard, type LiveSignals } from '@/mesh/livePresence';
import { upsertMember, type MemberInfo } from '@/mesh/MeshProtocol';

const NOW = 1_800_000_000_000;
const sig = (o: Partial<LiveSignals> = {}): LiveSignals => ({ now: NOW, selfId: 1, members: {}, senders: {}, neighbours: {}, friendHeard: {}, nearbyToUser: {}, radioLinks: 0, ...o });
const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('R4: only radio hearings make a phone "nearby"', () => {
  it('a group member heard only over the internet bridge is not counted', () => {
    let members: Record<number, MemberInfo> = {};
    members = upsertMember(members, { memberId: 2, lastHeardMs: NOW - 2_000, hops: 1, transport: 'internet' });
    const senders = { '2': { at: NOW - 2_000, hops: 1, transport: 'internet' } };
    expect(livePhoneCount(sig({ members, senders }))).toBe(0);
    expect(heardByRadio(members[2]!, NOW)).toBe(false);
  });

  it('a member heard by Bluetooth stays nearby while that hearing is fresh, even when the bridge delivers later', () => {
    let members: Record<number, MemberInfo> = {};
    members = upsertMember(members, { memberId: 2, lastHeardMs: NOW - 30_000, hops: 1, transport: 'ble' });
    members = upsertMember(members, { memberId: 2, lastHeardMs: NOW - 1_000, hops: 1, transport: 'internet' });
    expect(members[2]!.transport).toBe('internet');
    expect(livePhoneCount(sig({ members }))).toBe(1);
    expect(livePhoneCount(sig({ members, now: NOW + 20_000 }))).toBe(0); // the Bluetooth hearing is now 50 s old
  });

  it('phones reached through other phones (radio relay) still count', () => {
    let members: Record<number, MemberInfo> = {};
    members = upsertMember(members, { memberId: 3, lastHeardMs: NOW - 1_000, hops: 3, transport: 'relay' });
    expect(livePhoneCount(sig({ members }))).toBe(1);
  });

  it('one Bluetooth hello does not keep a sender "direct" while internet frames keep arriving', () => {
    let m: Record<string, Heard> = {};
    m = putHeard(m, '7', { at: NOW, hops: 1, transport: 'ble' });
    for (let t = 30_000; t <= 180_000; t += 30_000) m = putHeard(m, '7', { at: NOW + t, hops: 1, transport: 'internet' });
    const s = sig({ now: NOW + 180_000, senders: m, friendHeard: { u7: m['7']! } });
    expect(livePhoneCount(s)).toBe(0);
    expect(friendLive({ userId: 'u7', memberId: 7 }, s)).toMatchObject({ online: true, reach: 'relay' });
    // inside the first minute the direct hearing still wins (unchanged behaviour)
    let n: Record<string, Heard> = {};
    n = putHeard(n, '7', { at: NOW, hops: 1, transport: 'ble' });
    n = putHeard(n, '7', { at: NOW + 20_000, hops: 1, transport: 'internet' });
    expect(n['7']!.transport).toBe('ble');
    expect(livePhoneCount(sig({ now: NOW + 25_000, friendHeard: { u7: n['7']! } }))).toBe(1);
  });

  it('the thread header "N nearby" counts radio hearings only; a beacon relayed over the bridge is not radio', () => {
    expect(read('app/(modals)/thread.tsx')).toMatch(/threadNearbyMembersLine\(strings\.threadHeaderNearbyMembers, reachable\.filter\(\(m\) => heardByRadio\(m, now\)\)\.length/);
    // B3.3 item 14: 'via' is the real transport, or 'internet' for a frame that crossed the internet bridge.
    expect(read('src/engines/P2PMeshBridge.ts')).toContain('this.handleRelayedBeacon(body, hops, now, via);');
    expect(read('src/engines/P2PMeshBridge.ts')).toContain('const via: TransportKind = heardVia ?? transport;');
  });
});
