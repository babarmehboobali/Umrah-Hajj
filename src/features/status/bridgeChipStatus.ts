/**
 * Stage 1 (honest status): the chats header read "Nearby chat on · No phones connected" while the internet bridge was
 * carrying the group's messages, and showed the very same text when the phone had no internet at all. The chip now
 * adds the bridge's own state whenever this build runs the bridge: on, connecting, or no internet. Builds without the
 * bridge (release: held, "not set up") show exactly what they showed before.
 *
 * Small table, not the 26-locale tables: en complete, ar/ur human-written, every other language falls back to English
 * (same convention as qaPolish1201 / settingsTree140). The words follow the Radio diagnostics line
 * ("Internet bridge: …" / "جسر الإنترنت: …" / "انٹرنیٹ برج: …").
 */
import type { BridgeStatus } from '@/mesh/InternetBridge';
import type { SupportedLanguage } from '@/types';

export type BridgeChipState = 'online' | 'connecting' | 'no_internet';

/** null = say nothing about the bridge (off, not set up in this build, paused, needs upgrade). */
export function bridgeChipState(status: BridgeStatus | null | undefined): BridgeChipState | null {
  if (status === 'online') return 'online';
  if (status === 'connecting') return 'connecting';
  if (status === 'no_internet') return 'no_internet';
  return null;
}

export interface BridgeChipStrings {
  online: string;
  connecting: string;
  noInternet: string;
}

const en: BridgeChipStrings = { online: 'Internet bridge on', connecting: 'Internet bridge connecting…', noInternet: 'No internet' };
const ar: BridgeChipStrings = { online: 'جسر الإنترنت يعمل', connecting: 'جسر الإنترنت: جارٍ الاتصال…', noInternet: 'لا يوجد إنترنت' };
const ur: BridgeChipStrings = { online: 'انٹرنیٹ برج آن ہے', connecting: 'انٹرنیٹ برج: رابطہ ہو رہا ہے…', noInternet: 'انٹرنیٹ نہیں ہے' };

export function bridgeChipStrings(language: SupportedLanguage | string | null | undefined): BridgeChipStrings {
  if (language === 'ar') return ar;
  if (language === 'ur') return ur;
  return en;
}

/** "<nearby label> · <bridge state>", or the nearby label alone when the bridge has nothing to say. */
export function withBridgeState(nearbyLabel: string, status: BridgeStatus | null | undefined, language: SupportedLanguage | string | null | undefined): string {
  const st = bridgeChipState(status);
  if (!st) return nearbyLabel;
  const s = bridgeChipStrings(language);
  return `${nearbyLabel} · ${st === 'online' ? s.online : st === 'connecting' ? s.connecting : s.noInternet}`;
}

/**
 * Stage 1 round 2 (device): the chats mesh pill and the People tab said "Messages send when a phone is nearby" while the
 * internet bridge delivered them. With the bridge online (recently reachable) the line names it; otherwise the given
 * line stays. Same small en/ar/ur table convention as above.
 */
const NO_PHONES_VIA_BRIDGE: Record<'en' | 'ar' | 'ur', string> = {
  en: 'No phones nearby · Messages go over the internet bridge',
  ar: 'لا توجد هواتف قريبة · تُرسل الرسائل عبر جسر الإنترنت',
  ur: 'قریب کوئی فون نہیں · پیغامات انٹرنیٹ برج سے جا رہے ہیں',
};

export function noPhonesNearbyLine(noPhonesLine: string, status: BridgeStatus | null | undefined, language: SupportedLanguage | string | null | undefined): string {
  if (status !== 'online') return noPhonesLine;
  return language === 'ar' ? NO_PHONES_VIA_BRIDGE.ar : language === 'ur' ? NO_PHONES_VIA_BRIDGE.ur : NO_PHONES_VIA_BRIDGE.en;
}
