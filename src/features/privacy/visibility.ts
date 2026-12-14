/**
 * 1.4.0 / 11.9.0 "Visible to others" (t569u). Pure rules, shared by the radio code, the settings screen and the notice.
 *  - everyone: default; a chosen nickname and presence are announced to people nearby.
 *  - friends : no name and no presence in the public room / nearby lists; friends still reach this phone through their
 *              end-to-end encrypted friend chat (sealed to them), and groups this phone joined see its group name.
 *  - hidden  : like friends, and the "online" flag in group hellos is off too.
 * Independent of carrying/relaying (a hidden phone still passes sealed frames on anonymously while relay is on).
 * SOS never consults this setting: an SOS is always broadcast.
 */
export type Visibility = 'everyone' | 'friends' | 'hidden';
export const VISIBILITY_VALUES: readonly Visibility[] = ['everyone', 'friends', 'hidden'];
export const DEFAULT_VISIBILITY: Visibility = 'everyone';

export function normalizeVisibility(v: unknown): Visibility {
  return v === 'friends' || v === 'hidden' || v === 'everyone' ? v : DEFAULT_VISIBILITY;
}
/** Public "here" pings and the public nickname go out only for everyone. */
export function announcesPresence(v: unknown): boolean {
  return normalizeVisibility(v) === 'everyone';
}
/** The nickname placed on public Nearby packets ('' = anonymous). */
export function publicNickFor(v: unknown, nick: string): string {
  return announcesPresence(v) ? nick : '';
}
/** The "online" flag in hellos to the phone's own groups. */
export function onlineFlagFor(v: unknown, privacyOnline: boolean): boolean {
  return normalizeVisibility(v) !== 'hidden' && privacyOnline;
}
