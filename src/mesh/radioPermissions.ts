/** Denials that affect local discovery/connection on at least one supported Android route. */
export function radioPermissionDenials(denied: readonly string[]): string[] {
  return denied.filter((raw) => {
    const name = raw.replace(/^android\.permission\./i, '').toUpperCase();
    return ['BLUETOOTH_SCAN', 'BLUETOOTH_ADVERTISE', 'BLUETOOTH_CONNECT', 'NEARBY_WIFI_DEVICES',
      'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'].includes(name);
  });
}

/** Recheck only denials already reported by the radio. A failed OS check preserves the diagnostic. */
export async function recheckDenials(denied: readonly string[], granted: (name: string) => Promise<boolean>): Promise<string[]> {
  const values = await Promise.all(denied.map(async (name) => {
    try {
      return name !== 'unknown' && await granted(name) ? null : name;
    } catch {
      return name;
    }
  }));
  return values.filter((name): name is string => name !== null);
}
