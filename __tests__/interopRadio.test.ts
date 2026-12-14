/**
 * Meshtastic + MeshCore companion-radio codecs. Clean-room: Meshtastic byte layouts are derived by hand from the
 * protobuf wire format (developers.google.com/protocol-buffers/docs/encoding) and the field NUMBERS documented for
 * mesh.proto (facts only, no generated code). MeshCore examples are copied verbatim from
 * meshcore-dev/MeshCore docs/companion_protocol.md @ 75b04ef0 (MIT).
 */
import { PbWriter, pbDecode, pbNum, pbBytes } from '@/interop/radio/protobuf';
import {
  buildToRadioText,
  buildToRadioData,
  buildWantConfig,
  parseFromRadio,
  frameStream,
  StreamDeframer,
  utf8Truncate,
  MT_BROADCAST,
  PORT_PRIVATE_APP,
} from '@/interop/radio/meshtastic';
import { buildAppStart, buildChannelText, buildSyncNext, parseMeshcoreFrame, MESHCORE_MAX_TEXT_BYTES } from '@/interop/radio/meshcore';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const unhex = (s: string) => Uint8Array.from(Buffer.from(s.replace(/\s+/g, ''), 'hex'));

describe('protobuf codec', () => {
  test('varint, fixed32, bytes round trip', () => {
    const b = new PbWriter().uint32(1, 300).fixed32(2, 0xffffffff).bytes(3, Uint8Array.of(1, 2)).bool(4, true).finish();
    // 08 ac02 | 15 ffffffff | 1a 02 0102 | 20 01
    expect(hex(b)).toBe('08ac0215ffffffff1a0201022001');
    const m = pbDecode(b)!;
    expect(pbNum(m, 1)).toBe(300);
    expect(pbNum(m, 2)).toBe(0xffffffff);
    expect(Array.from(pbBytes(m, 3)!)).toEqual([1, 2]);
    expect(pbNum(m, 4)).toBe(1);
  });
  test('rejects truncated / bad wire type', () => {
    expect(pbDecode(unhex('0a05ab'))).toBeNull();
    expect(pbDecode(unhex('0b'))).toBeNull(); // wire type 3 (group) unsupported
    expect(pbDecode(unhex('08ffffffffffffffffffff01'))).toBeNull(); // over-long varint
  });
});

describe('Meshtastic ToRadio/FromRadio', () => {
  test('want_config_id (ToRadio field 3)', () => {
    expect(hex(buildWantConfig(42))).toBe('182a');
  });
  test('broadcast text packet bytes (hand-derived)', () => {
    const b = buildToRadioText('hi', { id: 0x01020304 });
    // Data: 08 01 (portnum=1) 12 02 6869 ; MeshPacket: 15 ffffffff (to) 18 00 (channel) 22 06 <data> 35 04030201 (id LE) 48 03 (hop_limit)
    // ToRadio: 0a <len> <MeshPacket>
    const data = '0801' + '12026869';
    const pkt = '15ffffffff' + '1800' + '2206' + data + '3504030201' + '4803';
    expect(hex(b)).toBe('0a' + (pkt.length / 2).toString(16).padStart(2, '0') + pkt);
  });
  test('payload limit 233 bytes, hop limit clamped to 7, private port', () => {
    expect(() => buildToRadioData(new Uint8Array(234), { id: 1 })).toThrow();
    const b = buildToRadioData(new Uint8Array(233), { id: 1, hopLimit: 99, port: PORT_PRIVATE_APP, wantAck: true });
    const pkt = pbDecode(pbBytes(pbDecode(b)!, 1)!)!;
    expect(pbNum(pkt, 9)).toBe(7);
    expect(pbNum(pkt, 10)).toBe(1);
    expect(pbNum(pbDecode(pbBytes(pkt, 4)!)!, 1)).toBe(256);
  });
  test('utf8Truncate never splits a code point', () => {
    const t = utf8Truncate('ا'.repeat(200), 233); // 2 bytes each
    expect(t.length).toBe(232);
    expect(new TextDecoder('utf-8', { fatal: true }).decode(t)).toBe('ا'.repeat(116));
  });
  test('parse FromRadio text packet / my_info / config_complete / encrypted', () => {
    const data = new PbWriter().uint32(1, 1).bytes(2, new TextEncoder().encode('Salam')).finish();
    const pkt = new PbWriter().fixed32(1, 0xdeadbeef).fixed32(2, MT_BROADCAST).uint32(3, 0).bytes(4, data).fixed32(6, 77).finish();
    const ev = parseFromRadio(new PbWriter().uint32(1, 5).bytes(2, pkt).finish());
    expect(ev).toMatchObject({ kind: 'data', from: 0xdeadbeef, to: MT_BROADCAST, id: 77, port: 1, text: 'Salam' });
    expect(parseFromRadio(new PbWriter().bytes(3, new PbWriter().uint32(1, 1234).finish()).finish())).toEqual({ kind: 'my_info', nodeNum: 1234 });
    expect(parseFromRadio(new PbWriter().uint32(7, 42).finish())).toEqual({ kind: 'config_complete', id: 42 });
    const enc = new PbWriter().fixed32(1, 1).bytes(5, Uint8Array.of(1, 2, 3)).finish();
    expect(parseFromRadio(new PbWriter().bytes(2, enc).finish())).toEqual({ kind: 'other' });
    expect(parseFromRadio(unhex('12ff'))).toEqual({ kind: 'invalid' });
    const badUtf = new PbWriter().bytes(4, new PbWriter().uint32(1, 1).bytes(2, Uint8Array.of(0xff)).finish()).finish();
    expect(parseFromRadio(new PbWriter().bytes(2, badUtf).finish())).toEqual({ kind: 'invalid' });
  });
  test('stream framing 0x94 0xC3 len16 and resync on garbage/split chunks', () => {
    const a = frameStream(buildWantConfig(1));
    expect(hex(a)).toBe('94c300021801');
    const d = new StreamDeframer();
    const b = frameStream(Uint8Array.of(7, 7, 7));
    const all = Uint8Array.from([0x00, 0x94, ...a, 0x55, ...b]);
    const out = [...d.push(all.subarray(0, 5)), ...d.push(all.subarray(5))];
    expect(out.map(hex)).toEqual(['1801', '070707']);
    expect(() => frameStream(new Uint8Array(513))).toThrow();
  });
});

