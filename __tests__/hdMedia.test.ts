import {
  chunkHdMedia,
  hasFastMediaLink,
  hdPayloadWithinCaps,
  HdMediaAssembler,
  HD_CHUNK_CHARS,
  HD_KIND,
  HD_PHOTO_BLE_MAX_B64,
  HD_PHOTO_FAST_MAX_B64,
  HD_PHOTO_FAST_SIDE,
  HD_VOICE_FAST_MAX_B64,
  HD_VOICE_FAST_SEC,
  HD_VOICE_NORMAL_SEC,
  isHdChunk,
  isWorthHdUpgrade,
  planHdPhoto,
  planHdVoice,
} from '@/mesh/hdMedia';
import { initialTtlFor, parseFrame, MESH_WIRE_VERSION } from '@/mesh/MeshProtocol';
import { shouldRelayChannel, shouldRelayForeignChannel } from '@/mesh/RelayPolicy';
import { DtnRelayCache } from '@/mesh/DtnRelayCache';
import { BRIDGE_CHANNELS } from '@/mesh/InternetBridge';
import type { MeshLinks } from '@modules/umrah-p2p-bridge';

const links = (over: Partial<MeshLinks>): MeshLinks => ({
  running: true,
  nearby: [],
  nearbyPending: 0,
  nearbyDiscovered: 0,
  nearbyAdvertising: false,
  nearbyDiscovering: false,
  gattServer: [],
  gattClient: ['aa'],
  bleAdvertising: true,
  bleScanning: true,
  udpListening: false,
  multicastLock: false,
  bluetoothOn: true,
  locationOn: true,
  foregroundService: true,
  errors: {},
  ...over,
});

describe('HD media planning', () => {
  it('keeps normal quality by default and for relay-only / foreign paths', () => {
    expect(planHdPhoto({ hdRequested: false, hasFastLink: true })).toBe('normal');
    expect(planHdPhoto({ hdRequested: true, hasFastLink: true, relayOnly: true })).toBe('normal');
    expect(planHdVoice({ hdRequested: false, hasFastLink: true, durationSec: 40 })).toBe('normal');
    expect(planHdVoice({ hdRequested: true, hasFastLink: true, durationSec: 40, relayOnly: true })).toBe('normal');
  });

  it('uses fast HD on Nearby / Wi-Fi Direct / LAN', () => {
    expect(planHdPhoto({ hdRequested: true, hasFastLink: true })).toBe('hd_fast');
    expect(planHdVoice({ hdRequested: true, hasFastLink: true, durationSec: 12 })).toBe('hd_fast');
    expect(planHdVoice({ hdRequested: true, hasFastLink: true, durationSec: 60 })).toBe('hd_fast');
  });

  it('falls back to BLE photo HD or waits for a longer voice clip', () => {
    expect(planHdPhoto({ hdRequested: true, hasFastLink: false })).toBe('hd_ble');
    expect(planHdVoice({ hdRequested: true, hasFastLink: false, durationSec: 20 })).toBe('normal');
    expect(planHdVoice({ hdRequested: true, hasFastLink: false, durationSec: 40 })).toBe('hd_wait_for_fast');
  });

  it('detects a fast link from Nearby, LAN peers or a hotspot, not from Bluetooth alone', () => {
    expect(hasFastMediaLink(links({}))).toBe(false);
    expect(hasFastMediaLink(links({ running: false, nearby: ['p'] }))).toBe(false);
    expect(hasFastMediaLink(links({ nearby: ['peer-1'] }))).toBe(true);
    expect(hasFastMediaLink(links({ udpPeers: 2 }))).toBe(true);
    expect(hasFastMediaLink(links({ hotspotActive: true }))).toBe(true);
    expect(hasFastMediaLink(links({ hotspotJoined: true }))).toBe(true);
  });

  it('treats a larger side or a meaningfully larger payload as a worthwhile HD upgrade', () => {
    expect(isWorthHdUpgrade(80_000, 120_000, 640, 960)).toBe(true);
    expect(isWorthHdUpgrade(80_000, 81_000, 640, 640)).toBe(false);
  });
});

