import { identityRestoreGeneration, identityRestoreRunning } from './IdentityRestoreJournal';
import { profileIdentity } from './ProfileIdentity';
import { privateTransmissionBlocked } from './PrivateTransmissionAuthority';

// Calls never enter a durable queue. Bind each in-memory operation to the loaded key and restore generation.
export function captureOperationOrigin() {
  if (privateTransmissionBlocked() || identityRestoreRunning()) return null;
  const pk = profileIdentity.publicKeyHex();
  return pk ? { pk, generation: identityRestoreGeneration() } : null;
}
export type OperationOrigin = NonNullable<ReturnType<typeof captureOperationOrigin>>;
export function operationOriginCurrent(origin: OperationOrigin): boolean {
  return !identityRestoreRunning() && origin.pk === profileIdentity.publicKeyHex() &&
    origin.generation === identityRestoreGeneration();
}
