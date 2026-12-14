/**
 * QA 2026-12-01 follow-up: taps that call the global `router` (Chats rows, Settings sections, ...) did nothing after
 * Android recreated the activity (system font size, display size or bold-text change).
 *
 * Cause (seen on device): expo-router keeps ONE global `navigationRef` and ONE global `router` object. On recreation
 * React Native mounts the new root first and unmounts the old root about 30 ms later. The old navigation container's
 * cleanup then sets the shared ref to null and puts the "unavailable before the first render" stubs back into the
 * shared router, although the new container is the one on screen. Every later `router.push` throws inside an async
 * press handler, so nothing happens and nothing is logged.
 *
 * Repair: from inside the live tree, when the shared ref is null, point it back at this tree's container and copy
 * this tree's router actions (from `useRouter()`, bound to the same routing queue) into the shared router.
 * It only acts while the ref is null, so an old tree can never take the ref back from a newer one.
 */
export interface SharedContainerRef<T> {
  current: T | null;
}

export function healImperativeRouter<T>(
  sharedRef: SharedContainerRef<T>,
  sharedRouter: object,
  liveRouter: object,
  liveContainer: T | null | undefined,
): boolean {
  if (liveContainer == null || sharedRef.current != null) return false;
  sharedRef.current = liveContainer;
  Object.assign(sharedRouter, liveRouter);
  return true;
}
