/**
 * Native foreign-BLE link (INTEROP_DESIGN.md §7). Native builds from 11.3.1-interop expose a second, independent BLE
 * profile (ForeignBleLink.kt: own advertiser + scanner + GATT server/client) via `startForeignProfile`/`writeForeign`.
 * Older native builds (and iOS, not yet implemented) lack those methods, so `foreignBleLink.available` is false and
 * every call degrades to a no-op. Nothing here runs unless the user turns a linked network on.
 */
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';

export type ForeignProfileId = 'bitchat' | 'nipbe';

export interface ForeignBleProfile {
  id: ForeignProfileId;
  serviceUuid: string;
  /** Characteristic we/peers write to. */
  characteristicUuid: string;
  /** Read/notify characteristic when it differs from the write one (NIP-BE). */
  notifyCharacteristicUuid?: string;
  mode?: 'notify' | 'read_queue';
  serviceDataBase64?: string;
  roleByServiceData?: boolean;
  maxClients?: number;
}

/** BitChat BLE profile (public spec / Unlicense reference implementation). One GATT value = one BitChat packet. */
export const BITCHAT_PROFILE: ForeignBleProfile = {
  id: 'bitchat',
  serviceUuid: 'F47B5E2D-4A9E-4C5A-9B3F-8E1D2C3A4B5C',
  characteristicUuid: 'A1B2C3D4-E5F6-4A5B-8C9D-0E1F2A3B4C5D',
  mode: 'notify',
  maxClients: 4,
};

/** NIP-BE (Nostr over BLE) profile. Service data carries the 16-byte device id; higher id acts as GATT server. */
export function nipbeProfile(deviceId16: Uint8Array): ForeignBleProfile {
  return {
    id: 'nipbe',
    serviceUuid: '0000180f-0000-1000-8000-00805f9b34fb',
    characteristicUuid: '87654321-0000-1000-8000-00805f9b34fb',
    notifyCharacteristicUuid: '12345678-0000-1000-8000-00805f9b34fb',
    mode: 'read_queue',
    serviceDataBase64: bytesToBase64(deviceId16),
    roleByServiceData: true,
    maxClients: 3,
  };
}

export interface ForeignLinkStatus {
  supported: boolean;
  profiles: { id: string; advertising: boolean; scanning: boolean; server: boolean; subscribers: number; clients: number; rx: number; tx: number; lastError: string | null }[];
}

export interface ForeignBleLink {
  readonly available: boolean;
  start(profile: ForeignBleProfile, onFrame: (peer: string, raw: Uint8Array) => void): Promise<{ ok: boolean; error?: string }>;
  /** Write one frame to every connected foreign peer of `id` (or only `peer`). Returns number of peers written. */
  write(id: ForeignProfileId, raw: Uint8Array, peer?: string): Promise<number>;
  stop(id: ForeignProfileId): Promise<void>;
  status(): Promise<ForeignLinkStatus>;
}

export class UnavailableForeignBleLink implements ForeignBleLink {
  readonly available = false;
  async start(): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: 'foreign BLE profile needs native build (see INTEROP_DESIGN.md §7)' };
  }
  async write(): Promise<number> {
    return 0;
  }
  async stop(): Promise<void> {}
  async status(): Promise<ForeignLinkStatus> {
    return { supported: false, profiles: [] };
  }
}

type Bridge = typeof UmrahP2PBridge & Partial<Record<string, unknown>>;

export class NativeForeignBleLink implements ForeignBleLink {
  readonly available = true;
  private subs = new Map<ForeignProfileId, { remove: () => void }>();
  constructor(private bridge: Bridge) {}

  async start(profile: ForeignBleProfile, onFrame: (peer: string, raw: Uint8Array) => void) {
    this.subs.get(profile.id)?.remove();
    const sub = this.bridge.addForeignDataListener((e) => {
      if (e.profile !== profile.id) return;
      try {
        onFrame(e.peer, base64ToBytes(e.dataBase64));
      } catch {
        /* malformed frame from a foreign device — ignore */
      }
    });
    this.subs.set(profile.id, sub);
    const r = await this.bridge.startForeignProfile({
      id: profile.id,
      serviceUuid: profile.serviceUuid,
      writeCharUuid: profile.characteristicUuid,
      notifyCharUuid: profile.notifyCharacteristicUuid,
      mode: profile.mode ?? 'notify',
      advertise: true,
      scan: true,
      serviceDataBase64: profile.serviceDataBase64,
      roleByServiceData: profile.roleByServiceData ?? false,
      maxClients: profile.maxClients ?? 4,
    });
    if (!r.ok) {
      sub.remove();
      this.subs.delete(profile.id);
    }
    return { ok: r.ok, error: r.error };
  }

  async write(id: ForeignProfileId, raw: Uint8Array, peer?: string) {
    return this.bridge.writeForeign(id, bytesToBase64(raw), peer);
  }

  async stop(id: ForeignProfileId) {
    this.subs.get(id)?.remove();
    this.subs.delete(id);
    await this.bridge.stopForeignProfile(id);
  }

  async status(): Promise<ForeignLinkStatus> {
    return (await this.bridge.getForeignStatus()) as ForeignLinkStatus;
  }
}

function pick(): ForeignBleLink {
  try {
    const b = UmrahP2PBridge as Bridge;
    if (typeof b?.isForeignBleSupported === 'function' && b.isForeignBleSupported()) return new NativeForeignBleLink(b);
  } catch {
    /* fall through */
  }
  return new UnavailableForeignBleLink();
}

export const foreignBleLink: ForeignBleLink = pick();
