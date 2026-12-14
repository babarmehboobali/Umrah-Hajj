import { ed25519, x25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, decodeBase64Url, encodeBase64Url, hexToBytes } from '@/engines/ProfileIdentity';

export const MAX_INVITE_LENGTH = 1024;
export const INVITE_TTL_MS = 10 * 60_000;
const PREFIX = 'CM3.';
const PUBLIC_KEY = /^[0-9a-f]{64}$/;
const EXCHANGE_KEY = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;
const NONCE = /^[0-9a-f]{32}$/;
const SIGNATURE = /^[0-9a-f]{128}$/;
const encoder = new TextEncoder();

export type InviteClaims = {
  kind: 'offer' | 'accept';
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  key: string;
  exchangeKey: string;
  memberId: number;
  target: string | null;
  parent: string | null;
};

type Sign = (bytes: string) => string | null;
const exchangeProbe = new Uint8Array(32).fill(1);

export function verifyConsentMeshSignature(message: string, signature: string, key: string): boolean {
  if (!PUBLIC_KEY.test(key) || !SIGNATURE.test(signature)) return false;
  try {
    return ed25519.verify(hexToBytes(signature)!, encoder.encode(message), hexToBytes(key)!, { zip215: false });
  } catch {
    return false;
  }
}

function validExchangeKey(key: string): boolean {
  const decoded = decodeBase64Url(key.slice(0, -1).replace(/\+/g, '-').replace(/\//g, '_'));
  if (!decoded || decoded.length !== 32 || (decoded[31]! & 0x80) !== 0) return false;
  try {
    // Reject low-order keys before a contact with unusable encryption can be saved.
    x25519.getSharedSecret(exchangeProbe, decoded);
    return true;
  } catch {
    return false;
  }
}

export function invitationDigest(token: string): string {
  return bytesToHex(sha256(encoder.encode(token)));
}

function fields(c: InviteClaims): unknown[] {
  return [3, c.kind, c.nonce, c.issuedAt, c.expiresAt, c.key, c.exchangeKey, c.memberId, c.target, c.parent];
}

function canonical(fields: unknown[]): string {
  return 'smartpath-consentmesh-invitation-v3\n' + JSON.stringify(fields);
}

function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value);
}

export function signedInvitation(claims: InviteClaims, sign: Sign): string {
  const parts = fields(claims);
  const signature = sign(canonical(parts));
  if (!matches(signature, SIGNATURE)) throw new Error('The account signing key is unavailable.');
  return PREFIX + encodeBase64Url(encoder.encode(JSON.stringify([...parts, signature])));
}

export function verifyInvitation(token: string, now: number): InviteClaims | null {
  if (token.length > MAX_INVITE_LENGTH || !/^CM3\.[A-Za-z0-9_-]+$/.test(token)) return null;
  const encoded = token.slice(PREFIX.length);
  const decoded = decodeBase64Url(encoded);
  if (!decoded || encodeBase64Url(decoded) !== encoded) return null;
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(decoded);
    const parts: unknown = JSON.parse(json);
    if (!Array.isArray(parts) || parts.length !== 11 || JSON.stringify(parts) !== json ||
        encodeBase64Url(encoder.encode(json)) !== encoded) return null;
    const [version, kind, nonce, issuedAt, expiresAt, key, exchangeKey, memberId, target, parent, signature] = parts;
    if (version !== 3 || (kind !== 'offer' && kind !== 'accept') || !matches(nonce, NONCE) ||
        !Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) ||
        issuedAt < 0 || issuedAt > now + 60_000 || expiresAt <= now || expiresAt <= issuedAt ||
        expiresAt - issuedAt > INVITE_TTL_MS || !matches(key, PUBLIC_KEY) ||
        !matches(exchangeKey, EXCHANGE_KEY) || !Number.isInteger(memberId) || memberId < 1 || memberId > 65535 ||
        (target !== null && (!matches(target, PUBLIC_KEY) || target === key)) ||
        (kind === 'offer' ? parent !== null : (target === null || !matches(parent, PUBLIC_KEY))) ||
        !matches(signature, SIGNATURE) || !verifyConsentMeshSignature(canonical(parts.slice(0, -1)), signature, key) ||
        !validExchangeKey(exchangeKey)) return null;
    return { kind, nonce, issuedAt, expiresAt, key, exchangeKey, memberId, target, parent };
  } catch {
    return null;
  }
}

export function matchesOffer(offer: InviteClaims, token: string, response: InviteClaims): boolean {
  return offer.kind === 'offer' && response.kind === 'accept' && response.target === offer.key &&
    response.nonce === offer.nonce && response.parent === invitationDigest(token) &&
    response.expiresAt === offer.expiresAt && response.issuedAt >= offer.issuedAt - 60_000 &&
    (!offer.target || offer.target === response.key);
}

export type InvitationRecord = {
  owner: string;
  offered: string;
  response?: string;
  expiresAt: number;
};
