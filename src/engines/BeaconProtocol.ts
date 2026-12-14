import type { BeaconPacketType } from '@/types';

export interface DecodedBeaconFrame {
  version: number;
  packetType: BeaconPacketType;
  ttl: number;
  sequence: number;
  groupHashHex: string;
  senderId: number;
  pressureDeltaHpa: number;
  batteryPct: number;
  isSos: boolean;
  isStillnessAlert: boolean;
  lastGateId: number;
  macTagHex: string;
  macValid: boolean;
}

export interface EncodeBeaconInput {
  packetType: BeaconPacketType;
  ttl: number;
  sequence: number;
  groupHashHex: string;
  senderId: number;
  pressureDeltaHpa: number;
  batteryPct: number;
  isSos: boolean;
  isStillnessAlert: boolean;
  lastGateId: number;
  groupKeyBytes: Uint8Array;
}

const BATTERY_LUT: readonly number[] = [
  0, 2, 4, 6, 8, 10, 12, 15, 18, 21, 24, 28, 32, 36, 40, 44,
  48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 88, 91, 94, 96, 98, 100,
];

function quantizeBattery5Bit(pct: number): number {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  let bestIdx = 0;
  let bestDiff = 999;
  for (let i = 0; i < BATTERY_LUT.length; i++) {
    const diff = Math.abs(BATTERY_LUT[i]! - clamped);
    if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
  }
  return bestIdx;
}

export function computeBeaconMac32(frameFirst12: Uint8Array, keyBytes: Uint8Array): number {
  let h1 = 0x736f6d65 >>> 0;
  let h2 = 0x646f7261 >>> 0;
  for (let i = 0; i < keyBytes.length; i++) {
    h1 = Math.imul(h1 ^ (keyBytes[i] ?? 0), 0x85ebca6b) >>> 0;
    h2 = Math.imul(h2 ^ ((keyBytes[i] ?? 0) + i), 0xc2b2ae35) >>> 0;
  }
  for (let i = 0; i < 12; i++) {
    const b = frameFirst12[i] ?? 0;
    h1 = (h1 ^ b) >>> 0;
    h1 = Math.imul(h1, 0x27d4eb2d) >>> 0;
    h1 = ((h1 << 13) | (h1 >>> 19)) >>> 0;
    h2 = (h2 ^ (h1 + i)) >>> 0;
  }
  return (h1 ^ h2) >>> 0;
}

export function encodeBeaconFrame(input: EncodeBeaconInput): Uint8Array {
  const buf = new Uint8Array(16);
  const view = new DataView(buf.buffer);
  buf[0] = ((2 & 0x0f) << 4) | (input.packetType & 0x0f);
  buf[1] = ((Math.min(7, Math.max(0, input.ttl)) & 0x07) << 5) | (input.sequence & 0x1f);
  const cleanHash = input.groupHashHex.replace(/[^a-fA-F0-9]/g, '').padEnd(8, '0');
  for (let i = 0; i < 4; i++) buf[2 + i] = parseInt(cleanHash.slice(i * 2, i * 2 + 2), 16) & 0xff;
  view.setUint16(6, input.senderId & 0xffff, false);
  view.setInt16(8, Math.max(-32768, Math.min(32767, Math.round(input.pressureDeltaHpa * 100))), false);
  const battCode = quantizeBattery5Bit(input.batteryPct);
  const gate = Math.max(0, Math.min(511, Math.round(input.lastGateId)));
  view.setUint16(
    10,
    (battCode & 0x1f) | ((input.isSos ? 1 : 0) << 5) | ((input.isStillnessAlert ? 1 : 0) << 6) | ((gate & 0x1ff) << 7),
    false
  );
  view.setUint32(12, computeBeaconMac32(buf.subarray(0, 12), input.groupKeyBytes), false);
  return buf;
}

