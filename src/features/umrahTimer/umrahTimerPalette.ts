/**
 * QA 2026-12-01 (Hajj & Umrah tab): the Start Umrah card used a fixed cream surface with a fixed green button, so it
 * stayed cream on every dark palette and green on the gold-accent palettes (Madinah, Kaaba). Its colours now come from
 * the active palette's slots; the roles (surface, ink, muted, accent, line) are unchanged.
 */
import type { ThemeColors } from '@/theme/tokens';

export interface UmrahTimerPalette {
  surface: string;
  ink: string;
  muted: string;
  /** Accent used as text on the card surface (phase name, links). */
  accent: string;
  /** Filled primary buttons and the ink on them. */
  button: string;
  onButton: string;
  /** Secondary (subtle) buttons. */
  subtle: string;
  line: string;
  paused: string;
}

export function umrahTimerPalette(c: ThemeColors): UmrahTimerPalette {
  return {
    surface: c.surface,
    ink: c.textPrimary,
    muted: c.textSecondary,
    accent: c.gold,
    button: c.gold,
    onButton: c.inkOnGold,
    subtle: c.surfaceElevated,
    line: c.border,
    paused: c.amber,
  };
}
