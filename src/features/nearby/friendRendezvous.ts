/** QA-only one-hop delivery to a recently advertised anonymous endpoint after process death. */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { ed25519, x25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { dmOpen, dmSeal, isDmSealed, type DmSealed } from '@/mesh/DirectCrypto';

export const enabled = process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS === '1'
  && process.env.EXPO_PUBLIC_SMARTPATH_PRIVATE_REQUESTS === '1';
export const WINDOW = 90000;
const SLOT = 'smartpath.visible-friend-session.v1';
const HEX = /^[0-9a-f]{64}$/;
const MAX_CIPHERTEXT = 12000;
export interface Endpoint { nid: number; seed: Uint8Array; key: string }
interface Saved { nid: number; seed: string; owner: string; at: number }
type Direction = 'request' | 'reply' | 'media' | 'range';
const mediaEnabled = process.env.EXPO_PUBLIC_SMARTPATH_ROUTE_QA==='1' &&
  process.env.EXPO_PUBLIC_SMARTPATH_NATIVE_ATTACHMENTS==='1';
interface Box { pub: 1; frBox: Direction; epk: string; s: DmSealed }
let epoch = 0;
let discardRetained = false;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let tail: Promise<unknown> = Promise.resolve();
function ordered<T>(op: () => Promise<T>): Promise<T> {
  const next = tail.then(op, op);
  tail = next.catch(() => undefined);
  return next;
}
async function recent(owner: string, now: number): Promise<Saved[]> {
  const raw = await SecureStore.getItemAsync(SLOT);
  if (!raw) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 2).filter((r): r is Saved => !!r && r.owner === owner &&
    Number.isInteger(r.nid) && r.nid > 0 && r.nid <= 65535 && typeof r.seed === 'string' &&
    HEX.test(r.seed) && Number.isFinite(r.at) && now >= r.at && now - r.at <= WINDOW);
}

const deviceOnly = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
function scheduleExpiry(rows: Saved[], owner: string): void {
  if (expiryTimer) clearTimeout(expiryTimer);
  if (!rows.length) return;
  const next = Math.min(...rows.map(r => r.at + WINDOW + 1));
  const generation = epoch;
  expiryTimer = setTimeout(() => {
    void ordered(async () => {
      if (generation !== epoch) return;
      const keep = await recent(owner, Date.now());
      if (keep.length) await SecureStore.setItemAsync(SLOT, JSON.stringify(keep), deviceOnly);
      else await SecureStore.deleteItemAsync(SLOT);
      if (generation === epoch) scheduleExpiry(keep, owner);
    }).catch(() => console.warn('[friend rendezvous] secure session expiry cleanup failed'));
  }, Math.max(1, next - Date.now()));
}

/** Never re-advertise a retained key. Keep at most this beacon and the preceding beacon's epoch. */
export function retain(endpoint: Endpoint, owner: string, now: number, allowed: () => boolean): Promise<boolean> {
  const generation = epoch;
  if (!enabled || !owner || !allowed()) return Promise.resolve(false);
  return ordered(async () => {
    const old = discardRetained ? [] : await recent(owner, now);
    if (generation !== epoch || !allowed()) return false;
    const seed = bytesToHex(endpoint.seed);
    const rows = [{ nid: endpoint.nid, seed, owner, at: now }, ...old.filter(r => r.seed !== seed).slice(0, 1)];
    await SecureStore.setItemAsync(SLOT, JSON.stringify(rows), deviceOnly);
    if (epoch !== generation || !allowed()) return false;
    scheduleExpiry(rows, owner);
    discardRetained = false;
    return true;
  }).catch(() => false);
}

export function withdraw(): void {
  epoch++;
  if (expiryTimer) clearTimeout(expiryTimer);
  discardRetained = true;
  if (enabled) void ordered(() => SecureStore.deleteItemAsync(SLOT)).catch(() => {
    console.warn('[friend rendezvous] secure session deletion failed');
  });
}

