/**
 * Review t386u / B3.3 item 14: the honest route line in Message info. It names the routes recorded for the message.
 * With none recorded it says 'no phone in range and no internet yet' only while nobody has received the message: a
 * message someone already received or read evidently left the phone (for example over a link that was not counted),
 * so the waiting line would be false and nothing is shown instead.
 */
export interface RouteLineStrings {
  routeMeshLabel: string;
  routeInternetLabel: string;
  infoSentVia: string;
  infoNoRouteYet: string;
}

export function routeLineFor(routes: readonly string[], reachedSomeone: boolean, s: RouteLineStrings): string | null {
  const labels = routes
    .map((r) => (r === 'mesh' ? s.routeMeshLabel : r === 'internet' ? s.routeInternetLabel : null))
    .filter((x): x is string => Boolean(x));
  if (labels.length > 0) return s.infoSentVia.replace('{routes}', labels.join(' • '));
  return reachedSomeone ? null : s.infoNoRouteYet;
}