describe('HD chunks and receiver caps', () => {
  it('chunks a payload and reassembles out of order under the HD caps', () => {
    const b64 = 'A'.repeat(HD_CHUNK_CHARS * 2 + 50);
    const chunks = chunkHdMedia({ mid: 'p-abcdefgh', kind: 'photo', b64, w: 1600, h: 900 });
    expect(chunks).toHaveLength(3);
    expect(chunks[0]?.k).toBe(HD_KIND);
    expect(chunks.every(isHdChunk)).toBe(true);
    const asm = new HdMediaAssembler();
    expect(asm.accept(7, chunks[2]!, 1_000)).toBeNull();
    expect(asm.accept(7, chunks[0]!, 1_001)).toBeNull();
    const got = asm.accept(7, chunks[1]!, 1_002);
    expect(got?.b64).toBe(b64);
    expect(got?.w).toBe(1600);
    expect(got?.h).toBe(900);
  });

  it('rejects oversized or over-long HD payloads and unknown bodies', () => {
    expect(isHdChunk({ mid: 'x', kind: 'photo', i: 0, n: 1, d: 'aa' })).toBe(false);
    expect(hdPayloadWithinCaps('photo', 'x'.repeat(HD_PHOTO_FAST_MAX_B64 + 1), { w: 800, h: 800 })).toBe(false);
    expect(hdPayloadWithinCaps('photo', 'abc', { w: HD_PHOTO_FAST_SIDE + 1, h: 10 })).toBe(false);
    expect(hdPayloadWithinCaps('photo', 'abc', { w: 1600, h: 900 })).toBe(true);
    expect(hdPayloadWithinCaps('voice', 'abc', { dur: HD_VOICE_FAST_SEC + 1 })).toBe(false);
    expect(hdPayloadWithinCaps('voice', 'x'.repeat(HD_VOICE_FAST_MAX_B64 + 1), { dur: 10 })).toBe(false);
    const huge = chunkHdMedia({
      mid: 'p-abcdefgh',
      kind: 'photo',
      b64: 'Z'.repeat(HD_PHOTO_FAST_MAX_B64 + 20),
      w: 100,
      h: 100,
    });
    // May be empty if it exceeds HD_MAX_CHUNKS, or assemble to null via caps.
    if (huge.length === 0) {
      expect(huge).toHaveLength(0);
    } else {
      const asm = new HdMediaAssembler();
      let got = null;
      for (const c of huge) got = asm.accept(1, c, 50);
      expect(got).toBeNull();
    }
  });

  it('keeps BLE HD inside the safe budget and the 25 s normal voice cap unchanged', () => {
    expect(HD_PHOTO_BLE_MAX_B64).toBeLessThanOrEqual(140_000);
    expect(HD_VOICE_NORMAL_SEC).toBe(25);
    expect(HD_VOICE_FAST_SEC).toBe(60);
  });
});

describe('HD wire compatibility', () => {
  const env = { senderId: 3, timestampMs: 1, nonceHex: 'aa'.repeat(16), ciphertextB64: 'YQ==', macB64: 'YQ==' };

  it('new builds accept media_hd with a one-hop TTL; typo channels still drop', () => {
    expect(initialTtlFor('media_hd')).toBe(1);
    const ok = parseFrame({ v: MESH_WIRE_VERSION, id: 'abcdef012345', o: 3, ttl: 1, t0: 1, ch: 'media_hd', env });
    expect(ok?.ch).toBe('media_hd');
    expect(parseFrame({ v: MESH_WIRE_VERSION, id: 'abcdef012345', o: 3, ttl: 1, ch: 'media_hd_v2', env })).toBeNull();
  });

  it('never relays, stores, or bridges HD frames', () => {
    const ctx = { batteryPct: 90 };
    expect(shouldRelayChannel('media_hd', ctx)).toBe(false);
    expect(shouldRelayChannel('photo', ctx)).toBe(true);
    expect(shouldRelayForeignChannel('media_hd', { batteryPct: 90, communityRelayEnabled: true })).toBe(false);
    expect(BRIDGE_CHANNELS.has('media_hd')).toBe(false);
    const dtn = new DtnRelayCache();
    const frame = parseFrame({ v: MESH_WIRE_VERSION, id: 'abcdef012345', o: 3, ttl: 1, t0: 1, ch: 'media_hd', env })!;
    expect(dtn.add(frame, false, 1_000)).toBe(false);
    expect(dtn.add(frame, true, 1_000)).toBe(false);
  });

  it('an HD live body is not mistaken for a walkie or call frame', () => {
    const chunk = chunkHdMedia({ mid: 'p-abcdefgh', kind: 'photo', b64: 'abcd', w: 100, h: 80 })[0];
    expect(chunk && isHdChunk(chunk)).toBe(true);
    expect(isHdChunk({ k: 'live', pcm: 'aa' })).toBe(false);
    expect(isHdChunk({ typ: 'call', mid: 'p-abcdefgh' })).toBe(false);
  });
});