function keyFor(secret: Uint8Array, other: Uint8Array, epk: Uint8Array, target: Uint8Array, direction: Direction): Uint8Array {
  const shared = x25519.getSharedSecret(secret, other);
  try {
    return hkdf(sha256, shared, undefined, concatBytes(utf8ToBytes('smartpath-friend-box-v1/' + direction), epk, target), 32);
  } finally { shared.fill(0); }
}
export function forRequest(body: object, edPublic: string): Box | null {
  try { return seal(body, ed25519.utils.toMontgomery(hexToBytes(edPublic)), 'request'); }
  catch { return null; }
}
export function forReply(body: object, signedDmPublic: string): Box | null {
  try { return seal(body, Uint8Array.from(atob(signedDmPublic), c => c.charCodeAt(0)), 'reply'); }
  catch { return null; }
}
function seal(body: object, target: Uint8Array, direction: Direction): Box {
  if ((direction==='media'||direction==='range') ? !mediaEnabled : !enabled) throw new Error('Private channel disabled');
  const secret = Crypto.getRandomBytes(32);
  try {
    const epk = x25519.getPublicKey(secret);
    const key = keyFor(secret, target, epk, target, direction);
    try {
      return { pub: 1, frBox: direction, epk: bytesToHex(epk), s: dmSeal(JSON.stringify(body), key, Crypto.getRandomBytes(12)) };
    } finally { key.fill(0); }
  } finally { secret.fill(0); }
}
export function isBox(raw: unknown): raw is Box {
  const b = raw as Partial<Box> | null;
  return !!b && b.pub === 1 && (b.frBox === 'request' || b.frBox === 'reply') &&
    typeof b.epk === 'string' && HEX.test(b.epk) && isDmSealed(b.s) && b.s.v === 2 &&
    b.s.n.length === 16 && b.s.m.length === 24 && b.s.c.length <= MAX_CIPHERTEXT;
}
function open(box: Box, secret: Uint8Array): Record<string, unknown> | null {
  try {
    const epk = hexToBytes(box.epk);
    const key = keyFor(secret, epk, epk, x25519.getPublicKey(secret), box.frBox);
    try {
      const text = dmOpen(box.s, key);
      const value = text && JSON.parse(text);
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } finally { key.fill(0); }
  } catch { return null; }
}
// A different KDF label keeps media envelopes out of friend request and receipt admission.
export function isMediaBox(raw:unknown):raw is Box {
  const b=raw as Partial<Box>|null;
  return mediaEnabled && b?.pub===1 && b.frBox==='media' && typeof b.epk==='string' &&
    HEX.test(b.epk) && isDmSealed(b.s) && b.s.v===2 && b.s.n.length===16 &&
    b.s.m.length===24 && b.s.c.length>0 && b.s.c.length<=MAX_CIPHERTEXT;
}
export function forMedia(body:object, publicKey:string):Box|null {
  if(!mediaEnabled)return null;
  try {
    const box=seal(body,Uint8Array.from(atob(publicKey),c=>c.charCodeAt(0)),'media');
    return isMediaBox(box) ? box : null;
  } catch { return null; }
}
export function openMedia(box:Box,secret:Uint8Array|null) {
  return secret && isMediaBox(box) ? open(box,secret) : null;
}
// A separate KDF domain. Existing small control, discovery and relay limits stay unchanged.
export function isRangeBox(b:unknown):b is Box {
  const v=b as Partial<Box>|null;
  return mediaEnabled && v?.pub===1 && v.frBox==='range' && typeof v.epk==='string' &&
    HEX.test(v.epk) && isDmSealed(v.s) && v.s.v===2 && v.s.n.length===16 &&
    v.s.m.length===24 && v.s.c.length>0 && v.s.c.length<=120000;
}
export function forRange(body:object,key:string){
  if(!mediaEnabled)return null;
  try {
    const v=seal(body,Uint8Array.from(atob(key),c=>c.charCodeAt(0)),'range');
    return isRangeBox(v)?v:null;
  }catch{return null;}
}
export function openRange(b:unknown,secret:Uint8Array|null){
  return secret && isRangeBox(b) ? open(b,secret) : null;
}
export function openReply(box: Box, secret: Uint8Array | null): Record<string, unknown> | null {
  return enabled && box.frBox === 'reply' && secret ? open(box, secret) : null;
}
export function openRequest(box: Box, owner: string, allowed: () => boolean, consume: (body: Record<string, unknown>, endpoint: Endpoint) => void): Promise<void> {
  const generation = epoch;
  if (!enabled || box.frBox !== 'request' || !owner || !allowed()) return Promise.resolve();
  return ordered(async () => {
    const rows = await recent(owner, Date.now());
    if (generation !== epoch || discardRetained || !allowed()) return;
    for (const row of rows) {
      const seed = hexToBytes(row.seed);
      const secret = ed25519.utils.toMontgomerySecret(seed);
      try {
        const body = open(box, secret);
        if (body) {
          consume(body, { nid: row.nid, key: bytesToHex(ed25519.getPublicKey(seed)), seed });
          return;
        }
      } finally { secret.fill(0); seed.fill(0); }
    }
  });
}
