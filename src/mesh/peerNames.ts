/** Native Nearby endpoint names. The `#memberId` suffix is parsed natively; the prefix must not be a display name. */

export function relayOnlyPeerName(memberId: number, rnd: () => number = Math.random): string {
  const hex = Math.floor(rnd() * 0xffffffff).toString(16).padStart(8, '0');
  return `r${hex}#${memberId}`;
}

export function opaqueGroupPeerName(memberId: number, rnd: () => number = Math.random): string {
  const hex = Math.floor(rnd() * 0xffffffff).toString(16).padStart(8, '0');
  return `p${hex}#${memberId}`;
}