describe('MeshCore companion protocol (docs/companion_protocol.md examples)', () => {
  test('APP_START example', () => {
    expect(hex(buildAppStart('mccli'))).toBe('01000000000000006d63636c69');
  });
  test('SEND_CHANNEL_TXT example: "Hello" to channel 1 at 1234567890', () => {
    expect(hex(buildChannelText(1, 1234567890, 'Hello'))).toBe(hex(unhex('03 00 01 D2 02 96 49 48 65 6C 6C 6F')));
  });
  test('SYNC_NEXT example', () => {
    expect(hex(buildSyncNext())).toBe('0a');
  });
  test('channel text is truncated on a code-point boundary', () => {
    const f = buildChannelText(0, 0, 'ب'.repeat(100));
    expect(f.length - 7).toBeLessThanOrEqual(MESHCORE_MAX_TEXT_BYTES);
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(f.subarray(7))).not.toThrow();
  });
  test('parse channel message v1 and v3', () => {
    const ts = 'd2029649';
    expect(parseMeshcoreFrame(unhex('08 00 ff 00' + ts + '4869'))).toEqual({ kind: 'channel_msg', channel: 0, pathLen: 0xff, txtType: 0, timestamp: 1234567890, text: 'Hi', snr: undefined });
    expect(parseMeshcoreFrame(unhex('11 f4 0000 01 02 00' + ts + '4869'))).toMatchObject({ kind: 'channel_msg', channel: 1, pathLen: 2, snr: -3, text: 'Hi' });
  });
  test('parse contact message incl. signed type (4-byte prefix skipped)', () => {
    expect(parseMeshcoreFrame(unhex('07 a1a2a3a4a5a6 03 00 d2029649 4f4b'))).toMatchObject({ kind: 'contact_msg', pubkeyPrefix: 'a1a2a3a4a5a6', pathLen: 3, text: 'OK' });
    expect(parseMeshcoreFrame(unhex('07 a1a2a3a4a5a6 03 02 d2029649 01020304 4f4b'))).toMatchObject({ kind: 'contact_msg', txtType: 2, text: 'OK' });
  });
  test('status codes and malformed frames', () => {
    expect(parseMeshcoreFrame(unhex('83'))).toEqual({ kind: 'waiting' });
    expect(parseMeshcoreFrame(unhex('0a'))).toEqual({ kind: 'no_more' });
    expect(parseMeshcoreFrame(unhex('06'))).toEqual({ kind: 'sent' });
    expect(parseMeshcoreFrame(unhex('0102'))).toEqual({ kind: 'error', code: 2 });
    expect(parseMeshcoreFrame(new Uint8Array(0))).toEqual({ kind: 'invalid' });
    expect(parseMeshcoreFrame(unhex('0800'))).toEqual({ kind: 'invalid' });
    expect(parseMeshcoreFrame(unhex('08 00 00 00 d2029649 ff'))).toEqual({ kind: 'invalid' });
    expect(parseMeshcoreFrame(unhex('99'))).toEqual({ kind: 'other', type: 0x99 });
  });
});
