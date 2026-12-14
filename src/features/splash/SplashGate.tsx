/** v11.4.1 (t260u): mounts the Islamic splash and feeds it live SOS state so it never blocks a safety alert. */
import React, { useCallback } from 'react';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { IslamicSplash } from './IslamicSplash';
import { useIslamicSplash } from './useIslamicSplash';

export function SplashGate() {
  const sosPending = useMeshLinkStore((s) => Object.values(s.incomingSos).some((a) => !a.dismissed));
  const lang = useAppStore((s) => s.language);
  const getSos = useCallback(() => useMeshLinkStore.getState()
    ? Object.values(useMeshLinkStore.getState().incomingSos).some((a) => !a.dismissed) : false, []);
  const { visible, hide } = useIslamicSplash(getSos);
  if (!visible || sosPending) return null;
  const strings = t(lang);
  return (
    <IslamicSplash
      title={strings.appName}
      subtitle={strings.splashTagline}
      onDone={hide}
    />
  );
}
