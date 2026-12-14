import type { MeshGroup } from '@/types';

const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes

/** Generates a 6-character human-readable alphanumeric code (omits 0/O/1/I). */
export function generateInviteCode(seed?: string): string {
  if (seed && seed.length >= 6) {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    let out = '';
    for (let i = 0; i < 6; i++) {
      const idx = Math.abs((hash >>> (i * 5)) ^ (hash >> i)) % INVITE_CODE_ALPHABET.length;
      out += INVITE_CODE_ALPHABET[idx];
    }
    return out;
  }
  let out = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(Math.random() * INVITE_CODE_ALPHABET.length);
    out += INVITE_CODE_ALPHABET[idx];
  }
  return out;
}

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isInviteCodeValid(group: MeshGroup, nowMs = Date.now()): boolean {
  if (!group.inviteCode) return false;
  if (group.inviteCodeExpiresMs && nowMs > group.inviteCodeExpiresMs) return false;
  return true;
}

/**
 * Resolves a 6-character code against known groups stored on this device.
 * Because the app has no backend server, code-only lookup works when the invite payload
 * is already known locally; otherwise the user must scan the QR or paste the full UMRAH1:/deep-link payload.
 */
export function findGroupByInviteCode(
  groups: MeshGroup[],
  rawCode: string,
  nowMs = Date.now()
): { group?: MeshGroup; expired?: boolean } {
  const code = normalizeInviteCode(rawCode);
  if (code.length !== 6) return {};
  for (const g of groups) {
    if (normalizeInviteCode(g.inviteCode ?? '') === code) {
      if (g.inviteCodeExpiresMs && nowMs > g.inviteCodeExpiresMs) {
        return { expired: true };
      }
      return { group: g };
    }
  }
  return {};
}
