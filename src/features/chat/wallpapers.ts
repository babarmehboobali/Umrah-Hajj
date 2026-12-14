/** 1.1.3 per-chat wallpapers (local only). Each preset has a Dark and a Daylight variant so bubbles keep contrast. */
export interface Wallpaper {
  id: string;
  dark: { bg: string; dot?: string };
  light: { bg: string; dot?: string };
}

export const WALLPAPERS: readonly Wallpaper[] = [
  { id: 'none', dark: { bg: 'transparent' }, light: { bg: 'transparent' } },
  { id: 'graphite', dark: { bg: '#15181D', dot: '#232830' }, light: { bg: '#ECEEF1', dot: '#DADDE3' } },
  { id: 'titanium', dark: { bg: '#1A1D22' }, light: { bg: '#F2F1EE' } },
  { id: 'teal', dark: { bg: '#0E1F1F', dot: '#153030' }, light: { bg: '#E3F2F0', dot: '#CDE8E4' } },
  { id: 'sand', dark: { bg: '#211C14', dot: '#2E271C' }, light: { bg: '#F6EEDD', dot: '#EBDFC6' } },
  { id: 'indigo', dark: { bg: '#141629', dot: '#1E2140' }, light: { bg: '#E9EAF8', dot: '#D6D8F0' } },
  { id: 'rose', dark: { bg: '#241519', dot: '#331E24' }, light: { bg: '#F9E9EC', dot: '#F0D3D9' } },
  { id: 'forest', dark: { bg: '#121C15', dot: '#1B2A1F' }, light: { bg: '#E6F1E7', dot: '#D0E5D2' } },
];

export function wallpaperFor(id: string | undefined, isLight: boolean): { bg: string; dot?: string } | null {
  if (!id || id === 'none') return null;
  const w = WALLPAPERS.find((x) => x.id === id);
  return w ? (isLight ? w.light : w.dark) : null;
}
