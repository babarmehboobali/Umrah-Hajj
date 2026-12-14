// Existing sealed text works across versions. Round before formatting and never attach hidden coordinates.
export function formatPrivateLocation(lat: number, lng: number, approximate: boolean): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const precision = approximate ? 2 : 5;
  return (approximate ? '📍 ≈ ' : '📍 ') + lat.toFixed(precision) + ', ' + lng.toFixed(precision);
}
