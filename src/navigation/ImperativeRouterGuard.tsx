import { useContext, useEffect } from 'react';
import { AppState } from 'react-native';
import { router, useNavigationContainerRef, useRouter } from 'expo-router';
import { NavigationContainerRefContext } from 'expo-router/react-navigation';
import { healImperativeRouter } from './imperativeRouterHeal';
import { registerRootStateReader } from './openThread';

/** Re-checks a few times because the old root's late unmount may land just before or just after this mounts. */
const RECHECK_MS = [0, 300, 1500];

/**
 * Keeps the global expo-router `router` and navigation ref bound to the navigation container that is on screen after
 * an Android activity recreation (see imperativeRouterHeal.ts). Render it inside the root layout.
 */
export function ImperativeRouterGuard(): null {
  const liveRouter = useRouter();
  const liveContainer = useContext(NavigationContainerRefContext);
  const sharedRef = useNavigationContainerRef();
  useEffect(() => {
    // R3-HJ1: openThread reads the live stack to never open a thread above a modal.
    registerRootStateReader(() => (sharedRef.isReady() ? sharedRef.getRootState() : undefined));
  }, [sharedRef]);
  useEffect(() => {
    const heal = () => {
      healImperativeRouter(sharedRef, router, liveRouter, liveContainer);
    };
    const timers = RECHECK_MS.map((ms) => setTimeout(heal, ms));
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') heal();
    });
    return () => {
      timers.forEach(clearTimeout);
      sub.remove();
    };
  }, [sharedRef, liveRouter, liveContainer]);
  return null;
}
