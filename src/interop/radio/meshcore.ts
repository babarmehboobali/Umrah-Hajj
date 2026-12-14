/**
 * MeshCore companion-radio link, clean-room from the MIT-licensed public spec meshcore-dev/MeshCore
 * docs/companion_protocol.md @ 75b04ef0. BLE uses the Nordic-UART-style service:
 *   service 6E400001-B5A3-F393-E0A9-E50E24DCCA9E, RX (app→radio) …0002, TX (radio→app, notify) …0003.
 * Frames: [type(1)][data]; multi-byte ints little-endian.
 */
export const MESHCORE_SERVICE_UUID = '6E400001-B5A3-F393-E0A9-E50E24DCCA9E';
export const MESHCORE_RX_UUID = '6E400002-B5A3-F393-E0A9-E50E24DCCA9E';
export const MESHCORE_TX_UUID = '6E400003-B5A3-F393-E0A9-E50E24DCCA9E';

export const MC = {
  CMD_APP_START: 0x01,
  CMD_SEND_CHANNEL_TXT_MSG: 0x03,
  CMD_SYNC_NEXT_MESSAGE: 0x0a,
  PACKET_OK: 0x00,
  PACKET_ERROR: 0x01,
  PACKET_SELF_INFO: 0x05,
  PACKET_MSG_SENT: 0x06,
  PACKET_CONTACT_MSG_RECV: 0x07,
  PACKET_CHANNEL_MSG_RECV: 0x08,
  PACKET_NO_MORE_MSGS: 0x0a,
  PACKET_CONTACT_MSG_RECV_V3: 0x10,
  PACKET_CHANNEL_MSG_RECV_V3: 0x11,
  PACKET_ACK: 0x82,
  PACKET_MESSAGES_WAITING: 0x83,
} as const;

/** Channel text payloads above this are rejected by the radio; keep well under the LoRa frame. */
export const MESHCORE_MAX_TEXT_BYTES = 133;

const enc = new TextEncoder();

export function buildAppStart(appName: string): Uint8Array {
  const name = enc.encode(appName);
  const out = new Uint8Array(8 + name.length);
  out[0] = MC.CMD_APP_START; // bytes 1..7 reserved (zero)
  out.set(name, 8);
  return out;
}

export function buildSyncNext(): Uint8Array {
  return Uint8Array.of(MC.CMD_SYNC_NEXT_MESSAGE);
}

/** CMD_SEND_CHANNEL_TXT_MSG: 0x03, 0x00 (txt type plain), channel idx, u32 LE unix seconds, UTF-8 text. */
export function buildChannelText(channelIdx: number, unixSeconds: number, text: string): Uint8Array {
  let t = enc.encode(text);
  if (t.length > MESHCORE_MAX_TEXT_BYTES) {
    const chars = Array.from(text);
    while (t.length > MESHCORE_MAX_TEXT_BYTES) {
      chars.pop();
      t = enc.encode(chars.join(''));
    }
  }
  const out = new Uint8Array(7 + t.length);
  const s = unixSeconds >>> 0;
  out.set([MC.CMD_SEND_CHANNEL_TXT_MSG, 0x00, channelIdx & 255, s & 255, (s >>> 8) & 255, (s >>> 16) & 255, (s >>> 24) & 255]);
  out.set(t, 7);
  return out;
}

export type MeshcoreEvent =
  | { kind: 'channel_msg'; channel: number; pathLen: number; txtType: number; timestamp: number; text: string; snr?: number }
  | { kind: 'contact_msg'; pubkeyPrefix: string; pathLen: number; txtType: number; timestamp: number; text: string; snr?: number }
  | { kind: 'waiting' }
  | { kind: 'no_more' }
  | { kind: 'sent' }
  | { kind: 'ok' }
  | { kind: 'error'; code?: number }
  | { kind: 'other'; type: number }
  | { kind: 'invalid' };

const u32le = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const snr = (x: number) => (x < 128 ? x : x - 256) / 4;
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function text(b: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return null;
  }
}

export function parseMeshcoreFrame(f: Uint8Array): MeshcoreEvent {
  if (f.length === 0) return { kind: 'invalid' };
  const t = f[0]!;
  switch (t) {
    case MC.PACKET_CHANNEL_MSG_RECV:
    case MC.PACKET_CHANNEL_MSG_RECV_V3: {
      const v3 = t === MC.PACKET_CHANNEL_MSG_RECV_V3;
      const o = v3 ? 4 : 1;
      if (f.length < o + 7) return { kind: 'invalid' };
      const s = text(f.subarray(o + 7));
      if (s === null) return { kind: 'invalid' };
      return { kind: 'channel_msg', channel: f[o]!, pathLen: f[o + 1]!, txtType: f[o + 2]!, timestamp: u32le(f, o + 3), text: s, snr: v3 ? snr(f[1]!) : undefined };
    }
    case MC.PACKET_CONTACT_MSG_RECV:
    case MC.PACKET_CONTACT_MSG_RECV_V3: {
      const v3 = t === MC.PACKET_CONTACT_MSG_RECV_V3;
      const o = v3 ? 4 : 1;
      if (f.length < o + 12) return { kind: 'invalid' };
      const txtType = f[o + 7]!;
      const start = o + 12 + (txtType === 2 ? 4 : 0);
      if (f.length < start) return { kind: 'invalid' };
      const s = text(f.subarray(start));
      if (s === null) return { kind: 'invalid' };
      return { kind: 'contact_msg', pubkeyPrefix: hex(f.subarray(o, o + 6)), pathLen: f[o + 6]!, txtType, timestamp: u32le(f, o + 8), text: s, snr: v3 ? snr(f[1]!) : undefined };
    }
    case MC.PACKET_MESSAGES_WAITING:
      return { kind: 'waiting' };
    case MC.PACKET_NO_MORE_MSGS:
      return { kind: 'no_more' };
    case MC.PACKET_MSG_SENT:
      return { kind: 'sent' };
    case MC.PACKET_OK:
      return { kind: 'ok' };
    case MC.PACKET_ERROR:
      return { kind: 'error', code: f[1] };
    default:
      return { kind: 'other', type: t };
  }
}
