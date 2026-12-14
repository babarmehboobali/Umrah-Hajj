/**
 * Unified mesh integration checks, run by the application's own Jest setup (ts-jest, the app's tsconfig).
 * They prove three things about THIS build: the feature is off, the vendored core works under the app's toolchain,
 * and nothing about the existing mesh or its security hold changed.
 */
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock('expo-battery', () => ({ getPowerStateAsync: jest.fn(async () => ({ batteryLevel: 1, batteryState: 2, lowPowerMode: false })), BatteryState: { CHARGING: 2, FULL: 3 } }));
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: false })), NetworkStateType: { WIFI: 'WIFI', ETHERNET: 'ETHERNET' } }));

import { UMESH_DIRECT_ENABLED, UMESH_ENABLED, UMESH_HUB_ENABLED, UMESH_SETTINGS_VISIBLE, umeshActive } from '@/umesh/flags';
import { UMESH_APP_ID, UMESH_BOOTSTRAP_KEYS_B64U, UMESH_DEFAULT_HUBS, bootstrapKeys } from '@/umesh/config';
import { decodeLinkFrame, encodeLinkFrame } from '@/umesh/linkWire';
import { formatBytes, umeshStrings } from '@/umesh/strings';
import { parseFrame } from '@/mesh/MeshProtocol';
import { DeviceIdentity, APP_HAJJ, APP_ROAMMESH, decodeContactCard, encodeContactCard } from '@/umesh/core/identity';
import { buildDataPacket, openDataPacket, parsePacket, KIND_DATA, type DataPacket } from '@/umesh/core/envelope';
import { MeshNode } from '@/umesh/core/node';
import { DEFAULT_PARTICIPATION, sanitizeSettings } from '@/umesh/core/participation';

describe('unified mesh — shipped state', () => {
  it('every flag is off', () => {
    expect([UMESH_ENABLED, UMESH_HUB_ENABLED, UMESH_DIRECT_ENABLED, UMESH_SETTINGS_VISIBLE]).toEqual([false, false, false, false]);
    expect(umeshActive()).toBe(false);
  });

  it('ships no endpoint, no pinned key and no secret', () => {
    expect(UMESH_DEFAULT_HUBS).toEqual([]);
    expect(UMESH_BOOTSTRAP_KEYS_B64U).toEqual([]);
    expect(bootstrapKeys()).toEqual([]);
    expect(UMESH_APP_ID === APP_ROAMMESH || UMESH_APP_ID === APP_HAJJ).toBe(true);
  });

  it('the runtime does nothing while the flag is off', async () => {
    const { umeshRuntime } = jest.requireActual('@/umesh/runtime') as typeof import('@/umesh/runtime');
    const storage = { getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined) };
    await expect(umeshRuntime.start(storage)).resolves.toBe(false);
    expect(umeshRuntime.running).toBe(false);
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(umeshRuntime.tryHandle({ peerId: 'p', channel: 'mesh', dataBase64: 'e30=', timestampMs: 0 })).toBe(false);
    expect(umeshRuntime.send({} as never, new Uint8Array(1))).toEqual({ ok: false, reason: 'not_enabled' });
  });

  it('participation defaults: nothing for third parties; damaged stored settings can only switch things off', () => {
    expect(DEFAULT_PARTICIPATION.localForwarding).toBe(false);
    expect(DEFAULT_PARTICIPATION.internetBridging).toBe(false);
    expect(DEFAULT_PARTICIPATION.allowMetered).toBe(false);
    expect(DEFAULT_PARTICIPATION.scope).toBe('off');
    expect(sanitizeSettings({ localForwarding: 'yes', scope: 'everyone', dailyBytesLimit: 1e99, stopped: 1 })).toMatchObject({ localForwarding: false, scope: 'off', stopped: false });
    expect(sanitizeSettings(null)).toEqual({ ...DEFAULT_PARTICIPATION });
  });
});

