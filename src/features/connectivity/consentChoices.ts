/** B3.2: the consent screen's choices (pure). */
import type { ConnectivityChoices } from '@/store/useAppStore';
import type { InteropConsentChoices } from '@/interop/useInteropStore';

export type AllConsentChoices = ConnectivityChoices & InteropConsentChoices;

/** The BitChat tunnel only carries anything with BitChat on, so it follows BitChat. */
export function normalizeChoices(c: AllConsentChoices): AllConsentChoices {
  return { ...c, bitchatTunnel: c.bitchat && c.bitchatTunnel };
}
