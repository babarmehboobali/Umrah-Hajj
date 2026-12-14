import { useCallback, useEffect, useState } from 'react';
import { formatRemaining, getAdFreeState, subscribeAdFree, type AdFreeState } from '../ads/adFreeStorage';

const EMPTY: AdFreeState = { until: 0, remainingMs: 0, isActive: false };

export function useAdFree(tickMs = 30_000) {
  const [state, setState] = useState<AdFreeState>(EMPTY);
  const [known, setKnown] = useState(false);
  const refresh = useCallback(async () => {
    setState(await getAdFreeState());
    setKnown(true);
  }, []);
  useEffect(() => {
    let alive = true;
    void getAdFreeState().then((s) => {
      if (alive) {
        setState(s);
        setKnown(true);
      }
    });
    const unsub = subscribeAdFree((s) => {
      setState(s);
      setKnown(true);
    });
    const id = setInterval(() => void refresh(), tickMs);
    return () => {
      alive = false;
      unsub();
      clearInterval(id);
    };
  }, [tickMs, refresh]);
  return { ...state, known, refresh, label: formatRemaining(state.remainingMs) };
}
