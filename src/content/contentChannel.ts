/**
 * ISL-OD-1 (owner decision 2026-12-08): which religious content this build may show.
 *
 * - 'release': every public or distributable build (the default, including when the flag is missing). Unreviewed
 *   fiqh rulings, machine-translated du'a meanings, unlicensed recitation audio and QuranEnc translations are hidden.
 * - 'internal-review': only when the build was made with HAJJ_CONTENT_CHANNEL=internal-review (app.config.ts puts it
 *   in `extra.contentChannel`). Shows everything, each item labelled AWAITING RELIGIOUS REVIEW, for the reviewer.
 */
export type ContentChannel = 'release' | 'internal-review';

/**
 * The internal review channel as a value, for code outside src/content that must read the full (unfiltered) data
 * before applying a gate. Only this module and the build flag decide which channel a build is in.
 */
export const INTERNAL_REVIEW_CHANNEL: ContentChannel = 'internal-review';

export function resolveContentChannel(raw: unknown): ContentChannel {
  return raw === 'internal-review' ? 'internal-review' : 'release';
}

let cached: ContentChannel | null = null;

export function getContentChannel(): ContentChannel {
  if (cached) return cached;
  let raw: unknown;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-constants');
    const Constants = mod?.default ?? mod;
    raw = Constants?.expoConfig?.extra?.contentChannel;
  } catch {
    raw = undefined;
  }
  cached = resolveContentChannel(raw);
  return cached;
}

export function isReleaseChannel(channel: ContentChannel = getContentChannel()): boolean {
  return channel === 'release';
}
