/**
 * v11.4.1 (t260u): decides when the Islamic splash is on screen. Cold start shows it once; a resume from
 * the background after >5 min shows it again. An SOS currently pending suppresses it entirely so nothing
 * ever sits between the user and a safety alert.
 */
import { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { shouldColdStartSplash, shouldResumeSplash } from './splashPolicy';

export function useIslamicSplash(getSosPending: () => boolean): { visible: boolean; hide: () => void } {
  const [visible, setVisible] = useState(() => shouldColdStartSplash(getSosPending()));
  const backgroundedAt = useRef<number | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'background' || next === 'inactive') {
        if (backgroundedAt.current == null) backgroundedAt.current = Date.now();
      } else if (next === 'active') {
        const resume = shouldResumeSplash({
          backgroundedAtMs: backgroundedAt.current,
          now: Date.now(),
          sosPending: getSosPending(),
        });
        backgroundedAt.current = null;
        if (resume) setVisible(true);
      }
    });
    return () => sub.remove();
  }, [getSosPending]);
  // If an SOS arrives while the splash is up, drop the splash immediately.
  useEffect(() => {
    if (visible && getSosPending()) setVisible(false);
  }, [visible, getSosPending]);
  return { visible, hide: () => setVisible(false) };
}
