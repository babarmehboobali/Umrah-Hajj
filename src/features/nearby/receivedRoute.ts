// Only the local QA view knows this. No added message fields, disk state or traffic logs.
const arrival = new WeakMap<object,string>();
export function lastHopName(transport?:string) {
  switch (transport) {
    case 'nearby': return 'Nearby';
    case 'ble': return 'Bluetooth LE';
    case 'bt_classic': return 'Bluetooth Classic';
    case 'lan_udp': return 'LAN';
    case 'wifi_aware': return 'Wi-Fi Aware';
    case 'wifi_direct': return 'Wi-Fi Direct';
    case 'internet': return 'Internet';
    default: return undefined;
  }
}
export function markArrival(m:object,transport?:string) {
  if (process.env.EXPO_PUBLIC_SMARTPATH_ROUTE_QA !== '1') return;
  const channel = lastHopName(transport);
  if(channel)arrival.set(m,channel);
}
export function arrivedVia(m:object) {return arrival.get(m);}
