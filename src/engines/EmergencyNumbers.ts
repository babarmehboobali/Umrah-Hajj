/**
 * Official emergency numbers by country (ISO 3166-1 alpha-2).
 * Hajj & Umrah: auto-detect from the SIM (when available) then the phone locale.
 * If the country is unknown, default to Saudi Arabia (911 / 997 / 998) because this is a pilgrim app.
 * The user can override the country in Settings.
 */
export interface EmergencyNumber {
  /** First number to dial (digits only). */
  primary: string;
  /** Optional second number (e.g. ambulance). */
  secondary?: string;
  /** Optional third number (e.g. civil defence). */
  tertiary?: string;
}

const EU = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE CH NO IS LI TR RU UA RS BA ME MK AL MD GE AM AZ KZ UZ IN ID NG GH TZ ZA'.split(' ');
const N911 = 'US CA MX PH AR CR PA SV HN DO PR JM JO'.split(' ');
const N999 = 'GB HK MY SG BN AE QA BH KE BD'.split(' ');

const SPECIAL: Record<string, EmergencyNumber> = {
  SA: { primary: '911', secondary: '997', tertiary: '998' },
  AU: { primary: '000' },
  NZ: { primary: '111' },
  PK: { primary: '15', secondary: '1122' },
  EG: { primary: '122', secondary: '123' },
  JP: { primary: '110', secondary: '119' },
  KR: { primary: '112', secondary: '119' },
  CN: { primary: '110', secondary: '120' },
  TW: { primary: '110', secondary: '119' },
  TH: { primary: '191', secondary: '1669' },
  LK: { primary: '119', secondary: '1990' },
  MA: { primary: '19', secondary: '15' },
  DZ: { primary: '17', secondary: '14' },
  TN: { primary: '197', secondary: '190' },
  OM: { primary: '9999' },
  KW: { primary: '112' },
  BR: { primary: '190', secondary: '192' },
  CL: { primary: '133', secondary: '131' },
  CO: { primary: '123' },
};

/** Pilgrim default when the country cannot be detected. */
export const DEFAULT_EMERGENCY_REGION = 'SA';
export const DEFAULT_EMERGENCY_NUMBER: EmergencyNumber = SPECIAL.SA!;

export const COUNTRY_NAMES: Record<string, string> = {
  SA: 'Saudi Arabia', PK: 'Pakistan', US: 'United States', GB: 'United Kingdom', AE: 'United Arab Emirates',
  IN: 'India', EG: 'Egypt', ID: 'Indonesia', MY: 'Malaysia', TR: 'Türkiye', BD: 'Bangladesh',
  CA: 'Canada', AU: 'Australia', NZ: 'New Zealand', FR: 'France', DE: 'Germany', IT: 'Italy',
  ES: 'Spain', NL: 'Netherlands', SE: 'Sweden', NO: 'Norway', CH: 'Switzerland', AT: 'Austria',
  BE: 'Belgium', IE: 'Ireland', PT: 'Portugal', GR: 'Greece', PL: 'Poland', RO: 'Romania',
  HU: 'Hungary', CZ: 'Czechia', SK: 'Slovakia', SI: 'Slovenia', HR: 'Croatia', BG: 'Bulgaria',
  DK: 'Denmark', FI: 'Finland', EE: 'Estonia', LV: 'Latvia', LT: 'Lithuania', LU: 'Luxembourg',
  MT: 'Malta', CY: 'Cyprus', IS: 'Iceland', LI: 'Liechtenstein', UA: 'Ukraine', RS: 'Serbia',
  BA: 'Bosnia and Herzegovina', ME: 'Montenegro', MK: 'North Macedonia', AL: 'Albania',
  MD: 'Moldova', GE: 'Georgia', AM: 'Armenia', AZ: 'Azerbaijan', KZ: 'Kazakhstan', UZ: 'Uzbekistan',
  NG: 'Nigeria', GH: 'Ghana', TZ: 'Tanzania', ZA: 'South Africa', KE: 'Kenya',
  PH: 'Philippines', SG: 'Singapore', HK: 'Hong Kong', BN: 'Brunei', CN: 'China', TW: 'Taiwan',
  JP: 'Japan', KR: 'South Korea', TH: 'Thailand', LK: 'Sri Lanka', QA: 'Qatar', BH: 'Bahrain',
  OM: 'Oman', KW: 'Kuwait', JO: 'Jordan', MA: 'Morocco', DZ: 'Algeria', TN: 'Tunisia',
  MX: 'Mexico', BR: 'Brazil', AR: 'Argentina', CL: 'Chile', CO: 'Colombia', CR: 'Costa Rica',
  PA: 'Panama', SV: 'El Salvador', HN: 'Honduras', DO: 'Dominican Republic', PR: 'Puerto Rico', JM: 'Jamaica',
};

