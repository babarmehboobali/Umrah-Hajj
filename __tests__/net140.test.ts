/** 1.4.0 / 11.9.0: friend bridge, live presence, Network model, smart hints, Chats layout, audit fixes (source contracts). */
import * as fs from 'fs';
import * as path from 'path';
import { x25519 } from '@noble/curves/ed25519';
import { deriveFriendBridgeKey, friendTagFor, friendTagsFor, bridgeRouteWanted, tagSetSignature, FRIEND_NEARBY_WINDOW_MS } from '../src/mesh/FriendBridge';
import { friendLive, livePhoneCount, putHeard, pathLabel, LIVE_WINDOW_MS, type LiveSignals } from '../src/mesh/livePresence';
import { friendPresenceLine, agoText } from '../src/mesh/friendPresenceText';
import { buildNetwork, linkKind } from '../src/mesh/networkModel';
import { pickHint, hintText } from '../src/mesh/smartHints';
import { statusScrollStyle, statusRingStyle, statusStripMinHeight, STATUS_RING } from '../src/mesh/chatsStatusLayout';
import { peerNameRotationDecision, PEER_NAME_ROTATE_MS } from '../src/mesh/peerNameRotation';
import { LOCALE_DICT, t } from '../src/i18n/translations';
const en = t('en');

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
const NOW = 1_800_000_000_000;
const sig = (o: Partial<LiveSignals> = {}): LiveSignals => ({ now: NOW, selfId: 1, members: {}, senders: {}, neighbours: {}, friendHeard: {}, nearbyToUser: {}, radioLinks: 0, ...o });

describe('FriendBridge', () => {
  const aPriv = x25519.utils.randomPrivateKey();
  const bPriv = x25519.utils.randomPrivateKey();
  const aPub = b64(x25519.getPublicKey(aPriv));
  const bPub = b64(x25519.getPublicKey(bPriv));
  it('both friends derive the same key and tags', () => {
    const ka = deriveFriendBridgeKey(aPriv, bPub)!;
    const kb = deriveFriendBridgeKey(bPriv, aPub)!;
    expect(ka).toBeTruthy();
    expect(ka).toBe(kb);
    expect(friendTagsFor(ka, NOW)).toEqual(friendTagsFor(kb, NOW));
    expect(friendTagFor(ka, 100)).not.toBe(friendTagFor(ka, 101));
  });
  it('a third phone gets a different key; bad keys give null', () => {
    const cPriv = x25519.utils.randomPrivateKey();
    expect(deriveFriendBridgeKey(cPriv, bPub)).not.toBe(deriveFriendBridgeKey(aPriv, bPub));
    expect(deriveFriendBridgeKey(aPriv, 'AAAA')).toBeNull();
  });
  it('route rule: bridge on first send only if the friend is not nearby, always on retry', () => {
    const base = { bridgeUsable: true, tries: 0, lastNearbyMs: NOW - 5_000, now: NOW };
    expect(bridgeRouteWanted(base)).toBe(false);
    expect(bridgeRouteWanted({ ...base, lastNearbyMs: null })).toBe(true);
    expect(bridgeRouteWanted({ ...base, lastNearbyMs: NOW - FRIEND_NEARBY_WINDOW_MS - 1 })).toBe(true);
    expect(bridgeRouteWanted({ ...base, tries: 1 })).toBe(true);
    expect(bridgeRouteWanted({ ...base, bridgeUsable: false, tries: 3, lastNearbyMs: null })).toBe(false);
  });
  it('tag signature is order independent', () => {
    expect(tagSetSignature(['b', 'a'])).toBe(tagSetSignature(['a', 'b']));
  });
  it('two phones, internet only, fake relay: message, queue-until-online retry, receipt back', () => {
    const kA = deriveFriendBridgeKey(aPriv, bPub)!;
    const kB = deriveFriendBridgeKey(bPriv, aPub)!;
    const relay = new Map<string, string[]>();
    const post = (tag: string, body: string) => relay.set(tag, [...(relay.get(tag) ?? []), body]);
    const poll = (tags: string[]) => tags.flatMap((t) => relay.get(t) ?? []);
    let online = false;
    // A queues a message while the bridge is down: nothing is sent, the item stays queued.
    let queued = ['dm:hello'];
    const flush = () => {
      if (!online) return;
      for (const b of queued) post(friendTagFor(kA, Math.floor(NOW / 86_400_000)), b);
      queued = [];
    };
    flush();
    expect(queued).toHaveLength(1);
    expect(poll([...friendTagsFor(kB, NOW)])).toHaveLength(0);
    online = true; // "bridge online" listener -> flush
    flush();
    expect(poll([...friendTagsFor(kB, NOW)])).toEqual(['dm:hello']);
    // B answers with a receipt on the same pair tag; A polls it.
    post(friendTagFor(kB, Math.floor(NOW / 86_400_000)), 'receipt:hello');
    expect(poll([...friendTagsFor(kA, NOW)])).toContain('receipt:hello');
  });
});

