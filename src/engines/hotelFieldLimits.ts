/**
 * §99 step 3 round 2 (A24 review): ONE table for the hotel / place fields that travel in a group invite. It is the
 * app's own input limit (TextInput maxLength in hotel-template and profile-setup), the clamp applied when text is
 * pasted, stored or encoded, and the invite cap the decoders apply (ZeroTrustSecurity INVITE_LIMITS). The app can
 * therefore never create an invite that a joiner refuses. All values stay within RoamMesh's decoder caps
 * (name 80, hotel 160, room number 40, phone 40). RoamMesh applies its 160 'hotel' cap to every hotel text field
 * (n, c, ar, mad, bus) and refuses the whole invite above it, so the free-text lines are 160 here too (round 2 T2
 * joiner review; it was 200, which RoamMesh joiners refused). Pure, no imports.
 */
import type { HotelAnchor } from '@/types';

/** Group name input (group-create / group-edit maxLength). */
export const GROUP_NAME_MAX = 36;

export const HOTEL_FIELD_MAX = {
  /** Hotel / place name (hotel.name). */
  name: 120,
  /** Arabic address, meeting point, bus point, Madinah hotel (free text lines). RoamMesh refuses above 160. */
  text: 160,
  /** Room number (hotel.roomNumber; also the onboarding room field). */
  room: 32,
  /** Leader phone (hotel.leaderPhone, from the profile emergency phone). */
  phone: 32,
} as const;

/** Cut a string to at most `max` UTF-16 units (what the decoders measure) without splitting a surrogate pair. */
export function clampText(v: string, max: number): string {
  if (typeof v !== 'string') return '';
  if (v.length <= max) return v;
  const cps = Array.from(v).slice(0, max);
  let out = cps.join('');
  while (out.length > max) {
    cps.pop();
    out = cps.join('');
  }
  return out;
}

/** Clamp every text field of a hotel patch to HOTEL_FIELD_MAX (absent fields stay absent). */
export function clampHotelPatch<T extends Partial<HotelAnchor>>(patch: T): T {
  const out: Partial<HotelAnchor> = { ...patch };
  if (typeof out.name === 'string') out.name = clampText(out.name, HOTEL_FIELD_MAX.name);
  if (typeof out.addressArabic === 'string') out.addressArabic = clampText(out.addressArabic, HOTEL_FIELD_MAX.text);
  if (typeof out.roomNumber === 'string') out.roomNumber = clampText(out.roomNumber, HOTEL_FIELD_MAX.room);
  if (typeof out.leaderPhone === 'string') out.leaderPhone = clampText(out.leaderPhone, HOTEL_FIELD_MAX.phone);
  if (typeof out.madinahHotelName === 'string') out.madinahHotelName = clampText(out.madinahHotelName, HOTEL_FIELD_MAX.text);
  if (typeof out.busMeetingPoint === 'string') out.busMeetingPoint = clampText(out.busMeetingPoint, HOTEL_FIELD_MAX.text);
  return out as T;
}
