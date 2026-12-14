/**
 * v9: Makkah + Madinah vector maps ship INSIDE the app (Protomaps basemap v4 extracts, z0–15,
 * © OpenStreetMap contributors, ODbL). On first use the bundled .pmtiles are copied to the app's
 * documents folder and MapLibre reads them with the pmtiles://file:// protocol, fully offline.
 */
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';

export type MapCity = 'Makkah' | 'Madinah';

/* eslint-disable @typescript-eslint/no-var-requires */
const MAP_ASSETS: Record<MapCity, { module: number; file: string; center: [number, number]; bytes: number; md5: string }> = {
  Makkah: { module: require('../../assets/maps/makkah_haram_z15.pmtiles'), file: 'makkah_haram_z15_v1.pmtiles', center: [39.8262, 21.4225], bytes: 2255782, md5: 'f8bbb3e73a7c8ed65e5f881d041cd3c3' },
  Madinah: { module: require('../../assets/maps/madinah_nabawi_z15.pmtiles'), file: 'madinah_nabawi_z15_v1.pmtiles', center: [39.6112, 24.4672], bytes: 1951893, md5: '1993c384f9e08e01445442f50ce1b081' },
};
/* eslint-enable @typescript-eslint/no-var-requires */

export function mapCenter(city: MapCity): [number, number] {
  return MAP_ASSETS[city].center;
}

const preparing = new Map<MapCity, Promise<string | null>>();

/** Check local-copy integrity; MD5 is a corruption check, not a trust or signature boundary. */
async function isUsableCopy(uri: string, city: MapCity): Promise<boolean> {
  const info = await FileSystem.getInfoAsync(uri, { md5: true });
  const expected = MAP_ASSETS[city];
  return info.exists && !info.isDirectory && info.size === expected.bytes && info.md5 === expected.md5;
}

async function prepareCityPmtiles(city: MapCity): Promise<string | null> {
  // A relative path is not a usable MapLibre file:// source.
  if (!FileSystem.documentDirectory?.startsWith('file://')) return null;
  const dir = `${FileSystem.documentDirectory}maps/`;
  const dest = `${dir}${MAP_ASSETS[city].file}`;
  const temporary = `${dest}.tmp`;
  try {
    // Recheck even in the same session: files may be removed or a previous copy interrupted.
    if (await isUsableCopy(dest, city)) return dest;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const asset = Asset.fromModule(MAP_ASSETS[city].module);
    await asset.downloadAsync();
    if (!asset.localUri) return null;
    await FileSystem.deleteAsync(temporary, { idempotent: true });
    await FileSystem.copyAsync({ from: asset.localUri, to: temporary });
    if (!(await isUsableCopy(temporary, city))) throw new Error('Bundled map copy failed its integrity check');
    // Do not publish an incomplete copy at the final map URI.
    await FileSystem.deleteAsync(dest, { idempotent: true });
    await FileSystem.moveAsync({ from: temporary, to: dest });
    return dest;
  } catch (err) {
    console.warn('[maps] could not prepare offline map', err);
    return null;
  } finally {
    await FileSystem.deleteAsync(temporary, { idempotent: true }).catch(() => undefined);
  }
}

/** Returns a checked file:// URI, repairing an interrupted or stale local copy from the bundled asset. */
export function ensureCityPmtiles(city: MapCity): Promise<string | null> {
  const pending = preparing.get(city);
  if (pending) return pending;
  const task = prepareCityPmtiles(city).finally(() => preparing.delete(city));
  preparing.set(city, task);
  return task;
}

/** Dark/gold style for the Protomaps v4 schema. No text labels (glyph fonts are not bundled). */
export function buildOfflineStyle(pmtilesFileUri: string): Record<string, unknown> {
  const src = 'basemap';
  return {
    version: 8,
    name: 'Umrah offline dark-gold',
    sources: {
      [src]: {
        type: 'vector',
        url: `pmtiles://${pmtilesFileUri}`,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#0F1A16' } },
      { id: 'earth', type: 'fill', source: src, 'source-layer': 'earth', paint: { 'fill-color': '#0A1B23' } },
      { id: 'landuse', type: 'fill', source: src, 'source-layer': 'landuse', paint: { 'fill-color': '#0D2430', 'fill-opacity': 0.8 } },
      { id: 'water', type: 'fill', source: src, 'source-layer': 'water', paint: { 'fill-color': '#0B3A4A' } },
      { id: 'roads-minor', type: 'line', source: src, 'source-layer': 'roads', filter: ['in', ['get', 'kind'], ['literal', ['minor_road', 'path', 'other']]], paint: { 'line-color': '#1E3E4C', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.5, 16, 2] } },
      { id: 'roads-major', type: 'line', source: src, 'source-layer': 'roads', filter: ['in', ['get', 'kind'], ['literal', ['highway', 'major_road']]], paint: { 'line-color': '#2F5E70', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 16, 5] } },
      { id: 'buildings', type: 'fill', source: src, 'source-layer': 'buildings', paint: { 'fill-color': '#142E3A', 'fill-outline-color': '#D9C3A0' } },
      { id: 'pois', type: 'circle', source: src, 'source-layer': 'pois', minzoom: 14, paint: { 'circle-radius': 2.5, 'circle-color': '#D9C3A0', 'circle-opacity': 0.7 } },
    ],
  };
}