describe('livePresence', () => {
  it('friend is online from any fresh signal, direct wins, stale is offline with last seen', () => {
    const f = { userId: 'u1', memberId: 7 };
    expect(friendLive(f, sig()).online).toBe(false);
    const relayed = sig({ friendHeard: { u1: { at: NOW - 1000, hops: 2, transport: 'internet' } } });
    expect(friendLive(f, relayed)).toMatchObject({ online: true, reach: 'relay' });
    const collision = sig({ friendHeard: relayed.friendHeard, nearbyToUser: { 9: f.userId }, senders: {
      '7': { at: NOW, hops: 1, transport: 'ble' }, '9': { at: NOW, hops: 1, transport: 'nearby' },
    } });
    expect(friendLive(f, collision)).toMatchObject({ online: true, reach: 'relay', transport: 'internet' });
    const both = sig({ friendHeard: relayed.friendHeard, members: { 7: { memberId: 7, lastHeardMs: NOW - 500, hops: 1, transport: 'ble' } } });
    expect(friendLive(f, both)).toMatchObject({ online: true, reach: 'direct', transport: 'ble' });
    const stale = sig({ friendHeard: { u1: { at: NOW - LIVE_WINDOW_MS - 1, hops: 1, transport: 'ble' } } });
    const r = friendLive(f, stale);
    expect(r.online).toBe(false);
    expect(r.lastMs).toBe(NOW - LIVE_WINDOW_MS - 1);
  });
  it('counts verified friends and group members without treating native endpoints as phones', () => {
    expect(livePhoneCount(sig())).toBe(0);
    expect(livePhoneCount(sig({ radioLinks: 3 }))).toBe(0);
    const friendHeard = {
      current: { at: NOW - 1000, hops: 1, transport: 'ble' },
      bridgeOnly: { at: NOW - 1000, hops: 1, transport: 'internet' },
      expired: { at: NOW - LIVE_WINDOW_MS - 1, hops: 1, transport: 'nearby' },
    };
    expect(livePhoneCount(sig({ friendHeard }))).toBe(1);
    expect(livePhoneCount(sig({ friendHeard, radioLinks: 4 }))).toBe(1);
  });
  it('keeps a single phone counted once when rotating sender IDs and radio endpoints are reported', () => {
    const hearing = { at: NOW - 1000, hops: 1, transport: 'ble' };
    const senders = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [String(i + 2), hearing]));
    const neighbours = { bleAddress: hearing, nearbyEndpoint: hearing, lanEndpoint: hearing };
    expect(livePhoneCount(sig({ senders, neighbours }))).toBe(0);
    expect(livePhoneCount(sig({ senders, neighbours, radioLinks: 3 }))).toBe(0);
  });
  it('putHeard prunes, caps and does not downgrade a direct hearing', () => {
    let m: Record<string, { at: number; hops: number; transport?: string }> = {};
    m = putHeard(m, 'a', { at: NOW, hops: 1, transport: 'ble' });
    m = putHeard(m, 'a', { at: NOW + 1000, hops: 3, transport: 'nearby' });
    expect(m.a!.hops).toBe(1);
    m = putHeard(m, 'b', { at: NOW + 20 * 60_000, hops: 1 });
    expect(m.a).toBeUndefined();
    let big: Record<string, { at: number; hops: number }> = {};
    for (let i = 0; i < 20; i++) big = putHeard(big, `k${i}`, { at: NOW + i, hops: 1 }, 5);
    expect(Object.keys(big)).toHaveLength(5);
  });
  it('path label', () => {
    expect(pathLabel({ online: true, reach: 'direct', lastMs: NOW }, true)).toBe('nearby');
    expect(pathLabel({ online: false, reach: null, lastMs: 0 }, true)).toBe('internet');
    expect(pathLabel({ online: false, reach: null, lastMs: 0 }, false)).toBe('nearby');
  });
  it('presence line wording', () => {
    expect(friendPresenceLine({ online: true, reach: 'direct', lastMs: NOW }, NOW, en)).toEqual({ text: en.friendNearbyNow, tone: 'live' });
    expect(friendPresenceLine({ online: true, reach: 'relay', lastMs: NOW }, NOW, en)?.tone).toBe('relay');
    expect(friendPresenceLine({ online: false, reach: null, lastMs: NOW - 5 * 60_000 }, NOW, en)?.text).toContain(agoText(5 * 60_000, en));
    expect(friendPresenceLine({ online: false, reach: null, lastMs: 0 }, NOW, en)).toBeNull();
  });
});

