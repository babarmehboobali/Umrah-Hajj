import React from 'react';
import Svg, { Line, Rect } from 'react-native-svg';
import { PlatinumTheme } from '@/theme/platinumTheme';

interface KaabaMarkProps {
  size?: number;
  color?: string;
  accentColor?: string;
}

/** Simple geometric sanctuary cube mark (no official or copyrighted crest). */
export function KaabaMark({
  size = 44,
  color = PlatinumTheme.colors.gold,
  accentColor = PlatinumTheme.colors.goldDim,
}: KaabaMarkProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessible={false} importantForAccessibility="no-hide-descendants">
      <Rect
        x="9"
        y="9"
        width="30"
        height="30"
        rx="4"
        fill={PlatinumTheme.colors.surfaceElevated}
        stroke={color}
        strokeWidth="2.4"
      />
      <Line x1="9" y1="18" x2="39" y2="18" stroke={color} strokeWidth="2.2" />
      <Line x1="16" y1="9" x2="16" y2="39" stroke={accentColor} strokeWidth="1.5" />
    </Svg>
  );
}
