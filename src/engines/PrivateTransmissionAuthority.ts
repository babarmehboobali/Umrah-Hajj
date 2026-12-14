import { secureStorageStatus } from '@/store/secureKv';
import { profileIdentity } from './ProfileIdentity';

/** Protected traffic requires open encrypted storage and a resolved profile identity. */
export function privateTransmissionBlocked(): boolean {
  try {
    return secureStorageStatus().mode !== 'encrypted' || profileIdentity.recoveryState() !== null;
  } catch {
    return true;
  }
}
