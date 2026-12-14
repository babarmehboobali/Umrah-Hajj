/** Android can report the same BLE address in both GATT roles. */
export function bluetoothPeerCount(links?: { gattClient?: string[]; gattServer?: string[] } | null): number {
  const addresses = [...(links?.gattClient ?? []), ...(links?.gattServer ?? [])];
  return new Set(addresses.map(address => address.toUpperCase()).filter(Boolean)).size;
}
