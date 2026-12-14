import * as fs from 'fs';
import * as path from 'path';
import {
  FRIEND_DM_MAX_PER_FRIEND,
  FriendRequestReceiveGuard,
  FriendRequestSendGuard,
  addFriendChatMessage,
  makeFriendBody,
  nearbyTarget,
  parseFriendBody,
  parseFriendDmBody,
} from '@/features/nearby/nearbyFriendsPolicy';
import { makePresenceBody, parsePresenceBody, normaliseApp, parseNearbyBody, nearbyChannelKeyBase64 } from '@/features/nearby/nearbyPolicy';
import { nearbyChannelKeyBase64 as reservedKey } from '@/mesh/reservedGroupKey';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('11.6.0 People nearby + friend requests across SmartPath apps (t470u)', () => {
  it('friend body round-trips and rejects junk', () => {
    const b = makeFriendBody('req', 4242, 'HUR_FR1:{}', 1000);
    expect(parseFriendBody(JSON.parse(JSON.stringify(b)))).toEqual(b);
    expect(parseFriendBody({ ...b, to: 0 })).toBeNull();
    expect(parseFriendBody({ ...b, to: 70000 })).toBeNull();
    expect(parseFriendBody({ ...b, fr: 'x' })).toBeNull();
    expect(parseFriendBody({ ...b, text: 'hi' })).toBeNull();
    expect(parseFriendBody({ ...b, pkt: 'x'.repeat(5000) })).toBeNull();
    expect(nearbyTarget(12)).toBe('nearby:12');
  });

  it('friend bodies are never shown as room messages or presence', () => {
    const b = makeFriendBody('req', 1, 'HUR_FR1:{}', Date.now());
    expect(parseNearbyBody(b, Date.now())).toBeNull();
    expect(parsePresenceBody(b, Date.now())).toBeNull();
  });

  it('send guard: one per person a minute, ten per 10 minutes', () => {
    const g = new FriendRequestSendGuard();
    expect(g.accept('1', 0)).toBe(true);
    expect(g.accept('1', 30_000)).toBe(false);
    expect(g.accept('1', 61_000)).toBe(true);
    let ok = 0;
    for (let i = 2; i < 30; i++) if (g.accept(String(i), 62_000)) ok++;
    expect(ok).toBe(8);
  });

  it('receive guard: three per sender per 10 minutes', () => {
    const g = new FriendRequestReceiveGuard();
    expect([1, 2, 3, 4].map((i) => g.accept(7, i))).toEqual([true, true, true, false]);
    expect(g.accept(8, 5)).toBe(true);
  });

  it('friend DM body validates the sealed envelope', () => {
    const dm = { pub: 1, fdm: 1, to: 'U1', from: 'U2', fm: 5, id: 'x', ts: 1, s: { v: 2, n: 'a', c: 'b', m: 'c' } };
    expect(parseFriendDmBody(dm)).not.toBeNull();
    expect(parseFriendDmBody({ ...dm, s: { n: 'a' } })).toBeNull();
    expect(parseFriendDmBody({ ...dm, text: 'plain' })).toBeNull();
    expect(parseFriendDmBody({ ...dm, to: '' })).toBeNull();
  });

  it('chat list dedupes, sorts and caps', () => {
    let l = addFriendChatMessage([], { id: 'b', mine: true, text: '2', ts: 2 });
    l = addFriendChatMessage(l, { id: 'a', mine: false, text: '1', ts: 1 });
    l = addFriendChatMessage(l, { id: 'a', mine: false, text: '1', ts: 1 });
    expect(l.map((m) => m.id)).toEqual(['a', 'b']);
    for (let i = 0; i < FRIEND_DM_MAX_PER_FRIEND + 5; i++) l = addFriendChatMessage(l, { id: `m${i}`, mine: true, text: 'x', ts: 10 + i });
    expect(l.length).toBe(FRIEND_DM_MAX_PER_FRIEND);
  });

  it('SmartPath presence v1: this app announces hu, RoamMesh presence (old and new) is understood', () => {
    const now = Date.now();
    const p = parsePresenceBody(makePresenceBody('Guest-0001', now), now);
    expect(p?.app).toBe('hu');
    expect(p?.pv).toBe(1);
    expect(parsePresenceBody(makePresenceBody('Sam', now, 'rm'), now)?.app).toBe('rm');
    expect(parsePresenceBody({ pub: 1, here: 1, nick: 'Old', ts: now }, now)?.app).toBe('rm');
    expect(normaliseApp('zz')).toBe('other');
  });

  it('shares the public channel key with RoamMesh and the reserved-key guard', () => {
    expect(nearbyChannelKeyBase64()).toBe(reservedKey());
  });

  it('is wired: bridge decrypts the public channel, service consumes friend bodies first, UI has Add, accept answers', () => {
    const br = read('src/engines/P2PMeshBridge.ts');
    expect(br).toContain('pub.onBody(pubBody, env.senderId, hopsTravelled(frame), frame.id, transport, this.liveIngressToken(ingressToken));');
    expect(br).toContain("if (transport === 'internet') return;");
    const svc = read('src/features/nearby/peopleNearbyService.ts');
    expect(svc).toContain('if (handleNearbyFriendBody(raw, senderId, now, hops, transport, ingressToken)) return;');
    const fr = read('src/features/nearby/nearbyFriends.ts');
    expect(fr).toContain('nearbyAllowed()');
    // 1.2.1: the ack names the id we addressed (rid) — still only acks to requests WE sent are accepted.
    expect(fr).toContain('const askedAt = chat.requested[senderId];');
    expect(read('app/(modals)/people-nearby.tsx')).toContain('sendNearbyFriendRequest(nid)');
    expect(read('app/(modals)/friends.tsx')).toContain('sendNearbyFriendAck(accepted.userId)');
    expect(read('app/(modals)/requests.tsx')).toContain('sendNearbyFriendAck(r.userId)');
    expect(read('app/_layout.tsx')).toContain('startPeopleNearby()');
  });
});