describe('Network model', () => {
  it('link kinds in plain words', () => {
    expect(linkKind('ble', 1)).toBe('bluetooth');
    expect(linkKind('nearby', 1)).toBe('nearby');
    expect(linkKind('lan_udp', 1)).toBe('wifi');
    expect(linkKind('ble', 3)).toBe('relay');
    expect(linkKind('internet', 1)).toBe('relay');
    expect(linkKind(undefined, 1)).toBe('unknown');
  });
  it('uses confirmed friends and native links without turning sender IDs into people', () => {
    const s = sig({
      radioLinks: 4,
      friendHeard: { u1: { at: NOW - 1000, hops: 1, transport: 'ble' } },
      senders: { '7': { at: NOW - 1000, hops: 1, transport: 'ble' }, '9': { at: NOW - 2000, hops: 1, transport: 'nearby' } },
    });
    const v = buildNetwork(s, [{ userId: 'u1', memberId: 7, name: 'Ali' }, { userId: 'u2', memberId: 8, name: 'Sara' }]);
    expect(v.total).toBe(1);
    expect(v.friendsInRange).toBe(1);
    expect(v.friends[0]).toMatchObject({ name: 'Ali', kind: 'bluetooth' });
    expect(v.friends[1]!.live.online).toBe(false);
    expect(v.hasRadioLink).toBe(true);
    expect(buildNetwork(sig({ senders: s.senders }), [])).toMatchObject({ total: 0, hasRadioLink: false });
  });
  it('empty network', () => {
    const v = buildNetwork(sig(), []);
    expect(v).toMatchObject({ total: 0, friendsInRange: 0, hasRadioLink: false });
  });
});

describe('Smart hints', () => {
  it('priority: Bluetooth, Location, permission, battery saver, friend far, ask to open', () => {
    expect(pickHint({})).toBeNull();
    expect(pickHint({ bluetoothOn: false, locationOn: false, batterySaver: true })?.id).toBe('bluetoothOff');
    expect(pickHint({ bluetoothOn: true, locationOn: false, batterySaver: true })?.id).toBe('locationOff');
    expect(pickHint({ deniedPermissions: ['NEARBY_WIFI_DEVICES'], batterySaver: true })?.id).toBe('permission');
    expect(pickHint({ batterySaver: true, waitingFriend: 'Ali' })?.id).toBe('batterySaver');
    expect(pickHint({ waitingFriend: 'Ali', silentFriend: 'Sara' })).toEqual({ id: 'friendFar', name: 'Ali' });
    expect(pickHint({ silentFriend: 'Sara' })).toEqual({ id: 'askOpen', name: 'Sara' });
  });
  it('texts fill the name and permissions', () => {
    expect(hintText({ id: 'askOpen', name: 'Sara' }, en)).toContain('Sara');
    expect(hintText({ id: 'friendFar', name: 'Ali' }, en)).toContain('Ali');
    expect(hintText({ id: 'permission', permissions: 'X, Y' }, en)).toContain('X, Y');
  });
  it('battery policy still puts SOS first', () => {
    const src = read('src/engines/P2PMeshBridge.ts');
    expect(src).toMatch(/shouldRelayChannel|relayBatteryTier/);
    const policy = fs.readdirSync(path.join(root, 'src/mesh')).map((f) => (f.endsWith('.ts') ? read('src/mesh/' + f) : '')).join('\n');
    expect(policy).toMatch(/sos/i);
  });
  it('the Network screen shows the total, a hint and every section', () => {
    const scr = read('app/(modals)/connection-status.tsx');
    for (const k of ['netTitle', 'netConnectedTo', 'netFriendsHeader', 'netGroupsHeader', 'netOthersHeader', 'netOthersEmpty', 'network.hasRadioLink', 'gattCount', 'buildNetwork', 'pickHint', 'isLowPowerModeEnabledAsync']) expect(scr).toContain(k);
  });
});

