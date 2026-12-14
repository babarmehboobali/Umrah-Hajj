/**
 * v11.2.0 calling (option A): a normal phone call through the phone's own dialer.
 * Numbers are opt-in ("share my number with my group"), validated as E.164 and carried only inside the
 * group-encrypted `hello` frame (field `ph`), so strangers relaying frames never see them.
 */
import { Linking } from 'react-native';
import type { MemberInfo } from '@/mesh/MeshProtocol';

/** Strips spaces/dashes/brackets, converts a leading 00 to +. Returns '' for empty input. */
export function normalizePhone(raw: string | undefined | null): string {
  if (!raw) return '';
  let s = String(raw).trim().replace(/[\s\-().\u00A0]/g, '');
  // Eastern-Arabic / Persian digits → ASCII (users type in their own keyboard).
  s = s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  return s;
}

/** E.164: '+' then 8..15 digits, first digit 1-9. */
export function isValidE164(raw: string | undefined | null): boolean {
  return /^\+[1-9]\d{7,14}$/.test(normalizePhone(raw));
}

/** Value to put in the hello frame: the number when shared and valid, '' to clear a previously shared one. */
export function helloPhoneField(phone: string | undefined, share: boolean | undefined): string {
  if (!share) return '';
  const n = normalizePhone(phone);
  return isValidE164(n) ? n : '';
}

/** Parses an incoming hello `ph` field: valid E.164 → number, '' → explicit clear, anything else → ignore. */
export function parseHelloPhone(raw: unknown): string | undefined | null {
  if (raw === undefined) return undefined; // old phone: field absent, keep what we know
  if (raw === '') return null; // member stopped sharing
  if (typeof raw !== 'string') return undefined;
  const n = normalizePhone(raw);
  return isValidE164(n) ? n : undefined;
}

export function telUrl(phone: string): string {
  return `tel:${normalizePhone(phone)}`;
}

export function memberPhone(m: Pick<MemberInfo, 'phone'> | undefined | null): string | null {
  return m?.phone && isValidE164(m.phone) ? m.phone : null;
}

/** Opens the dialer. Returns false (never throws) when the device cannot place calls. */
export async function callNumber(phone: string): Promise<boolean> {
  if (!isValidE164(phone)) return false;
  const url = telUrl(phone);
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
