import { useEffect, useState } from 'react';
import { subscribeVolunteer, volunteerState } from '@/mesh/relayAccounting/volunteerLedger';

/**
 * B3.4 task D (device defect (d)): whether Stop All volunteer relaying is active, from the vendored ledger, updated
 * when it changes. Screens outside the volunteer card use it to show the relay switches the way the card does (OFF and
 * disabled under Stop All; the saved choices return with Resume).
 */
export function useVolunteerStopped(): boolean {
  const [stopped, setStopped] = useState<boolean>(() => volunteerState()?.stopped === true);
  useEffect(() => {
    const refresh = () => setStopped(volunteerState()?.stopped === true);
    const unsub = subscribeVolunteer(refresh);
    refresh();
    return unsub;
  }, []);
  return stopped;
}
