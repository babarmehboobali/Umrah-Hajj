/** v11.3.0: builds the profile patch from the short onboarding form. Pure; unit-tested. */
import type { PilgrimProfile, PilgrimRole, ProfilePlace } from '@/types';
import { isValidE164, normalizePhone } from '@/engines/PhoneCall';
import { MED_MAX_CHARS } from './memberProfile';
import { HOTEL_FIELD_MAX } from '@/engines/hotelFieldLimits';

export type OnboardingRole = 'pilgrim' | 'leader' | 'family';

export interface OnboardingProfileInput {
  name: string;
  role: OnboardingRole;
  phone: string;
  sharePhone: boolean;
  room: string;
  shareMedical: boolean;
  medicalNote: string;
}

export const DEFAULT_ONBOARDING_PROFILE: OnboardingProfileInput = {
  name: '',
  role: 'pilgrim',
  phone: '',
  sharePhone: false,
  room: '',
  shareMedical: false,
  medicalNote: '',
};

const ROLE_MAP: Record<OnboardingRole, { role: PilgrimProfile['role']; profileRole: PilgrimRole }> = {
  pilgrim: { role: 'member', profileRole: 'pilgrim' },
  leader: { role: 'leader', profileRole: 'group_leader' },
  family: { role: 'member', profileRole: 'family_head' },
};

export const NAME_MAX = 24;
/** Round 2 (A24): the room field and the invite's room cap are one value. */
export const ROOM_MAX = HOTEL_FIELD_MAX.room;

function clean(s: string, max: number): string {
  return (s ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function buildOnboardingProfile(
  input: Partial<OnboardingProfileInput>,
  existing: Pick<PilgrimProfile, 'place'> = {},
  fallbackName = 'Pilgrim',
): Partial<PilgrimProfile> {
  const v = { ...DEFAULT_ONBOARDING_PROFILE, ...input };
  const roles = ROLE_MAP[v.role] ?? ROLE_MAP.pilgrim;
  const phone = normalizePhone(v.phone);
  const validPhone = isValidE164(phone);
  const note = clean(v.medicalNote, MED_MAX_CHARS);
  const patch: Partial<PilgrimProfile> = {
    displayName: clean(v.name, NAME_MAX) || fallbackName,
    role: roles.role,
    profileRole: roles.profileRole,
    phone: validPhone ? phone : undefined,
    sharePhone: validPhone && v.sharePhone === true,
    shareMedical: v.shareMedical === true && note.length > 0,
  };
  if (patch.shareMedical) patch.medicalNotes = note;
  const room = clean(v.room, ROOM_MAX);
  if (room) {
    const base: ProfilePlace = existing.place ?? {
      name: '', nameAr: '', room: '', coord: null, accuracyMeters: null, updatedAtMs: null, shareWithGroup: false,
    };
    patch.place = { ...base, room };
  }
  return patch;
}
