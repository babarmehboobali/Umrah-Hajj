import React from 'react';
import { GuideModalShell } from '@/features/guides/GuideModalShell';
import Screen from '../(tabs)/guide';

export default function FiqhGuideModal() {
  return (
    <GuideModalShell testID="guide-route-fiqh">
      <Screen />
    </GuideModalShell>
  );
}
