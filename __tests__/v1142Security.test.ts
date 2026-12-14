/**
 * v11.4.2 security pass — ports the applicable RoamMesh 1.0.1 review fixes.
 */
import {
  ForeignRelayBudget,
  FOREIGN_SOS_GLOBAL_PER_WINDOW,
  FOREIGN_PER_GROUP_PER_WINDOW,
} from '@/mesh/RelayPolicy';
import { DtnRelayCache, MAX_FOREIGN_DTN_FRAMES, MAX_DTN_FRAMES } from '@/mesh/DtnRelayCache';
import { makeFrame, type WireFrame } from '@/mesh/MeshProtocol';
import { isReservedGroupKey, nearbyChannelKeyBase64, PUBLIC_NEARBY_TTL, inviteCarriesReservedKey } from '@/mesh/reservedGroupKey';
import { sanitizeForeignText } from '@/interop/bitchat/adapter';
import { opaqueGroupPeerName, relayOnlyPeerName } from '@/mesh/peerNames';
import { noteOpenedFromNotification, shouldSkipAppOpenForNotification } from '@/ads/notificationLaunch';
import {
  addForeignReport,
  boundReqStamps,
  DEFAULT_FOREIGN_LIMITS,
  formatReportsForExport,
  ingestForeignMessage,
  type ForeignContactsState,
} from '@/interop/contacts/foreignContacts';

import { isReservedRoutingTag, routingTagFor, utcDayIndex } from '@/mesh/InternetBridge';
function frame(id: string, ch: WireFrame['ch'] = 'chat', o = 42): WireFrame {
  // M3 (RoamMesh parity): terminate the caller-supplied ID before padding; right-padding alone makes `fsos1` and
  // `fsos10` the same frame id, which the hardened cache now (correctly) refuses as a non-identical duplicate.
  return makeFrame(`${id}|`.padEnd(16, '0'), o, ch, { sealed: true }, 4);
}

describe('foreign SOS budget cannot be dodged by rotating origin ids', () => {
  test('global SOS cap holds even when every frame claims a new origin', () => {
    const b = new ForeignRelayBudget();
    const now = 10_000;
    let accepted = 0;
    for (let i = 1; i <= FOREIGN_SOS_GLOBAL_PER_WINDOW + 10; i++) {
      if (b.allow('sos', i, 200, now + i, { neighbourId: `n${i}` })) accepted++;
    }
    expect(accepted).toBe(FOREIGN_SOS_GLOBAL_PER_WINDOW);
    expect(b.usedSosFrames).toBe(FOREIGN_SOS_GLOBAL_PER_WINDOW);
    expect(b.allow('sos', 9999, 200, now + 50, { neighbourId: 'n-new' })).toBe(false);
  });

  test('per-neighbour cap is independent of spoofed origin ids', () => {
    const b = new ForeignRelayBudget();
    const now = 20_000;
    let fromA = 0;
    for (let i = 1; i <= 12; i++) {
      if (b.allow('sos', 1000 + i, 200, now + i, { neighbourId: 'peer-A' })) fromA++;
    }
    expect(fromA).toBe(8);
    // A different neighbour still has room under the global cap.
    expect(b.allow('sos', 1, 200, now + 20, { neighbourId: 'peer-B' })).toBe(true);
  });

  test('wouldAllow does not consume the budget', () => {
    const b = new ForeignRelayBudget();
    expect(b.wouldAllow('sos', 1, 200, 1, { neighbourId: 'n' })).toBe(true);
    expect(b.usedSosFrames).toBe(0);
    expect(b.allow('sos', 1, 200, 1, { neighbourId: 'n' })).toBe(true);
    expect(b.usedSosFrames).toBe(1);
  });
});

describe('per-group foreign fairness', () => {
  test('one routing tag cannot consume the whole non-SOS window', () => {
    const b = new ForeignRelayBudget();
    const now = 30_000;
    let ok = 0;
    for (let i = 1; i <= 12; i++) {
      if (b.allow('chat', 100 + i, 200, now + i, { groupHash: 'a'.repeat(32) })) ok++;
    }
    expect(ok).toBe(FOREIGN_PER_GROUP_PER_WINDOW);
    // A different group still gets through under the global cap.
    expect(b.allow('chat', 9, 200, now + 20, { groupHash: 'b'.repeat(32) })).toBe(true);
  });
});

