/**
 * Applies the Platinum fonts to every <Text> in the app without touching ~60 screens: the default export of
 * react-native's Text module is wrapped once, at startup (imported from the root layout). It is defensive: any failure
 * leaves the stock Text in place (system font), never a crash. Fonts are loaded by loadPlatinumFonts() before the
 * first screen shows (HydrationGate); until then nothing is patched.
 */
import * as React from 'react';
import { StyleSheet } from 'react-native';
import * as Font from 'expo-font';
import { FONT_FILES, resolveFontStyle, type FontTextStyle } from './fonts';
import { useAppStore } from '@/store/useAppStore';
import { uiIsRTL } from '@/i18n/rtlSync';

let loaded = false;
let patched = false;
let inputPatched = false;
let loading: Promise<boolean> | null = null;

export function platinumFontsReady(): boolean {
  return loaded;
}

export function loadPlatinumFonts(): Promise<boolean> {
  if (loaded) return Promise.resolve(true);
  if (!loading) {
    loading = Font.loadAsync(FONT_FILES as unknown as Record<string, number>)
      .then(() => {
        loaded = true;
        installTextPatch();
        installTextInputPatch();
        return true;
      })
      .catch((e) => {
        console.warn('[fonts] platinum fonts failed to load; using system font', e);
        return false;
      });
  }
  return loading;
}

function installTextPatch(): void {
  if (patched) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native/Libraries/Text/Text') as { default: React.ComponentType<Record<string, unknown>> };
    const Original = mod.default;
    if (typeof Original !== 'function') return;
    const Wrapped = function PlatinumText(props: Record<string, unknown>) {
      const rtlScript = uiIsRTL(useAppStore.getState().language);
      const flat = StyleSheet.flatten(props.style as never) as FontTextStyle | undefined;
      const next = resolveFontStyle(flat, rtlScript);
      return React.createElement(Original, next === flat ? props : { ...props, style: next });
    };
    (Wrapped as unknown as { displayName: string }).displayName = 'Text';
    mod.default = Wrapped as never;
    patched = true;
  } catch (e) {
    console.warn('[fonts] Text patch skipped', e);
  }
}

/**
 * Same rule for <TextInput>: typed text, placeholders and the keyboard-facing input use Plus Jakarta Sans / IBM Plex
 * Sans Arabic like the rest of the UI. `ref` is an ordinary prop in React 19, so it passes straight through; the static
 * `State` (blur / focus helpers) is copied. Any failure keeps the stock TextInput.
 */
function installTextInputPatch(): void {
  if (inputPatched) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native/Libraries/Components/TextInput/TextInput') as { default: React.ComponentType<Record<string, unknown>> };
    const Original = mod.default;
    if (typeof Original !== 'function') return;
    const Wrapped = function PlatinumTextInput(props: Record<string, unknown>) {
      const rtlScript = uiIsRTL(useAppStore.getState().language);
      const flat = StyleSheet.flatten(props.style as never) as FontTextStyle | undefined;
      const next = resolveFontStyle(flat, rtlScript);
      return React.createElement(Original, next === flat ? props : { ...props, style: next });
    };
    Object.assign(Wrapped, Original);
    (Wrapped as unknown as { displayName: string }).displayName = 'TextInput';
    mod.default = Wrapped as never;
    inputPatched = true;
  } catch (e) {
    console.warn('[fonts] TextInput patch skipped', e);
  }
}
