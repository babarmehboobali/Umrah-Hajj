/**
 * Stage 1 round 2 (H4 cold start): the "Join this group?" confirmation for a join link, as a promise.
 *
 * React Native Android shows one Alert at a time; a later Alert replaces an open one. The cold-start path used to raise
 * the join Alert and move straight on to resumeMeshIfArmed(), whose radio prompt ("Turn on Bluetooth") replaced the
 * join confirmation within half a second, so the phone never joined. Callers now await the answer, and
 * promptForRadios() checks isJoinConfirmOpen() so no radio prompt can replace this dialog.
 *
 * Stage 1 round 3 (R3-HJ2): the cold-start hold is bounded (JOIN_CONFIRM_MAX_HOLD_MS, as in RoamMesh). An unanswered
 * dialog (app backgrounded) no longer keeps the armed mesh down: the mesh resumes while the dialog stays answerable,
 * and the radio prompt still waits for it. A dialog whose React root went away (Android recreated the Activity and
 * dropped the Alert callback) is released through its AbortSignal, so it cannot block radio prompts for good.
 */
import { Alert } from 'react-native';

export interface JoinConfirmTexts {
  title: string;
  body: string;
  cancel: string;
  join: string;
}

let openCount = 0;

/** Longest the cold-start path holds the mesh back for an unanswered join confirmation. */
export const JOIN_CONFIRM_MAX_HOLD_MS = 180_000;

/** True while a "Join this group?" confirmation is on screen. */
export function isJoinConfirmOpen(): boolean {
  return openCount > 0;
}

/**
 * Resolves true when the user taps Join, false on Cancel or when the dialog is dismissed (back button, outside tap).
 * `signal` belongs to the React root that shows the dialog: when it aborts, the dialog's callbacks are gone with that
 * root, so it resolves false and stops counting as open.
 */
export function confirmJoinLink(texts: JoinConfirmTexts, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  openCount += 1;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const onAbort = () => settle(false);
    const settle = (joined: boolean) => {
      if (settled) return;
      settled = true;
      openCount = Math.max(0, openCount - 1);
      signal?.removeEventListener('abort', onAbort);
      resolve(joined);
    };
    signal?.addEventListener('abort', onAbort);
    Alert.alert(
      texts.title,
      texts.body,
      [
        { text: texts.cancel, style: 'cancel', onPress: () => settle(false) },
        { text: texts.join, onPress: () => settle(true) },
      ],
      { cancelable: true, onDismiss: () => settle(false) },
    );
  });
}

/**
 * Cold start: handle the link that opened the app (waiting for any confirmation it asks for, up to maxHoldMs), then
 * resume the mesh in every case: joined, cancelled, dismissed, still unanswered at the bound, an invalid link or a
 * failing handler. A confirmation still open at the bound stays answerable; the link handler finishes when it is answered.
 */
export async function openInitialLinkThenResume(
  initialUrl: string | null,
  isHandledLink: (url: string) => boolean,
  handleLink: (url: string) => Promise<void>,
  resume: () => Promise<void>,
  maxHoldMs: number = JOIN_CONFIRM_MAX_HOLD_MS,
): Promise<void> {
  try {
    if (initialUrl && isHandledLink(initialUrl)) {
      const handling = handleLink(initialUrl);
      handling.catch(() => {}); // a failure after the bound has nobody left to report to
      let timer: ReturnType<typeof setTimeout> | undefined;
      const bound = new Promise<void>((r) => {
        timer = setTimeout(r, maxHoldMs);
      });
      try {
        await Promise.race([handling, bound]);
      } finally {
        clearTimeout(timer);
      }
    }
  } finally {
    await resume();
  }
}
