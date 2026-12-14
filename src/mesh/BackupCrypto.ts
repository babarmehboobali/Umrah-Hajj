/**
 * 11.6.0 password-encrypted backup envelope (pure, no React Native imports so it is unit-testable in Node).
 *
 *   text  = "RMBK1." + base64url(JSON{ v, kdf:'scrypt', N, r, p, salt, nonce, ct })
 *   key   = scrypt(password NFKC, salt(16), N=2^15, r=8, p=1) -> 32 bytes
 *   ct    = ChaCha20-Poly1305(key, nonce(12), aad="roammesh-backup-v1").encrypt(JSON payload)
 *
 * The identity keys (Ed25519 roster signer, X25519 DM key, group keys) only ever appear inside `ct`.
 * A wrong password and a damaged file are indistinguishable (AEAD tag fails) on purpose.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { scryptAsync } from '@noble/hashes/scrypt';

export const BACKUP_PREFIX = 'RMBK1.';
export const BACKUP_MIN_PASSWORD = 12;
const AAD = new TextEncoder().encode('roammesh-backup-v1');
export const SCRYPT_PARAMS = { N: 1 << 15, r: 8, p: 1, dkLen: 32 } as const;

export class BackupError extends Error {
  constructor(public code: 'weak_password' | 'bad_format' | 'bad_password_or_corrupt') {
    super(code);
  }
}

function b64urlEncode(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str: string): Uint8Array {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
const te = new TextEncoder();
const td = new TextDecoder();

export function passwordIsStrongEnough(pw: string): boolean {
  return pw.normalize('NFKC').length >= BACKUP_MIN_PASSWORD;
}

async function deriveKey(pw: string, salt: Uint8Array, N: number, r: number, p: number): Promise<Uint8Array> {
  return scryptAsync(te.encode(pw.normalize('NFKC')), salt, { N, r, p, dkLen: 32, asyncTick: 20 });
}

export async function sealBackup(
  payload: unknown,
  password: string,
  rand: (n: number) => Uint8Array,
  params: { N: number; r: number; p: number } = SCRYPT_PARAMS,
): Promise<string> {
  if (!passwordIsStrongEnough(password)) throw new BackupError('weak_password');
  const salt = rand(16);
  const nonce = rand(12);
  const key = await deriveKey(password, salt, params.N, params.r, params.p);
  const ct = chacha20poly1305(key, nonce, AAD).encrypt(te.encode(JSON.stringify(payload)));
  const env = { v: 1, kdf: 'scrypt', N: params.N, r: params.r, p: params.p, salt: b64urlEncode(salt), nonce: b64urlEncode(nonce), ct: b64urlEncode(ct) };
  return BACKUP_PREFIX + b64urlEncode(te.encode(JSON.stringify(env)));
}

export async function openBackup(text: string, password: string): Promise<unknown> {
  const t = text.trim();
  if (!t.startsWith(BACKUP_PREFIX)) throw new BackupError('bad_format');
  let env: { v?: number; kdf?: string; N?: number; r?: number; p?: number; salt?: string; nonce?: string; ct?: string };
  try {
    env = JSON.parse(td.decode(b64urlDecode(t.slice(BACKUP_PREFIX.length))));
  } catch {
    throw new BackupError('bad_format');
  }
  if (env.v !== 1 || env.kdf !== 'scrypt' || typeof env.salt !== 'string' || typeof env.nonce !== 'string' || typeof env.ct !== 'string') {
    throw new BackupError('bad_format');
  }
  const N = env.N ?? 0;
  const r = env.r ?? 0;
  const p = env.p ?? 0;
  // Refuse absurd parameters from a hostile file (memory/CPU bomb): same or weaker-than-ours only up to 2^16.
  if (!(N >= 1 << 14 && N <= 1 << 16 && (N & (N - 1)) === 0 && r === 8 && p === 1)) throw new BackupError('bad_format');
  try {
    const key = await deriveKey(password, b64urlDecode(env.salt), N, r, p);
    const pt = chacha20poly1305(key, b64urlDecode(env.nonce), AAD).decrypt(b64urlDecode(env.ct));
    return JSON.parse(td.decode(pt));
  } catch {
    throw new BackupError('bad_password_or_corrupt');
  }
}
