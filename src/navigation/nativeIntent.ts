import {isQrEntry} from '@/features/qrConnect/inbox';
/**
 * Stage 1 H4: an umrahoffline://join (group invite) or umrahoffline://msg (shared message) link is handled by the
 * Linking listener in app/_layout.tsx ("Join this group?" / open the message). expo-router ALSO tried to route the
 * link as a path, found no 'join' screen and showed its "Unmatched Route" page, which prints the whole link — including
 * the group key `k=` — under the dialog. This decides what expo-router does with such a link (app/+native-intent.tsx):
 * nothing while the app is open (null: stay on the current screen), the home route on a cold start. The link itself is
 * never rendered, logged or put in a route. Every other link is passed through unchanged.
 */
const LISTENER_LINK_RE = /^(?:umrahoffline:\/\/\/?|\/)?(?:join|msg)(?:[/?#]|$)/i;

/** True for links app/_layout.tsx handles itself (group invite, shared message). */
export function isListenerHandledLink(path: string): boolean {
  return typeof path === 'string' && (isQrEntry(path) || LISTENER_LINK_RE.test(path.trim()));
}

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  try {
    if (!isListenerHandledLink(path)) return path;
  } catch {
    /* fall through: never route an unparsed link */
  }
  return initial ? '/' : null;
}
