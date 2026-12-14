import { radioPermissionDenials } from '@/mesh/radioPermissions';

/**
 * 1.4.0 / 11.9.0: ONE plain-words hint saying what to fix, chosen by fixed rules (no AI, no cloud). PURE.
 * Order = what blocks the most first: Bluetooth off, Location off, permission refused, battery saver, then a friend that
 * is not in range (and a message is waiting), then "ask <name> to open the app".
 */
export type HintId = 'bluetoothOff' | 'locationOff' | 'permission' | 'batterySaver' | 'friendFar' | 'askOpen';
export interface HintInput {
  bluetoothOn?: boolean;
  locationOn?: boolean;
  deniedPermissions?: string[];
  batterySaver?: boolean;
  /** Friend with a message still waiting for delivery, if any. */
  waitingFriend?: string;
  /** Friend who has never been heard on any path, if any. */
  silentFriend?: string;
}
export interface Hint {
  id: HintId;
  name?: string;
  permissions?: string;
}
export function pickHint(i: HintInput): Hint | null {
  if (i.bluetoothOn === false) return { id: 'bluetoothOff' };
  if (i.locationOn === false) return { id: 'locationOff' };
  const radioDenied = radioPermissionDenials(i.deniedPermissions ?? []);
  if (radioDenied.length > 0) return { id: 'permission', permissions: radioDenied.join(', ') };
  if (i.batterySaver) return { id: 'batterySaver' };
  if (i.waitingFriend) return { id: 'friendFar', name: i.waitingFriend };
  if (i.silentFriend) return { id: 'askOpen', name: i.silentFriend };
  return null;
}
export interface HintStrings {
  connStatusWarnBluetooth: string;
  connStatusWarnLocation: string;
  connStatusWarnPermission: string;
  hintBatterySaver: string;
  hintFriendFar: string;
  hintAskOpen: string;
}
export function hintText(h: Hint, s: HintStrings): string {
  switch (h.id) {
    case 'bluetoothOff':
      return s.connStatusWarnBluetooth;
    case 'locationOff':
      return s.connStatusWarnLocation;
    case 'permission':
      return s.connStatusWarnPermission.replace('{permissions}', h.permissions ?? '');
    case 'batterySaver':
      return s.hintBatterySaver;
    case 'friendFar':
      return s.hintFriendFar.replace('{name}', h.name ?? '');
    case 'askOpen':
      return s.hintAskOpen.replace('{name}', h.name ?? '');
  }
}
