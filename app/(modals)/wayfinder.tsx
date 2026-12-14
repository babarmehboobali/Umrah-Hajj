import React from 'react';
import { GuideModalShell } from '@/features/guides/GuideModalShell';
import Screen from '../(tabs)/ziyarah';

export default function WayfinderModal() {
  return (
    <GuideModalShell testID="guide-route-wayfinder">
      <Screen />
    </GuideModalShell>
  );
}
