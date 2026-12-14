import { useEffect, useState } from 'react';
import { Magnetometer } from 'expo-sensors';
export function useCompassHeading(): number {
  const [headingDeg, setHeadingDeg] = useState(0);
  useEffect(() => {
    let sub: { remove: () => void } | null = null;
    let sx = 0, sy = 0, init = false;
    try {
      Magnetometer.setUpdateInterval(200);
      sub = Magnetometer.addListener(({ x, y }) => {
        if (!init) { sx = x; sy = y; init = true; } else { sx = 0.25 * x + 0.75 * sx; sy = 0.25 * y + 0.75 * sy; }
        let angle = Math.atan2(sy, sx) * (180 / Math.PI);
        if (angle < 0) angle += 360;
        setHeadingDeg(Math.round(angle));
      });
    } catch {}
    return () => sub?.remove();
  }, []);
  return headingDeg;
}