export function decodeBeaconFrame(bytes: Uint8Array, groupKeyBytes: Uint8Array): DecodedBeaconFrame | null {
  if (bytes.length < 16) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, 16);
  const b0 = bytes[0] ?? 0;
  const b1 = bytes[1] ?? 0;
  const version = (b0 >>> 4) & 0x0f;
  const packetType = (b0 & 0x0f) as BeaconPacketType;
  const ttl = (b1 >>> 5) & 0x07;
  const sequence = b1 & 0x1f;
  const groupHashHex = Array.from(bytes.subarray(2, 6)).map((x) => x.toString(16).padStart(2, '0')).join('');
  const senderId = view.getUint16(6, false);
  const pressureDeltaHpa = view.getInt16(8, false) / 100;
  const statusWord = view.getUint16(10, false);

  const batteryPct = version >= 2 ? (BATTERY_LUT[statusWord & 0x1f] ?? 0) : (statusWord & 0x7f);
  const isSos = version >= 2 ? (((statusWord >>> 5) & 1) === 1) : (((statusWord >>> 7) & 1) === 1);
  const isStillnessAlert = version >= 2 ? (((statusWord >>> 6) & 1) === 1) : (((statusWord >>> 8) & 1) === 1);
  const lastGateId = version >= 2 ? ((statusWord >>> 7) & 0x1ff) : ((statusWord >>> 9) & 0x7f);

  const receivedMac = view.getUint32(12, false);
  const expectedMac = computeBeaconMac32(bytes.subarray(0, 12), groupKeyBytes);

  return {
    version, packetType, ttl, sequence, groupHashHex, senderId, pressureDeltaHpa,
    batteryPct, isSos, isStillnessAlert, lastGateId,
    macTagHex: receivedMac.toString(16).padStart(8, '0'),
    macValid: receivedMac === expectedMac,
  };
}

const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const values=new Uint8Array(128);
for(let i=0;i<alphabet.length;i++)values[alphabet.charCodeAt(i)]=i;
let pairs: string[] | undefined;

export function bytesToBase64(bytes: Uint8Array): string {
  // Two encoded characters per lookup. Keep intermediate strings bounded on the mobile JS runtime.
  if(!pairs)pairs=Array.from({length:4096},(_,n)=>alphabet[n>>>6]!+alphabet[n&63]!);
  const alphabetPairs=pairs;
  const blocks:string[]=[];
  let i=0;
  while(i+2<bytes.length){
    const limit=Math.min(i+6144,bytes.length-2);
    let block='';
    for(;i<limit;i+=3){
      const n=(bytes[i]!<<16)|(bytes[i+1]!<<8)|bytes[i+2]!;
      block+=alphabetPairs[n>>>12]!+alphabetPairs[n&4095]!;
    }
    blocks.push(block);
  }
  if(i<bytes.length){
    const n=(bytes[i]!<<16)|((bytes[i+1]??0)<<8);
    blocks.push(alphabetPairs[n>>>12]!+(i+1<bytes.length?alphabet[(n>>>6)&63]!+'=':'=='));
  }
  return blocks.join('');
}

export function base64ToBytes(b64: string): Uint8Array {
  // Retain the legacy decoder's whitespace, short input and padding semantics.
  // Call sites validating canonical encodings still check the exact re-encoding.
  const clean=b64.replace(/[^A-Za-z0-9+/=]/g,'');
  const out=new Uint8Array(Math.ceil(clean.length/4)*3);
  let pos=0;
  for(let i=0;i<clean.length;i+=4){
    const n=(values[clean.charCodeAt(i)]!<<18)|(values[clean.charCodeAt(i+1)]!<<12)|
      (values[clean.charCodeAt(i+2)]!<<6)|(values[clean.charCodeAt(i+3)]??0);
    out[pos++]=n>>>16;
    if(clean.charCodeAt(i+2)!==61)out[pos++]=n>>>8;
    if(clean.charCodeAt(i+3)!==61)out[pos++]=n;
  }
  return pos===out.length?out:out.slice(0,pos);
}