describe('unified mesh — legacy compatibility (scenario 26)', () => {
  it('a unified-mesh frame on the mesh channel is dropped by the existing parser, and legacy frames are not mistaken for it', () => {
    const text = encodeLinkFrame(Uint8Array.of(1, 2, 3, 250));
    expect(parseFrame(text)).toBeNull();
    expect(decodeLinkFrame(text)).toEqual(Uint8Array.of(1, 2, 3, 250));
    const legacy = JSON.stringify({ v: 2, id: 'abcdefgh', o: 7, ttl: 3, ch: 'chat', env: { nonceHex: 'abcdefgh' } });
    expect(parseFrame(legacy)).not.toBeNull();
    expect(decodeLinkFrame(legacy)).toBeNull();
    expect(decodeLinkFrame('{"um":1,"d":"not base64!"}')).toBeNull();
    expect(decodeLinkFrame('x'.repeat(200_000))).toBeNull();
  });

  it('the internet-bridge security hold of this app is unchanged', () => {
    const bridge = jest.requireActual('@/config/bridge') as Record<string, unknown>;
    if ('INTERNET_BRIDGE_SECURITY_HOLD' in bridge) {
      expect(bridge.INTERNET_BRIDGE_SECURITY_HOLD).toBe(true);
      expect((bridge.meshInternetBridgePermitted as () => boolean)()).toBe(false);
    }
  });
});

describe('unified mesh — vendored core under the application toolchain', () => {
  const NOW = Date.UTC(2026, 10, 30, 12);

  it('contact card, sealed packet and receipt work; a third device cannot open the packet', () => {
    const a = DeviceIdentity.create();
    const b = DeviceIdentity.create();
    const relay = DeviceIdentity.create();
    const card = decodeContactCard(encodeContactCard(b, APP_HAJJ, 0, NOW), NOW);
    expect(card.ok).toBe(true);
    if (!card.ok) return;
    const { packet, receiptSecret } = buildDataPacket({ identity: a, app: APP_ROAMMESH, to: card.contact, payload: new TextEncoder().encode('hello'), nowMs: NOW, lifetimeS: 600 });
    const parsed = parsePacket(packet.raw, NOW);
    expect(parsed.ok && parsed.packet.kind === KIND_DATA).toBe(true);
    const opened = openDataPacket(packet as DataPacket, b);
    expect(opened && new TextDecoder().decode(opened.payload)).toBe('hello');
    expect(opened?.senderDeviceId).toBe(a.deviceId);
    expect(opened?.receiptSecret).toEqual(receiptSecret);
    expect(openDataPacket(packet as DataPacket, relay)).toBeNull();
  });

  it('two nodes of different applications exchange a message over a link with every participation switch off', () => {
    const now = NOW;
    const a = DeviceIdentity.create();
    const b = DeviceIdentity.create();
    const got: string[] = [];
    const status: string[] = [];
    const queue: Array<() => void> = [];
    const na: MeshNode = new MeshNode({ identity: a, app: APP_ROAMMESH, now: () => now, onStatus: (_id, s) => status.push(s) });
    const nb: MeshNode = new MeshNode({ identity: b, app: APP_HAJJ, now: () => now, onDeliver: (m) => got.push(new TextDecoder().decode(m.payload)) });
    na.setContacts([b.asContact(APP_HAJJ, 0)]);
    nb.setContacts([a.asContact(APP_ROAMMESH, 0)]);
    // through the same text wrapper the native "mesh" channel would carry
    na.linkUp('L', (bytes) => queue.push(() => nb.onLinkData('L', decodeLinkFrame(encodeLinkFrame(bytes))!)), 'I');
    nb.linkUp('L', (bytes) => queue.push(() => na.onLinkData('L', decodeLinkFrame(encodeLinkFrame(bytes))!)), 'I');
    const drain = (): void => {
      for (let i = 0; i < 500 && queue.length; i++) queue.shift()!();
    };
    drain();
    expect(na.send(b.asContact(APP_HAJJ, 0), new TextEncoder().encode('across apps')).ok).toBe(true);
    drain();
    expect(got).toEqual(['across apps']);
    expect(status[status.length - 1]).toBe('delivered');
    expect(nb.stats().carriedForOthers).toBe(0);
  });
});

describe('unified mesh — screen texts', () => {
  it('English, Arabic and Urdu are complete; other languages fall back to English', () => {
    const en = umeshStrings('en');
    for (const lang of ['ar', 'ur']) {
      const s = umeshStrings(lang);
      for (const k of Object.keys(en) as Array<keyof typeof en>) {
        if (k === 'reasons') expect(Object.keys(s.reasons).sort()).toEqual(Object.keys(en.reasons).sort());
        else expect(typeof s[k] === 'string' && (s[k] as string).length > 0).toBe(true);
      }
      expect(s.title).not.toBe(en.title);
    }
    expect(umeshStrings('fr').title).toBe(en.title);
    expect(umeshStrings(undefined).title).toBe(en.title);
    expect(formatBytes(20 * 1024 * 1024)).toBe('20 MB');
    expect(formatBytes(0)).toBe('0 MB');
  });
});
