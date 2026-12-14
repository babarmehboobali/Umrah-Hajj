/**
 * B3.2 app start-up for the volunteer ledger: load it from the encrypted store, reconcile it with the consent answer,
 * keep its battery reading current (systemBattery, a short timer), re-apply the engine on every
 * ledger state change (pause / resume / Stop All / consent / day change), tick once a minute so the daily reset is
 * noticed while idle, and flush counters when the app leaves the foreground.
 */
import { AppState } from 'react-native';
import { applyVolunteerSettingsToEngine } from '@/engines/MeshSession';
import { reconcileConnectivityConsent, resolveInteropChoiceRecordFromLedger } from './connectivityConsent';
import { useInteropStore } from '@/interop/useInteropStore';
import { startPowerSaverWatch, startSystemBatteryWatch } from './systemBattery';
import { LEDGER_KV } from '@/mesh/relayAccounting/ledgerKv';
import { flushVolunteerLedgerIfDirty, initVolunteerLedger, subscribeVolunteer, volunteerLedger, type AsyncKv } from '@/mesh/relayAccounting/volunteerLedger';

/**
 * B3.3 (device: counted usage, the SOS reserve included, was lost on a force-stop): counted bytes not yet on disk are
 * written this often (an SOS record is written at once).
 */
export const LEDGER_FLUSH_MS = 5_000;

/**
 * B3.3 (review): the ledger's store passes read and write errors through (LEDGER_KV), so an unreadable or unwritable
 * ledger fails closed instead of loading as a fresh blob or reporting a lost write as saved.
 */
export function startVolunteerLedger(kv: AsyncKv = LEDGER_KV): () => void {
  let stopped = false;
  void initVolunteerLedger(kv)
    .then(() => {
      if (stopped) return;
      reconcileConnectivityConsent();
      // Review finding: the interop store may finish loading after the ledger; its choice record is decided then.
      const interop = useInteropStore.persist;
      if (interop && !interop.hasHydrated()) {
        const unsubInterop = interop.onFinishHydration(() => {
          unsubInterop();
          if (!stopped) resolveInteropChoiceRecordFromLedger();
        });
      }
    })
    .catch(() => undefined);
  // B3.3 (device G3): the battery level is read on a short timer, so the 40 % minimum pauses and resumes live.
  const stopBattery = startSystemBatteryWatch();
  // B3.4 PS (owner decision OD-3): Power Saver pauses all volunteer forwarding like the battery minimum.
  const stopPowerSaver = startPowerSaverWatch();
  const unsub = subscribeVolunteer(() => applyVolunteerSettingsToEngine());
  const timer = setInterval(() => volunteerLedger()?.tick(), 60_000);
  const flushTimer = setInterval(() => flushVolunteerLedgerIfDirty(), LEDGER_FLUSH_MS);
  const appSub = AppState.addEventListener('change', (st) => {
    if (st !== 'active') volunteerLedger()?.flush();
  });
  return () => {
    stopped = true;
    unsub();
    stopBattery();
    stopPowerSaver();
    clearInterval(timer);
    clearInterval(flushTimer);
    appSub.remove();
    volunteerLedger()?.flush();
  };
}