export function emergencyNumberFor(regionCode: string | null | undefined): EmergencyNumber {
  const r = (regionCode ?? '').toUpperCase();
  if (SPECIAL[r]) return SPECIAL[r]!;
  if (N911.includes(r)) return { primary: '911' };
  if (N999.includes(r)) return { primary: '999' };
  if (EU.includes(r)) return { primary: '112' };
  return DEFAULT_EMERGENCY_NUMBER;
}

export function formatEmergencyNumber(n: EmergencyNumber): string {
  return [n.primary, n.secondary, n.tertiary].filter(Boolean).join(' / ');
}

export function dialableNumbers(n: EmergencyNumber): string[] {
  return [n.primary, n.secondary, n.tertiary].filter((x): x is string => !!x);
}

export function countryName(code: string): string {
  const r = code.toUpperCase();
  return COUNTRY_NAMES[r] ?? r;
}

/** All ISO codes we know, Saudi first (pilgrim default), then A–Z by name. */
export function allEmergencyCountries(): Array<{ code: string; name: string; numbers: EmergencyNumber }> {
  const codes = new Set<string>([...Object.keys(SPECIAL), ...N911, ...N999, ...EU, DEFAULT_EMERGENCY_REGION]);
  return [...codes]
    .map((code) => ({ code, name: countryName(code), numbers: emergencyNumberFor(code) }))
    .sort((a, b) => (a.code === 'SA' ? -1 : b.code === 'SA' ? 1 : a.name.localeCompare(b.name)));
}

/** Device region from the OS locale (e.g. "PK" for en-PK). */
export function deviceRegionCode(): string | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loc = require('expo-localization') as { getLocales?: () => Array<{ regionCode?: string | null }> };
    const code = loc.getLocales?.()[0]?.regionCode ?? undefined;
    return code && /^[A-Za-z]{2}$/.test(code) ? code.toUpperCase() : undefined;
  } catch {
    return undefined;
  }
}

/** SIM ISO country (when expo-cellular is present), then locale. */
export async function detectRegionCode(): Promise<string | undefined> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const cel = require('expo-cellular') as { getIsoCountryCodeAsync?: () => Promise<string | null> };
    const sim = await cel.getIsoCountryCodeAsync?.();
    if (sim && /^[A-Za-z]{2}$/.test(sim)) return sim.toUpperCase();
  } catch {
    // Package may be missing in tests; locale still works.
  }
  return deviceRegionCode();
}

export type EmergencyCountryPref = 'auto' | string;

/** Settings 'auto' uses detected region, otherwise the saved ISO code; unknown country -> Saudi Arabia. */
export function resolveEmergencyCountry(
  pref: EmergencyCountryPref | null | undefined,
  detected: string | null | undefined,
): { region: string; source: 'settings' | 'detected' | 'default'; numbers: EmergencyNumber } {
  const saved = (pref ?? 'auto').toUpperCase();
  if (saved && saved !== 'AUTO' && /^[A-Z]{2}$/.test(saved)) {
    return { region: saved, source: 'settings', numbers: emergencyNumberFor(saved) };
  }
  const d = (detected ?? '').toUpperCase();
  if (d && /^[A-Z]{2}$/.test(d)) {
    return { region: d, source: 'detected', numbers: emergencyNumberFor(d) };
  }
  return { region: DEFAULT_EMERGENCY_REGION, source: 'default', numbers: DEFAULT_EMERGENCY_NUMBER };
}