describe('DTN cache protects own-group frames from foreign SOS flood', () => {
  test('foreign occupancy is capped and foreign SOS can be evicted for own-group chat', () => {
    const c = new DtnRelayCache();
    const now = 1_000;
    for (let i = 0; i < 40; i++) {
      expect(c.add(frame(`fsos${i}`, 'sos', i + 1), true, now + i)).toBe(true);
    }
    expect(c.size).toBe(MAX_FOREIGN_DTN_FRAMES);
    expect(c.add(frame('ownchat1', 'chat', 7), false, now + 100)).toBe(true);
    const ids = c.due(now + 200, 100).map((e) => e.frame.id);
    expect(ids.some((id) => id.startsWith('ownchat1'))).toBe(true);
    expect(c.size).toBeLessThanOrEqual(MAX_DTN_FRAMES);
    // Own-group SOS is kept even when the cache is full of foreign SOS.
    const c2 = new DtnRelayCache(5, 60_000, 15_000, 3);
    c2.add(frame('owns', 'sos', 1), false, now);
    for (let i = 0; i < 10; i++) c2.add(frame(`fx${i}`, 'sos', 2 + i), true, now + 1 + i);
    expect(c2.add(frame('ownc', 'chat', 1), false, now + 20)).toBe(true);
    const keep = c2.due(now + 30, 20).map((e) => e.frame.id);
    expect(keep.some((id) => id.startsWith('owns'))).toBe(true);
    expect(keep.some((id) => id.startsWith('ownc'))).toBe(true);
  });
});

describe('reserved RoamMesh public key', () => {
  test('derives the same well-known key as RoamMesh and is rejected as a private group key', () => {
    const key = nearbyChannelKeyBase64();
    expect(key.length).toBeGreaterThan(20);
    expect(isReservedGroupKey(key)).toBe(true);
    expect(isReservedGroupKey(` ${key} `)).toBe(true);
    expect(isReservedGroupKey('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')).toBe(false);
    expect(PUBLIC_NEARBY_TTL).toBe(3);
  });

  test('today and yesterday routing tags of the public key are reserved', () => {
    const now = Date.parse('2026-11-25T08:00:00+05:00');
    const day = utcDayIndex(now);
    const rt = routingTagFor(nearbyChannelKeyBase64(), day);
    expect(isReservedRoutingTag(rt, now)).toBe(true);
    expect(isReservedRoutingTag(routingTagFor(nearbyChannelKeyBase64(), day - 1), now)).toBe(true);
    expect(isReservedRoutingTag(routingTagFor(nearbyChannelKeyBase64(), day + 2), now)).toBe(false);
  });
});

describe('BitChat text filter keeps ZWJ/ZWNJ and strips other invisibles', () => {
  test('keeps Urdu ZWNJ and emoji ZWJ, applies NFC, strips other format chars', () => {
    expect(sanitizeForeignText('ب\u200Cه')).toBe('ب\u200Cه');
    expect(sanitizeForeignText('👩\u200D💻')).toBe('👩\u200D💻');
    expect(sanitizeForeignText('e\u0301')).toBe('é');
    expect(sanitizeForeignText('a\u202Eb\u200Bc\u0007d\n')).toBe('abcd');
    expect(sanitizeForeignText('x\u061Cy\u00ADz\u2060w')).toBe('xyzw');
    expect(sanitizeForeignText('a\u200Bb\u200Cc\u200Dd\u200E')).toBe('ab\u200Cc\u200Dd');
  });
});

