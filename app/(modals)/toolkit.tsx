import React from 'react';
import { GuideModalShell } from '@/features/guides/GuideModalShell';
import Screen from '../(tabs)/vault';

export default function ToolkitModal() {
  return (
    <GuideModalShell testID="guide-route-toolkit">
      <Screen />
    </GuideModalShell>
  );
}
