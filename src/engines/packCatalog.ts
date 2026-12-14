/**
 * v10.2 Pack Store — PURE logic (unit-tested). Downloadable offline packs are FREE; nothing here is paid.
 * Packs come from https://smartpathapps.com/packs/manifest.json. Until that file is hosted, the store shows the
 * planned catalogue below as "Not yet available" (no fake progress, no fake "installed").
 */
import type { TranslationStrings } from '@/i18n/translations';
import { ed25519 } from '@noble/curves/ed25519';
import { hexToBytes, utf8ToBytes } from '@noble/hashes/utils';

export const PACK_MANIFEST_URL = 'https://smartpathapps.com/packs/manifest.json';

export type PackKind = 'map' | 'stt' | 'translation' | 'audio' | 'guide' | 'ai';

export interface PackEntry {
  id: string;
  kind: PackKind;
  title: string;
  description: string;
  /** what is inside, shown as bullet points */
  contents: string[];
  version: string;
  sizeBytes: number;
  sha256: string;
  url: string;
  license: string;
  minAppVersion?: string;
}

export interface PlannedPackEntry extends Omit<PackEntry, 'sha256' | 'url' | 'version'> {
  estimate: true;
  titleKey: keyof TranslationStrings;
  descriptionKey: keyof TranslationStrings;
  contentKeys: Array<keyof TranslationStrings>;
}

export interface PackManifest {
  schema: 1;
  updated: string;
  packs: PackEntry[];
}

/** Planned catalogue (sizes are estimates) — shown greyed out until the manifest is hosted. Order = pilgrim value. */
export const PLANNED_PACKS: PlannedPackEntry[] = [
  {
    id: 'maps-hijaz-z16',
    kind: 'map',
    title: 'Detailed maps: Makkah, Madinah, Mina, Arafat, Muzdalifah, Jeddah',
    titleKey: 'plannedPackMapsTitle',
    description: 'Street-level offline maps with labels for the whole Hajj route and the Haramain train corridor.',
    descriptionKey: 'plannedPackMapsDesc',
    contents: ['Zoom 0–16 vector tiles', 'Mina camp streets and Jamarat', 'Haramain train stations'],
    contentKeys: ['plannedPackMapsContent1', 'plannedPackMapsContent2', 'plannedPackMapsContent3'],
    sizeBytes: 180e6,
    license: 'OpenStreetMap ODbL • Protomaps',
    estimate: true,
  },
  {
    id: 'stt-ar-en-ur',
    kind: 'stt',
    title: 'Offline voice-to-text (Arabic, English, Urdu)',
    titleKey: 'plannedPackSttTitle',
    description: 'Captions for voice messages on phones without a built-in offline speech pack.',
    descriptionKey: 'plannedPackSttDesc',
    contents: ['Vosk small models: ar, en, ur (≈50 MB each)'],
    contentKeys: ['plannedPackSttContent1'],
    sizeBytes: 150e6,
    license: 'Apache-2.0 (Vosk)',
    estimate: true,
  },
  {
    id: 'mutawwif-retrieval',
    kind: 'ai',
    title: 'Ask the Mutawwif (offline search)',
    titleKey: 'plannedPackMutawwifTitle',
    description: 'Type a question and get the matching step, du’a and ruling from the app’s sourced guide. Search only — it never invents answers.',
    descriptionKey: 'plannedPackMutawwifDesc',
    contents: ['Sentence-embedding index of the guide', 'Small multilingual embedding model'],
    contentKeys: ['plannedPackMutawwifContent1', 'plannedPackMutawwifContent2'],
    sizeBytes: 120e6,
    license: 'MIT / Apache-2.0 models',
    estimate: true,
  },
  {
    id: 'dua-translations-26',
    kind: 'translation',
    title: 'Du’a meanings in 26 languages',
    titleKey: 'plannedPackDuaTranslationsTitle',
    description: 'Meanings of every du’a in your language, from published translations.',
    descriptionKey: 'plannedPackDuaTranslationsDesc',
    contents: ['Qur’an translations (Tanzil, open licence)', 'Hisn al-Muslim meanings where licensed'],
    contentKeys: ['plannedPackDuaTranslationsContent1', 'plannedPackDuaTranslationsContent2'],
    sizeBytes: 8e6,
    license: 'Tanzil terms / per-translation licence',
    estimate: true,
  },
  {
    id: 'ziyarah-guide',
    kind: 'guide',
    title: 'Ziyarah guide: Makkah & Madinah',
    titleKey: 'plannedPackZiyarahTitle',
    description: 'Historic sites with photos, walking routes and what to recite, all offline.',
    descriptionKey: 'plannedPackZiyarahDesc',
    contents: ['40+ sites with photos', 'Walking routes on the offline map'],
    contentKeys: ['plannedPackZiyarahContent1', 'plannedPackZiyarahContent2'],
    sizeBytes: 60e6,
    license: 'Own text • CC BY-SA photos (Wikimedia)',
    estimate: true,
  },
  {
    id: 'dua-audio-ar',
    kind: 'audio',
    title: 'Du’a recitation audio (Arabic)',
    titleKey: 'plannedPackDuaAudioTitle',
    description: 'Arabic recitation for every du’a in the Du’as screen.',
    descriptionKey: 'plannedPackDuaAudioDesc',
    contents: ['26 recitations, 32 kbps Opus'],
    contentKeys: ['plannedPackDuaAudioContent1'],
    sizeBytes: 25e6,
    license: 'Needs reciter permission',
    estimate: true,
  },
];

