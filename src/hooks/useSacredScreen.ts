import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { enterSacredScreen } from '../ads/adsGate';

/** Marks the focused screen as sacred (Tawaf/Sa'i, du'a, fiqh, Hajj): no ad of any kind while it is focused. */
export function useSacredScreen(): void {
  useFocusEffect(useCallback(() => enterSacredScreen(), []));
}
