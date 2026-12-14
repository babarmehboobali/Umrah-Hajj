import { useEffect } from 'react';
import { AppState } from 'react-native';
import { billing } from '@/engines/BillingEngine';
import { setPaidAdFree } from '@/ads/adsGate';
import { useVaultStore } from '@/store/useVaultStore';
import { tierRemovesAds } from './entitlements';

/**
 * Keeps the cached entitlement in sync with the store: restore on launch and on resume,
 * grant on a PURCHASED event, and mirror "paid pass owned" into the ads gate.
 * Offline: keeps the last cached tier (a pilgrim in the Haram has no network).
 */
export function useBillingSync(): void {
  const entitlement = useVaultStore((s) => s.entitlement);

  useEffect(() => {
    setPaidAdFree(tierRemovesAds(entitlement));
  }, [entitlement]);

  useEffect(() => {
    const unsub = billing.subscribe((e) => {
      if (e.tier) useVaultStore.getState().setEntitlement(e.tier);
    });
    const sync = async () => {
      const tier = await billing.restore();
      if (tier !== null) useVaultStore.getState().setEntitlement(tier);
    };
    void sync();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void sync();
    });
    return () => {
      unsub();
      sub.remove();
      void billing.disconnect();
    };
  }, []);
}
