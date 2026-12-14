import * as rendezvous from './friendRendezvous';
/** Optional rollout. Keys identify one anonymous presence session and rotate with its Nearby id. */
import * as Crypto from 'expo-crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { profileIdentity } from '@/engines/ProfileIdentity';

export const enabled = process.env.EXPO_PUBLIC_SMARTPATH_REQUEST_RECEIPTS === '1';
const KEY = /^[0-9a-f]{64}$/;
const SIG = /^[0-9a-f]{128}$/;
const NONCE = /^[0-9a-f]{32}$/;
const peers = new Map<number, { key: string; at: number; conflict: boolean; privateBox: boolean }>();
let local: { nid: number; seed: Uint8Array; key: string } | undefined;

export function resetReceiptSession(): void {
  local?.seed.fill(0);
  local = undefined;
  peers.clear();
  rendezvous.withdraw();
}

export function ownReceiptKey(nid: number): string | undefined {
  if (!enabled) return;
  if (local?.nid !== nid) {
    local?.seed.fill(0);
    const seed = Crypto.getRandomBytes(32);
    local = { nid, seed, key: bytesToHex(ed25519.getPublicKey(seed)) };
  }
  return local.key;
}

export async function beaconKeys(nid: number, now: number, allowed: () => boolean): Promise<{ rk?: string; rb?: 1 }> {
  const rk = ownReceiptKey(nid);
  if (!rk || !local) return {};
  if (!rendezvous.enabled) return { rk };
  const endpoint = local;
  try { await profileIdentity.ensure(); } catch { return {}; }
  if (!allowed() || local !== endpoint) return {};
  const stored = await rendezvous.retain(endpoint, profileIdentity.userId() ?? '', now, allowed);
  return stored && local === endpoint && allowed() ? { rk, rb: 1 } : {};
}

export function privatePeer(nid: number, now: number): boolean {
  return rendezvous.enabled && !!receiptKey(nid, now) && peers.get(nid)?.privateBox === true;
}

export function noteReceiptKey(nid: number, key: unknown, now: number, rb?: unknown): boolean {
  if (!enabled || typeof key !== 'string' || !KEY.test(key)) return false;
  const old = peers.get(nid);
  const conflict = !!old && now - old.at < 95000 && (old.conflict || old.key !== key);
  peers.delete(nid);
  peers.set(nid, { key, at: now, conflict, privateBox: rb === 1 || (old?.key === key && old.privateBox) });
  if (peers.size > 200) peers.delete(peers.keys().next().value!);
  return rendezvous.enabled && rb === 1 && (!old || now - old.at >= 95000);
}

export function conflictingKey(nid: number, now: number): boolean {
  const peer = peers.get(nid);
  return !!peer?.conflict && now >= peer.at && now - peer.at < 95000;
}

export function receiptKey(nid: number, now: number): string | undefined {
  const peer = peers.get(nid);
  return peer && !peer.conflict && now >= peer.at && now - peer.at < 95000 ? peer.key : undefined;
}

export function receiptKeyObservedAt(nid: number, key: string, now: number): number | undefined {
  return receiptKey(nid,now) === key ? peers.get(nid)?.at : undefined;
}

export interface RequestProof { key: string; sig: string; privateBox?: true }
export interface RetryRequest {
  owner: string;
  pkt: string;
  proof: RequestProof;
  attempts: number;
  zeroHandoffs?: number;
  lastAt: number;
  nextAt: number;
  receivedAt?: number;
  /** At most one early encrypted retry across process restarts. */
  earlyWake?: true;
}

function domain(stage: string, q: string, value: string): string {
  return 'smartpath-friend-2|' + stage + '|' + q + '|' + value;
}
function requestText(q: string, key: string, pkt: string, privateBox?: boolean): string {
  return domain(privateBox ? 'private-request' : 'request', q, key + '|' + bytesToHex(sha256(utf8ToBytes(pkt))));
}

export function signRequest(q: string, key: string, pkt: string, privateBox = false): RequestProof | null {
  const sig = profileIdentity.signDetached(requestText(q, key, pkt, privateBox));
  return sig ? { key, sig, ...(privateBox ? { privateBox: true as const } : {}) } : null;
}
export function verifyRequest(value: unknown, nid: number, q: string, pkt: string, senderKey: string, opened?: rendezvous.Endpoint): boolean {
  if (!enabled || !value || typeof value !== 'object' || !NONCE.test(q)) return false;
  const { key, sig, privateBox } = value as Partial<RequestProof>;
  const endpoint = opened ?? local;
  return (privateBox === true) === !!opened && endpoint?.nid === nid && key === endpoint.key && typeof sig === 'string' && SIG.test(sig)
    && profileIdentity.verifyDetached(requestText(q, key, pkt, privateBox), sig, senderKey);
}

export function endpointSignature(stage: 'stored' | 'stored-nearby-v1' | 'accept-key', q: string, value: string, endpoint = local): string {
  if (!endpoint) throw new Error('Missing local receipt key');
  return bytesToHex(ed25519.sign(utf8ToBytes(domain(stage, q, value)), endpoint.seed));
}
export function endpointVerified(key: string, stage: 'stored' | 'stored-nearby-v1' | 'accept-key', q: string, value: string, sig: unknown): boolean {
  if (!enabled || typeof sig !== 'string' || !SIG.test(sig)) return false;
  try { return ed25519.verify(sig, utf8ToBytes(domain(stage, q, value)), key); }
  catch { return false; }
}
