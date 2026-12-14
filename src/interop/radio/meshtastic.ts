/**
 * Meshtastic companion-radio link (phone ⇄ radio over BLE), clean-room from the PUBLIC client-API documentation
 * (meshtastic.org/docs/development/device/client-api) plus field numbers read from meshtastic/protobufs @ ae43c7ce.
 * The .proto files are GPL-3.0, so we neither copy nor generate code from them: only the numeric field tags and
 * enum values needed for interoperability are hand-declared below (functional facts), with our own codec.
 *
 * BLE: service 6ba1b218-15a8-461f-9fa8-5dcae273eafd; write ToRadio → f75c76d2-129e-4dad-a1dd-7866124401e7;
 * read FromRadio ← 2c55e69e-4993-11ed-b878-0242ac120002 (until empty) when FromNum ed9da18c-a800-4f66-a670-aa7547e34453
 * notifies. Serial/TCP framing: 0x94 0xC3 lenMSB lenLSB + protobuf (len ≤ 512).
 */
import { PbWriter, pbBytes, pbDecode, pbNum } from './protobuf';

export const MESHTASTIC_SERVICE_UUID = '6ba1b218-15a8-461f-9fa8-5dcae273eafd';
export const MESHTASTIC_TORADIO_UUID = 'f75c76d2-129e-4dad-a1dd-7866124401e7';
export const MESHTASTIC_FROMRADIO_UUID = '2c55e69e-4993-11ed-b878-0242ac120002';
export const MESHTASTIC_FROMNUM_UUID = 'ed9da18c-a800-4f66-a670-aa7547e34453';

export const MT_BROADCAST = 0xffffffff;
export const PORT_TEXT_MESSAGE = 1;
/** "Private applications should use portnums >= 256" (portnums.proto). Carries OUR sealed bytes, opaque to others. */
export const PORT_PRIVATE_APP = 256;
export const MT_DATA_PAYLOAD_LEN = 233;
export const MT_DEFAULT_HOP_LIMIT = 3;

// Field tags (mesh.proto): ToRadio{packet=1,want_config_id=3}; FromRadio{id=1,packet=2,my_info=3,config_complete_id=7}
// MeshPacket{from=1 fixed32,to=2 fixed32,channel=3,decoded=4,encrypted=5,id=6 fixed32,hop_limit=9,want_ack=10}
// Data{portnum=1,payload=2}; MyNodeInfo{my_node_num=1}
export interface MtSendOptions {
  id: number;
  to?: number;
  channel?: number;
  hopLimit?: number;
  wantAck?: boolean;
  port?: number;
}

export function buildWantConfig(nonce: number): Uint8Array {
  return new PbWriter().uint32(3, nonce).finish();
}

export function buildToRadioData(payload: Uint8Array, o: MtSendOptions): Uint8Array {
  if (payload.length > MT_DATA_PAYLOAD_LEN) throw new Error('meshtastic: payload exceeds 233 bytes');
  const data = new PbWriter().uint32(1, o.port ?? PORT_TEXT_MESSAGE).bytes(2, payload).finish();
  const pkt = new PbWriter()
    .fixed32(2, o.to ?? MT_BROADCAST)
    .uint32(3, o.channel ?? 0)
    .bytes(4, data)
    .fixed32(6, o.id)
    .uint32(9, Math.min(7, o.hopLimit ?? MT_DEFAULT_HOP_LIMIT));
  if (o.wantAck) pkt.bool(10, true);
  return new PbWriter().bytes(1, pkt.finish()).finish();
}

export function buildToRadioText(text: string, o: MtSendOptions): Uint8Array {
  return buildToRadioData(utf8Truncate(text, MT_DATA_PAYLOAD_LEN), { ...o, port: PORT_TEXT_MESSAGE });
}

export function utf8Truncate(s: string, maxBytes: number): Uint8Array {
  const enc = new TextEncoder();
  let b = enc.encode(s);
  if (b.length <= maxBytes) return b;
  const chars = Array.from(s);
  while (chars.length && b.length > maxBytes) {
    chars.pop();
    b = enc.encode(chars.join(''));
  }
  return b;
}

export type FromRadioEvent =
  | { kind: 'data'; from: number; to: number; channel: number; id: number; port: number; payload: Uint8Array; text?: string }
  | { kind: 'my_info'; nodeNum: number }
  | { kind: 'config_complete'; id: number }
  | { kind: 'other' }
  | { kind: 'invalid' };

export function parseFromRadio(buf: Uint8Array): FromRadioEvent {
  if (buf.length === 0) return { kind: 'other' };
  const fr = pbDecode(buf);
  if (!fr) return { kind: 'invalid' };
  const cc = pbNum(fr, 7);
  if (cc !== undefined) return { kind: 'config_complete', id: cc };
  const mi = pbBytes(fr, 3);
  if (mi) {
    const m = pbDecode(mi);
    return m ? { kind: 'my_info', nodeNum: pbNum(m, 1) ?? 0 } : { kind: 'invalid' };
  }
  const pb = pbBytes(fr, 2);
  if (!pb) return { kind: 'other' };
  const p = pbDecode(pb);
  if (!p) return { kind: 'invalid' };
  const dec = pbBytes(p, 4);
  if (!dec) return { kind: 'other' }; // still encrypted for a channel we don't hold — never ours to read
  const d = pbDecode(dec);
  if (!d) return { kind: 'invalid' };
  const port = pbNum(d, 1) ?? 0;
  const payload = pbBytes(d, 2) ?? new Uint8Array(0);
  const ev: FromRadioEvent = { kind: 'data', from: pbNum(p, 1) ?? 0, to: pbNum(p, 2) ?? 0, channel: pbNum(p, 3) ?? 0, id: pbNum(p, 6) ?? 0, port, payload };
  if (port === PORT_TEXT_MESSAGE) {
    try {
      ev.text = new TextDecoder('utf-8', { fatal: true }).decode(payload);
    } catch {
      return { kind: 'invalid' };
    }
  }
  return ev;
}

/** Serial/TCP stream framing (client-api "Streaming version"). */
export function frameStream(pb: Uint8Array): Uint8Array {
  if (pb.length > 512) throw new Error('meshtastic: frame > 512');
  const out = new Uint8Array(pb.length + 4);
  out.set([0x94, 0xc3, pb.length >> 8, pb.length & 255]);
  out.set(pb, 4);
  return out;
}

export class StreamDeframer {
  private buf: number[] = [];
  push(chunk: Uint8Array): Uint8Array[] {
    for (const b of chunk) this.buf.push(b);
    const out: Uint8Array[] = [];
    for (;;) {
      const s = this.buf.findIndex((b, i) => b === 0x94 && this.buf[i + 1] === 0xc3);
      if (s < 0) {
        this.buf = this.buf.slice(-1)[0] === 0x94 ? [0x94] : [];
        return out;
      }
      if (s > 0) this.buf = this.buf.slice(s);
      if (this.buf.length < 4) return out;
      const len = (this.buf[2]! << 8) | this.buf[3]!;
      if (len > 512) {
        this.buf = this.buf.slice(2);
        continue;
      }
      if (this.buf.length < 4 + len) return out;
      out.push(Uint8Array.from(this.buf.slice(4, 4 + len)));
      this.buf = this.buf.slice(4 + len);
    }
  }
}
