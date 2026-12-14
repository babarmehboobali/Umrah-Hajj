/** Honest floor names: G → Ground, 1F → Floor 1, ROOF → Roof. */
export function floorLabel(
  floor: string,
  s: { floorGround: string; floorN: string; floorRoof: string },
): string {
  if (floor === 'G') return s.floorGround;
  if (floor.toUpperCase() === 'ROOF') return s.floorRoof;
  const n = floor.replace(/F$/i, '');
  if (/^\d+$/.test(n)) return s.floorN.replace('{n}', n);
  return floor;
}
