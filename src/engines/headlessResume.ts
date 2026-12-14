/**
 * Review C05: Android killed the app process while the mesh foreground service was on. Android restarts the sticky
 * service; the service starts this headless JS task, which waits for the saved stores and restarts the SAME mesh engine
 * the app uses (resumeMeshIfArmed: only if the user left the radio on). It never prompts (no Activity). If the engine
 * does not report back in time, the native service removes its "on" notification and stops — no zombie service.
 */
import { isMeshHeadless, p2pMeshController, setMeshHeadless } from './P2PMeshBridge';
import { resumeMeshIfArmed } from './MeshSession';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { backgroundSecurityGateOpen } from '@/features/identityRecovery/backgroundSecurityGate';
import type { PersistedStoreLike } from '@/features/secureBoot/secureBoot';

type Persisted = { persist?: { hasHydrated?: () => boolean; onFinishHydration?: (fn: () => void) => () => void } };

function hydrated(store: Persisted, timeoutMs: number): Promise<void> {
  const api = store.persist;
  if (!api?.hasHydrated || api.hasHydrated()) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    const unsub = api.onFinishHydration?.(() => {
      clearTimeout(timer);
      unsub?.();
      resolve();
    });
  });
}

export default async function umrahMeshResume(): Promise<void> {
  if (p2pMeshController.isRunning()) return; // the app (or an earlier task) already runs the engine
  setMeshHeadless(true);
  try {
    await Promise.all([
      hydrated(useAppStore as unknown as Persisted, 5000),
      hydrated(useMeshStore as unknown as Persisted, 5000),
      hydrated(useMeshLinkStore as unknown as Persisted, 5000),
    ]);
    // A4 r5 (owner authorization 2026-12-07, correction 4): the 5 s waits above only bound the wait; they never authorise
    // identity loading, authenticated discovery or profile advertising. The engine (which loads the private-message key
    // and advertises this phone) resumes only when the secure boot and identity gates are open, exactly as on screen.
    // Closed: nothing is started; the native watchdog stops the service and the next screen start shows Retry/recovery.
    const stores = [useAppStore, useMeshStore, useMeshLinkStore] as unknown as PersistedStoreLike[];
    if (!(await backgroundSecurityGateOpen(stores))) return;
    await resumeMeshIfArmed();
  } catch {
    /* the native watchdog stops the service if the engine did not come up */
  } finally {
    // The UI takes over prompting as soon as an Activity exists again.
    if (isMeshHeadless()) setMeshHeadless(false);
  }
}
