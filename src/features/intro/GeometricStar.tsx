/** v11.3.0: a single Islamic 8-point star (rub el hizb outline), drawn with react-native-svg. Used sparingly. */
import React from 'react';
import Svg, { Polygon, Circle } from 'react-native-svg';

export function starPoints(cx: number, cy: number, r: number): string {
  // Two overlapping squares rotated 45°: the classic khatim / rub el hizb.
  const pts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI / 8) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.7654; // inner vertex of two overlapping squares (cos 22.5° / cos 45° ratio)
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

export function GeometricStar({ size, color, opacity = 1, strokeWidth = 1.2 }: { size: number; color: string; opacity?: number; strokeWidth?: number }) {
  const c = size / 2;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} opacity={opacity} accessible={false}>
      <Polygon points={starPoints(c, c, c - strokeWidth)} fill="none" stroke={color} strokeWidth={strokeWidth} />
      <Polygon points={starPoints(c, c, (c - strokeWidth) * 0.62)} fill="none" stroke={color} strokeWidth={strokeWidth * 0.8} />
      <Circle cx={c} cy={c} r={(c - strokeWidth) * 0.22} fill="none" stroke={color} strokeWidth={strokeWidth * 0.8} />
    </Svg>
  );
}
