/**
 * Mutawwif hotel template text — PURE (unit-tested). The labels stay in English on purpose: the card is a
 * shared, parseable format that every phone can read back with "Fill fields from text".
 */
export interface HotelTemplateFields {
  name: string;
  arabicAddress: string;
  meetingPoint: string;
  busPoint: string;
}

import { HOTEL_FIELD_MAX, clampText } from './hotelFieldLimits';

export function parseHotelTemplateText(raw: string): HotelTemplateFields {
  const result: HotelTemplateFields = {
    name: '',
    arabicAddress: '',
    meetingPoint: '',
    busPoint: '',
  };
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (!val) continue;
    // Round 2 (A24): a pasted agency line is cut to the field's input limit, so the invite stays valid.
    if (key.startsWith('hotel') || key === 'name') result.name = clampText(val, HOTEL_FIELD_MAX.name);
    else if (key.startsWith('arabic') || key === 'address') result.arabicAddress = clampText(val, HOTEL_FIELD_MAX.text);
    else if (key.startsWith('meeting')) result.meetingPoint = clampText(val, HOTEL_FIELD_MAX.text);
    else if (key.startsWith('bus')) result.busPoint = clampText(val, HOTEL_FIELD_MAX.text);
  }
  return result;
}

export function formatHotelTemplateText(fields: HotelTemplateFields): string {
  return [
    `Hotel: ${fields.name.trim()}`,
    `Arabic Address: ${fields.arabicAddress.trim()}`,
    `Meeting Point: ${fields.meetingPoint.trim()}`,
    `Bus Point: ${fields.busPoint.trim()}`,
  ].join('\n');
}

