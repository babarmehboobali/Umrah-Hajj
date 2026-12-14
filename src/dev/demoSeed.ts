/**
 * v11.4.1 — store-screenshot demo seed. STRICTLY off in production and in the user's test APK:
 * it only runs when the app is built with EXPO_PUBLIC_UMRAH_DEMO=1 (a dedicated screenshots build).
 * When that flag is unset, DEMO_ENABLED is inlined to false at build time and this module is a no-op,
 * so nothing it does can ever reach a normal release or the OnePlus test build.
 *
 * What it does (screenshots only):
 *   1. Hides ads via the existing paid-ad-free suppression, so store shots have no AdMob frame.
 *   2. Seeds one realistic incoming BitChat contact request so screen #6 (Requests: accept/decline/block)
 *      can be captured without a second phone.
 * It never seeds fake mesh groups or messages (those come from the real engine on the emulator) and it
 * is wrapped so a seed error can never break app startup.
 */
import { setPaidAdFree } from '@/ads/adsGate';
import { useForeignContactsStore } from '@/interop/contacts/foreignContacts';

export const DEMO_ENABLED: boolean = process.env.EXPO_PUBLIC_UMRAH_DEMO === '1';

export function maybeSeedDemo(): void {
  if (!DEMO_ENABLED) return;
  try {
    setPaidAdFree(true); // clean screenshots, no ad frame
    const store = useForeignContactsStore.getState();
    const hasAny = store.contacts && Object.keys(store.contacts).length > 0;
    if (!hasAny) {
      const now = Date.now();
      store.ingest(
        {
          network: 'bitchat',
          senderId: 'a1b2c3d4e5f60718',
          displayName: 'anon6987',
          text: 'Assalamu alaikum — anyone near Marwa? Lost my group.',
          timestampMs: now - 90_000,
          verified: true,
          label: 'via BitChat',
        },
        now - 90_000,
      );
    }
  } catch {
    /* demo seed is best-effort; never break startup */
  }
}
