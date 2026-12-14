import * as FileSystem from 'expo-file-system/legacy';
import Constants from 'expo-constants';
import { sha256 } from '@noble/hashes/sha2';
import { base64ToBytes } from './packCatalog';
import type { OfflinePack } from '@/types';
import { internalReviewRecitationClaim } from '@/content/reviewText';

/**
 * v9 honesty: everything listed here ships INSIDE the app (no fake downloads).
 * Downloadable packs only appear when extra.packCdnBaseUrl is a real https URL.
 */
export const DEFAULT_PLATINUM_PACKS: OfflinePack[] = [
  { id: 'bundled-map-makkah', title: 'Makkah offline map', subtitle: 'Masjid al-Haram and surrounding streets, zoom 0–15. OpenStreetMap data via Protomaps.', sizeMb: 2.3, version: '2026.11', status: 'installed', progressPct: 100 },
  { id: 'bundled-map-madinah', title: 'Madinah offline map', subtitle: 'Masjid an-Nabawi and surrounding streets, zoom 0–15. OpenStreetMap data via Protomaps.', sizeMb: 2.0, version: '2026.11', status: 'installed', progressPct: 100 },
];

/**
 * ISL fix r5 (CR-R5-1): the recordings pack card names the reciter and the ayat, so it is a recitation claim. Its text is
 * an internal review fixture (REVIEW_RECITATION_CLAIM_STRINGS.en, moved unchanged from here) and the card is listed
 * only when the recordings are actually bundled (recitationRecordingsBundled). A release bundle has neither.
 */
export function includedOfflinePacks(recordingsBundled: boolean): OfflinePack[] {
  if (!recordingsBundled) return DEFAULT_PLATINUM_PACKS;
  const title = internalReviewRecitationClaim('bundledRecitationPackTitle', 'en');
  const subtitle = internalReviewRecitationClaim('bundledRecitationPackSubtitle', 'en');
  if (!title || !subtitle) return DEFAULT_PLATINUM_PACKS;
  return [
    ...DEFAULT_PLATINUM_PACKS,
    { id: 'bundled-quran-recitation', title, subtitle, sizeMb: 0.9, version: '1.0', status: 'installed', progressPct: 100 },
  ];
}

export function isPackCdnConfigured(): boolean {
  const cdnBase = (Constants.expoConfig?.extra?.packCdnBaseUrl as string | undefined) ?? '';
  return cdnBase.startsWith('https://');
}

export async function installOfflinePack(pack: OfflinePack, onProgress: (pct: number) => void): Promise<{ localPath: string; sha256: string }> {
  const dir = `${FileSystem.documentDirectory ?? ''}platinum-packs/`;
  try {
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  } catch {}
  const destPath = `${dir}${pack.id}-v${pack.version}.pak`;
  const cdnBase = (Constants.expoConfig?.extra?.packCdnBaseUrl as string | undefined) ?? '';
  if (cdnBase.startsWith('https://')) {
    const dl = FileSystem.createDownloadResumable(`${cdnBase.replace(/\/$/, '')}/${pack.id}-v${pack.version}.pak`, destPath, {}, (p) => {
      if (p.totalBytesExpectedToWrite > 0) onProgress(Math.min(99, Math.round((p.totalBytesWritten / p.totalBytesExpectedToWrite) * 100)));
    });
    const res = await dl.downloadAsync();
    if (!res?.uri) throw new Error('Pack download failed');
    // v10.2: hash the FILE (v9 hashed the URI string, which verified nothing).
    const sha256 = await sha256File(res.uri);
    onProgress(100);
    return { localPath: res.uri, sha256 };
  }
  throw new Error('Pack downloads are not available in this version.');
}

export async function removeOfflinePack(localPath?: string): Promise<void> {
  if (!localPath) return;
  try { await FileSystem.deleteAsync(localPath, { idempotent: true }); } catch {}
}

/** Streams a local file through SHA-256 in 1 MB slices (works for packs of several hundred MB). */
export async function sha256File(uri: string, onProgress?: (pct: number) => void): Promise<string> {
  const info = await FileSystem.getInfoAsync(uri);
  const size = info.exists && 'size' in info ? (info.size as number) : 0;
  const h = sha256.create();
  const CHUNK = 1024 * 1024 * 3; // multiple of 3 so each base64 slice decodes cleanly
  for (let pos = 0; pos < size; pos += CHUNK) {
    const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position: pos, length: Math.min(CHUNK, size - pos) });
    h.update(base64ToBytes(b64));
    onProgress?.(Math.round((Math.min(pos + CHUNK, size) / size) * 100));
  }
  return Array.from(h.digest(), (b) => b.toString(16).padStart(2, '0')).join('');
}