describe('group radio does not advertise the display name', () => {
  test('opaque group and relay-only names keep the member-id suffix only', () => {
    expect(opaqueGroupPeerName(17, () => 0.1)).toMatch(/^p[0-9a-f]{8}#17$/);
    expect(relayOnlyPeerName(17, () => 0.2)).toMatch(/^r[0-9a-f]{8}#17$/);
    expect(opaqueGroupPeerName(3, () => 0.5)).not.toMatch(/Ahmad|Mehboob|pilgrim/i);
  });
});

describe('reserved public key is rejected in invites, QR and deep links', () => {
  test('decode of a join link or QR that carries the public key returns null', async () => {
    const { zeroTrustSecurity } = await import('@/engines/ZeroTrustSecurity');
    const key = nearbyChannelKeyBase64();
    const link = `umrahoffline://join?room=abcd1234&k=${encodeURIComponent(key)}&name=Public`;
    expect(inviteCarriesReservedKey(link)).toBe(true);
    expect(await zeroTrustSecurity.decodeDeepLinkInvite(link)).toBeNull();
    const qr = `UMRAH1:${JSON.stringify({ v: 1, gid: 'abcd1234', k: key, gName: 'Public', refHpa: 100850, hotel: { n: 'x', c: 'Makkah', ar: '', rm: '', lat: 21, lng: 39 }, ldrPh: '' })}`;
    expect(await zeroTrustSecurity.decodeQrPayload(qr)).toBeNull();
    const privateKey = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    expect(isReservedGroupKey(privateKey)).toBe(false);
    const okLink = `umrahoffline://join?room=abcd1234&k=${encodeURIComponent(privateKey)}&name=Family`;
    expect(inviteCarriesReservedKey(okLink)).toBe(false);
    const decoded = await zeroTrustSecurity.decodeDeepLinkInvite(okLink);
    expect(decoded).not.toBeNull();
    expect(decoded?.groupKeyBase64).toBe(privateKey);
    const hotel = { name: 'H', city: 'Makkah' as const, addressArabic: '', roomNumber: '1', leaderPhone: '', coord: { lat: 21.4, lng: 39.8 } };
    const g = await zeroTrustSecurity.generateNewGroup('Family', hotel);
    expect(isReservedGroupKey(g.groupKeyBase64)).toBe(false);
  });
});

describe('app-open ads skip notification launches', () => {
  test('a recent notification open suppresses the app-open ad for 15 seconds', () => {
    const t0 = 1_000_000;
    expect(shouldSkipAppOpenForNotification(t0)).toBe(false);
    noteOpenedFromNotification(t0);
    expect(shouldSkipAppOpenForNotification(t0 + 1_000)).toBe(true);
    expect(shouldSkipAppOpenForNotification(t0 + 14_999)).toBe(true);
    expect(shouldSkipAppOpenForNotification(t0 + 15_000)).toBe(false);
  });
});

describe('BitChat request reports and bounded reqStamps', () => {
  test('report is stored locally, capped, and omitted reqStamps stay bounded', () => {
    const empty: ForeignContactsState = { contacts: {}, messages: {}, blocked: {}, sosAlerts: [], reqStamps: {}, reports: [] };
    const first = ingestForeignMessage(empty, {
      network: 'bitchat', senderId: 'aa'.repeat(8), displayName: 'Samir',
      text: 'hello', timestampMs: 10, verified: true, label: 'via BitChat',
    }, 10);
    expect(first.effect).toBe('request_created');
    const key = Object.keys(first.state.contacts)[0]!;
    const reported = addForeignReport(first.state, key, 20);
    expect(reported.reports).toHaveLength(1);
    expect(reported.reports[0]!.displayName).toBe('Samir');
    expect(formatReportsForExport(reported.reports)).toContain('Samir');
    // duplicate within a minute is ignored
    expect(addForeignReport(reported, key, 30).reports).toHaveLength(1);

    const flood: Record<string, number[]> = {};
    const now = 1_000_000;
    for (let i = 0; i < 800; i++) flood[`bitchat:${i}`] = [now - i];
    flood.stale = [1];
    const bounded = boundReqStamps(flood, now, DEFAULT_FOREIGN_LIMITS.windowMs, 500);
    expect(Object.keys(bounded)).toHaveLength(500);
    expect(bounded.stale).toBeUndefined();
    expect(bounded['bitchat:0']).toBeDefined();
  });
});
