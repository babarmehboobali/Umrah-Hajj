/**
 * v11.4.1 (user t257u / t260u): a subtle, original girih (8-point-star) tiling used behind headers and
 * empty states to give the app a calm Islamic texture. It is purely decorative:
 *   - pointerEvents="none" so it never intercepts touches,
 *   - very low opacity (default 0.05) so text contrast is unchanged and WCAG-AA is preserved,
 *   - accessible={false} / aria-hidden so screen readers skip it.
 * No copyrighted assets: the star is generated from starPoints() (two overlapping squares, the classic
 * rub el hizb), the same primitive used by GeometricStar.
 */
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Polygon, Line } from 'react-native-svg';
import { starPoints } from './GeometricStar';

export interface GirihBackdropProps {
  /** Logical width/height of the area to tile. */
  width: number;
  height: number;
  /** Stroke colour of the lattice (usually gold or emerald at low alpha). */
  color: string;
  /** Overall opacity. Keep ≤ 0.07 so overlaid text keeps its contrast ratio. */
  opacity?: number;
  /** Distance between star centres. */
  cell?: number;
  style?: StyleProp<ViewStyle>;
}

export function GirihBackdrop({ width, height, color, opacity = 0.05, cell = 56, style }: GirihBackdropProps) {
  const r = cell * 0.46;
  const cols = Math.ceil(width / cell) + 1;
  const rows = Math.ceil(height / cell) + 1;
  const stars: React.ReactNode[] = [];
  let k = 0;
  for (let ry = 0; ry < rows; ry++) {
    for (let cx = 0; cx < cols; cx++) {
      // offset every other row for an interlocking lattice
      const x = cx * cell + (ry % 2 === 0 ? 0 : cell / 2);
      const y = ry * cell;
      stars.push(
        <Polygon key={`s${k++}`} points={starPoints(x, y, r)} fill="none" stroke={color} strokeWidth={1} />,
      );
      // connective struts between neighbours to read as girih rather than loose stars
      stars.push(<Line key={`l${k++}`} x1={x} y1={y} x2={x + cell} y2={y} stroke={color} strokeWidth={0.6} />);
    }
  }
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]} accessible={false} importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height} opacity={opacity} accessible={false}>
        {stars}
      </Svg>
    </View>
  );
}