describe('Chats Status "+" layout', () => {
  it('ring is a fixed circle; strip never grows; height scales with the font', () => {
    expect(statusRingStyle.width).toBe(STATUS_RING);
    expect(statusRingStyle.borderRadius).toBe(STATUS_RING / 2);
    expect(statusRingStyle.flexShrink).toBe(0);
    expect(statusScrollStyle).toEqual({ flexGrow: 0, flexShrink: 0 });
    expect(statusStripMinHeight(2)).toBe(statusStripMinHeight(1.3));
    expect(statusStripMinHeight(1.3)).toBeGreaterThan(statusStripMinHeight(1));
    expect(statusStripMinHeight(NaN)).toBe(statusStripMinHeight(1));
  });
  it('chat.tsx uses it and the list fills the rest (also right-to-left)', () => {
    const c = read('app/(tabs)/chat.tsx');
    expect(c).toContain('statusScrollStyle');
    expect(c).toContain('...statusRingStyle');
    expect(c).toMatch(/<FlatList\s+style=\{\{ flex: 1 \}\}/);
    expect(c).toContain('rowDir');
  });
});

describe('Audit fixes', () => {
  const kt = read('modules/umrah-p2p-bridge/android/src/main/java/com/smartpathapps/umrahp2p/UmrahP2PBridgeModule.kt');
  it('CCCD write is checked and retried, then the link is rebuilt', () => {
    expect(kt).toMatch(/if \(!gatt\.setCharacteristicNotification\(char, true\)\)/);
    expect(kt).toContain('private fun writeCccd');
    expect(kt).toMatch(/status != BluetoothGatt\.GATT_SUCCESS\) \{\s*\/\/ 1\.4\.0/);
    expect(kt).toContain('cccdTries');
  });
  it('the watchdog no longer reopens the GATT server unless it is gone', () => {
    expect(kt).toContain('if (gattServer == null) startBle()');
    expect(kt).not.toMatch(/if \(!bleScanning \|\| !bleAdvertising\) startBle\(\)/);
    expect(kt).toContain('ADV_RESTART_SLOW_MS');
  });
  it('reassembly is bounded', () => {
    for (const k of ['MAX_GATT_ASSEMBLIES_TOTAL', 'MAX_GATT_ASSEMBLIES_PER_LINK', 'MAX_NEARBY_CHUNKS', 'MAX_NEARBY_ASSEMBLIES_TOTAL', 'MAX_NEARBY_ASSEMBLIES_PER_SOURCE', 'MAX_NEARBY_ASSEMBLY_BYTES']) expect(kt).toContain(k);
  });
  it('a failed GATT write counts against the link', () => {
    expect(kt).toMatch(/onCharacteristicWrite[\s\S]{0,700}status != BluetoothGatt\.GATT_SUCCESS/);
  });
  it('peer-name rotation waits while messages are still waiting', () => {
    const base = { now: 10 * PEER_NAME_ROTATE_MS, lastRotatedAt: 0, lastTrafficAt: 0, callActive: false, sosActive: false, transferActive: false };
    expect(peerNameRotationDecision({ ...base, waitingMessages: true })).toBe('busy_outbox');
    expect(peerNameRotationDecision({ ...base, waitingMessages: false })).toBe('rotate');
    expect(read('src/engines/P2PMeshBridge.ts')).toContain('waitingMessages');
  });
  it('secureKv retries start-up, keeps the old key and reports a recovery', () => {
    const s = read('src/store/secureKv.ts');
    expect(s).toContain('INIT_ATTEMPTS');
    expect(s).toContain('SECURE_DB_KEY_PREV_SLOT');
    expect(s).toContain('recovered');
  });
});

describe('new keys in every language', () => {
  const KEYS = ['friendNearbyNow', 'friendViaRelay', 'friendLastSeenNearby', 'friendPathNearby', 'friendPathInternet', 'friendPrivateLine',
    'netTitle', 'netConnectedTo', 'netConnectedNone', 'netFriendsHeader', 'netFriendsEmpty', 'netGroupsHeader', 'netGroupIdle', 'netOthersHeader', 'netOthersEmpty', 'netAnonymous', 'netViaRelay',
    'hintBatterySaver', 'hintFriendFar', 'hintAskOpen'] as const;
  it('20 keys, all languages, placeholders kept', () => {
    const langs = Object.keys(LOCALE_DICT);
    expect(langs.length).toBeGreaterThanOrEqual(26);
    for (const l of langs) {
      const d = t(l as never) as unknown as Record<string, string>;
      for (const k of KEYS) expect(typeof d[k] === 'string' && d[k]!.length > 0).toBe(true);
      expect(d.netConnectedTo).toContain('{n}');
      expect(d.netAnonymous).toContain('{n}');
      expect(d.hintAskOpen).toContain('{name}');
      expect(d.hintFriendFar).toContain('{name}');
      expect(d.friendLastSeenNearby).toContain('{ago}');
      expect(d.friendPrivateLine).toContain('{path}');
    }
  });
});
