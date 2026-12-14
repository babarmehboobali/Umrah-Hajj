/**
 * v11.6.0 Daylight support for colours that were hard-coded as dark-theme literals.
 * ld(dark, light) returns `dark` unchanged on every dark theme (so the default look is byte-identical) and `light`
 * only while the Daylight theme is applied. Call it only from module scope AFTER themeBootstrap has run
 * (index.js imports it first), exactly like PlatinumTheme.colors.
 */
import { ACTIVE_THEME_IS_LIGHT } from './themeBootstrap';

export function ld(dark: string, light: string): string {
  return ACTIVE_THEME_IS_LIGHT ? light : dark;
}
