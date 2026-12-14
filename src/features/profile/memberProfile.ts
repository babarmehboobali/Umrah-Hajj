/**
 * v11.2.0 member profile — PURE helpers (unit-tested).
 * Privacy: the medical note travels only when the member switched "share medical note" on, and only inside
 * the encrypted group hello; '' tells peers to forget it.
 */
import type { PilgrimProfile } from '@/types';

export const MED_MAX_CHARS = 120;

export function helloMedicalField(p: Pick<PilgrimProfile, 'shareMedical' | 'bloodType' | 'medicalNotes'> | null | undefined): string {
  if (!p?.shareMedical) return '';
  const parts = [p.bloodType?.trim() ? p.bloodType.trim().slice(0, 4) : '', p.medicalNotes?.trim() ?? ''].filter(Boolean);
  const s = parts.join(' · ').replace(/\s+/g, ' ');
  return s.length > MED_MAX_CHARS ? `${s.slice(0, MED_MAX_CHARS - 1)}…` : s;
}

/**
 * §99 step 3, A1 (U015, same as RoamMesh 226ed99): the free-text `note` of an SOS. Blood type and medical notes are
 * included only when the member switched "share medical note" on; the emergency phone (the contact to call) is always
 * included. undefined = nothing to send. Free text, so wire-compatible.
 */
export function sosNoteFor(p: Pick<PilgrimProfile, 'shareMedical' | 'bloodType' | 'medicalNotes' | 'emergencyPhone'>): string | undefined {
  const medical = p.shareMedical === true;
  return [medical && p.bloodType ? `Blood ${p.bloodType}` : '', medical ? p.medicalNotes : '', p.emergencyPhone ? `Phone ${p.emergencyPhone}` : '']
    .filter(Boolean).join(' • ').slice(0, 160) || undefined;
}

/** undefined = absent/invalid (keep), null = cleared, string = new note. */
export function parseHelloMedical(raw: unknown): string | null | undefined {
  if (raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  const s = raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return s.slice(0, MED_MAX_CHARS);
}

export type LastSeen = { kind: 'now' } | { kind: 'min'; n: number } | { kind: 'hours'; n: number } | { kind: 'never' };

export function lastSeen(lastHeardMs: number | null | undefined, now: number): LastSeen {
  if (!lastHeardMs || lastHeardMs <= 0) return { kind: 'never' };
  const d = Math.max(0, now - lastHeardMs);
  if (d < 60_000) return { kind: 'now' };
  if (d < 60 * 60_000) return { kind: 'min', n: Math.floor(d / 60_000) };
  return { kind: 'hours', n: Math.floor(d / 3_600_000) };
}

export function formatDistance(m: number | null | undefined): string | null {
  if (m === null || m === undefined || !Number.isFinite(m) || m < 0) return null;
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m)} m`;
}

/** Arrow rotation on screen: where the member is relative to where the phone points. */
export function relativeBearing(bearingDeg: number, headingDeg: number): number {
  return Math.round((((bearingDeg - headingDeg) % 360) + 360) % 360);
}

export type ProfileRole = 'leader' | 'elderly' | 'member';
export function resolveRole(memberId: number, admins: number[] | undefined, helloRole?: string): ProfileRole {
  if ((admins ?? []).includes(memberId) || helloRole === 'leader') return 'leader';
  if (helloRole === 'elderly') return 'elderly';
  return 'member';
}