export function getLocalizedPlannedPack(
  pack: PlannedPackEntry,
  strings: TranslationStrings
): { title: string; description: string; contents: string[] } {
  return {
    title: strings[pack.titleKey] ?? pack.title,
    description: strings[pack.descriptionKey] ?? pack.description,
    contents: pack.contentKeys.map((k, idx) => strings[k] ?? pack.contents[idx] ?? ''),
  };
}

export function isPackEntry(x: unknown): x is PackEntry {
  const p = x as PackEntry;
  return (
    !!p && typeof p.id === 'string' && /^[a-z0-9][a-z0-9-]{1,60}$/.test(p.id) && typeof p.title === 'string' &&
    validPackVersion(p.version) && (p.minAppVersion === undefined || validPackVersion(p.minAppVersion)) &&
    Number.isSafeInteger(p.sizeBytes) && p.sizeBytes > 0 && p.sizeBytes < 2e9 &&
    typeof p.sha256 === 'string' && /^[0-9a-f]{64}$/.test(p.sha256) && typeof p.url === 'string' && p.url.startsWith('https://') &&
    ['map', 'stt', 'translation', 'audio', 'guide', 'ai'].includes(p.kind) &&
    typeof p.description === 'string' && Array.isArray(p.contents) && p.contents.every((item) => typeof item === 'string') &&
    typeof p.license === 'string'
  );
}

function validPackVersion(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,6}(?:\.\d{1,6}){0,3}$/.test(value);
}

/** Parses a verified manifest body. Drops malformed and duplicate pack entries. */
export function parseManifest(raw: unknown): PackManifest | null {
  const m = raw as PackManifest;
  if (!m || m.schema !== 1 || !Array.isArray(m.packs)) return null;
  const entries = m.packs.filter(isPackEntry);
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.id, (counts.get(entry.id) ?? 0) + 1);
  return { schema: 1, updated: String(m.updated ?? ''), packs: entries.filter((entry) => counts.get(entry.id) === 1) };
}

/** The trusted HTTPS endpoint serves a signed UTF-8 payload and a detached Ed25519 signature in hex. */
export function verifyPackManifest(envelope: unknown, trustedKey: string, appVersion: string): PackManifest | null {
  const signed = envelope as { payload?: unknown; signature?: unknown } | null;
  if (!/^[0-9a-f]{64}$/.test(trustedKey) || !validPackVersion(appVersion) ||
      typeof signed?.payload !== 'string' || signed.payload.length > 131_072 ||
      typeof signed.signature !== 'string' || !/^[0-9a-f]{128}$/.test(signed.signature)) return null;
  try {
    if (!ed25519.verify(hexToBytes(signed.signature), utf8ToBytes(signed.payload), hexToBytes(trustedKey))) return null;
    const manifest = parseManifest(JSON.parse(signed.payload));
    if (!manifest) return null;
    return { ...manifest, packs: manifest.packs.filter((pack) => !pack.minAppVersion || !isOlder(appVersion, pack.minAppVersion)) };
  } catch {
    return null;
  }
}

export type NetKind = 'wifi' | 'cellular' | 'none' | 'other';

/** Wi-Fi-only rule (default ON): big packs never download over mobile data unless the user turns the rule off. */
export function downloadBlockReason(net: NetKind, wifiOnly: boolean, freeBytes: number | null, sizeBytes: number): string | null {
  if (net === 'none') return 'No internet. Connect to Wi-Fi to download.';
  if (wifiOnly && net !== 'wifi') return 'Wi-Fi only is ON. Connect to Wi-Fi, or turn it off to use mobile data.';
  if (freeBytes !== null && freeBytes < sizeBytes * 1.1 + 50e6) return `Not enough space: need ${formatBytes(sizeBytes * 1.1 + 50e6)} free.`;
  return null;
}

export function getLocalizedBlockReason(
  net: NetKind,
  wifiOnly: boolean,
  freeBytes: number | null,
  sizeBytes: number,
  strings: TranslationStrings
): string | null {
  if (net === 'none') return strings.packBlockNoInternet;
  if (wifiOnly && net !== 'wifi') return strings.packBlockWifiOnly;
  if (freeBytes !== null && freeBytes < sizeBytes * 1.1 + 50e6) {
    return strings.packBlockNotEnoughSpace.replace('{needed}', formatBytes(sizeBytes * 1.1 + 50e6));
  }
  return null;
}

export function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} KB`;
  return `${Math.max(0, Math.round(n))} B`;
}

/** Compares dotted versions: true if `have` is older than `want`. */
export function isOlder(have: string, want: string): boolean {
  const a = have.split('.').map((x) => parseInt(x, 10) || 0);
  const b = want.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return false;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = (() => {
  const a = new Uint8Array(256);
  for (let i = 0; i < B64.length; i++) a[B64.charCodeAt(i)] = i;
  return a;
})();
export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c = (k: number) => (i + k < clean.length ? LOOKUP[clean.charCodeAt(i + k)]! : 0);
    const n = (c(0) << 18) | (c(1) << 12) | (c(2) << 6) | c(3);
    if (o < out.length) out[o++] = (n >> 16) & 0xff;
    if (o < out.length) out[o++] = (n >> 8) & 0xff;
    if (o < out.length) out[o++] = n & 0xff;
  }
  return out;
}
