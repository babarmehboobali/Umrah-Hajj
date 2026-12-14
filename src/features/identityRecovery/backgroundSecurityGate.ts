/**
 * A4 r5 (owner authorization 2026-12-07 "final A4 security correction", correction 4; review r4 RoamMesh H1): the
 * background (headless) resume runs without any screen, so neither SecureBootstrapGate nor IdentityRecoveryGate runs
 * there. Its 5 s hydration waits only bound how long it waits for the saved stores; they never authorise anything. The
 * mesh engine, the friend / Nearby channel, identity loading, authenticated discovery and profile advertising start in
 * the background only when the same two gates the screen uses are open:
 *  1. the secure boot check is 'safe' (the protected store opened and every given store hydrated from it), and
 *  2. the identity start-up check is 'ok' (profile identity and private-message key verified and active),
 * and the encrypted store still reads after both (it may have locked meanwhile). Anything else (locked, cannot tell,
 * recovery needed, timeout) keeps the gate closed: nothing is loaded, started or advertised, and the native service
 * watchdog stops the service. The next screen start shows the Retry / recovery screen as usual.
 */
import { checkSecureBoot, type PersistedStoreLike } from '@/features/secureBoot/secureBoot';
import { verifyEncryptedStoreReadable } from '@/engines/ProfileIdentity';
import { checkIdentityStartup } from './identityRecovery';

export async function backgroundSecurityGateOpen(stores: readonly PersistedStoreLike[]): Promise<boolean> {
  try {
    if ((await checkSecureBoot(stores)) !== 'safe') return false;
    if ((await checkIdentityStartup()).kind !== 'ok') return false;
    await verifyEncryptedStoreReadable();
    return true;
  } catch {
    return false;
  }
}
