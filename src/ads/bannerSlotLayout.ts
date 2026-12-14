/**
 * B3.4 RC (owner defect report: a large empty advertisement container on Connections & mesh / Settings): how the slot
 * is laid out. 'none' renders nothing; 'loading' mounts the bare banner so it can load (the library sizes it 0 x 0
 * until an ad arrives) without the frame, the 'Ad' eyebrow or any reserved space; 'shown' draws the framed banner only
 * once an ad has actually loaded with a real size. A failed or empty load is 'none', so an ad slot never takes screen
 * space or pushes settings out of reach without an ad in it. Nothing is hidden: no opacity or off-screen tricks.
 */
export type BannerSlotLayout = 'none' | 'loading' | 'shown';
export function bannerSlotLayout(i: { ready: boolean; known: boolean; adFree: boolean; suppressed: boolean; failed: boolean; loaded: boolean }): BannerSlotLayout {
  if (!i.ready || !i.known || i.adFree || i.suppressed || i.failed) return 'none';
  return i.loaded ? 'shown' : 'loading';
}

