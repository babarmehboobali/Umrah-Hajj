/**
 * v11.3.0: loads the saved theme synchronously BEFORE any screen module creates its StyleSheet
 * (imported from index.js right after the polyfills). A theme change applies on the next app start.
 * v11.6.0: the saved value may also be 'system' (follow the phone's light/dark setting at start-up).
 */
import { Appearance } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { applyThemeColors, DEFAULT_THEME_ID, isLightTheme, resolveThemePref, THEME_STORAGE_KEY, type ThemeId, type ThemePref } from './themes';

let active: ThemeId = DEFAULT_THEME_ID;
let pref: ThemePref = DEFAULT_THEME_ID;
try {
  const raw = Storage.getItemSync(THEME_STORAGE_KEY);
  // t615u: nothing saved yet (fresh install) -> follow the phone (light by default, dark when the phone is dark).
  pref = raw === 'system' || raw == null || raw === '' ? 'system' : resolveThemePref(raw, null);
  let scheme: 'light' | 'dark' | null = null;
  try {
    scheme = Appearance.getColorScheme() ?? null;
  } catch {
    scheme = null;
  }
  active = resolveThemePref(pref, scheme);
} catch {
  active = DEFAULT_THEME_ID;
  pref = DEFAULT_THEME_ID;
}
applyThemeColors(active);

export const ACTIVE_THEME_ID: ThemeId = active;
/** What the user chose (a palette id or 'system'); ACTIVE_THEME_ID is what is applied right now. */
export const ACTIVE_THEME_PREF: ThemePref = pref;
export const ACTIVE_THEME_IS_LIGHT: boolean = isLightTheme(active);

export function saveThemeForNextLaunch(id: ThemePref): boolean {
  try {
    Storage.setItemSync(THEME_STORAGE_KEY, id);
    return true;
  } catch {
    return false;
  }
}
