/**
 * QA 2026-12-01 (Appearance): the theme tiles had a fixed 104 dp width, so the 3-column grid hugged the start edge
 * (about 47 px on the left, 150 px on the right). Tiles now share the measured row width evenly.
 */
export const THEME_TILE_GAP = 12;
export const THEME_TILE_MIN = 96;
export const THEME_TILE_FALLBACK = 104;
export const THEME_GRID_MAX_COLUMNS = 4;

export function themeGridLayout(containerWidth: number, gap = THEME_TILE_GAP, minTile = THEME_TILE_MIN): { columns: number; tileWidth: number } {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return { columns: 3, tileWidth: THEME_TILE_FALLBACK };
  let columns = Math.floor((containerWidth + gap) / (minTile + gap));
  columns = Math.max(1, Math.min(THEME_GRID_MAX_COLUMNS, columns));
  const tileWidth = Math.floor((containerWidth - gap * (columns - 1)) / columns);
  return { columns, tileWidth };
}
