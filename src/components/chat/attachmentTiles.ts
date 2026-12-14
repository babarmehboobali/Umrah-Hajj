/**
 * Attachment sheet tiles (UI_FEATURE_REGISTER item 8, Hajj): every tile colour comes from the active Hajj palette
 * (ThemeColors + PlatinumExtras), so the sheet follows all 13 palettes in light and dark instead of fixed hex values.
 * Pure: the sheet passes the live palette in.
 */
import type { ThemeColors } from '@/theme/tokens';
import type { PlatinumExtrasShape } from '@/theme/platinumTokens';

export const ATTACH_TILE_KEYS = ['cam', 'gal', 'loc', 'con', 'doc', 'anydoc', 'vid', 'poll', 'live'] as const;
export type AttachTileKey = (typeof ATTACH_TILE_KEYS)[number];

export function attachTileColor(key: AttachTileKey, c: ThemeColors, x: PlatinumExtrasShape): string {
  switch (key) {
    case 'cam':
      return c.cyan;
    case 'gal':
      return c.emerald;
    case 'loc':
      return c.gold;
    case 'con':
      return x.presenceLinked;
    case 'doc':
      return c.amber;
    case 'anydoc':
      return x.platinum;
    case 'vid':
      return x.dangerText;
    case 'poll':
      return c.goldDim;
    case 'live':
      return x.presenceDirect;
  }
}

export function attachTileTestID(key: AttachTileKey): string {
  return `attach-${key}`;
}
