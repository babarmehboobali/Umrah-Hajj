/** v11.2.0 in-app review runtime (expo-store-review) — smart, rare, never on sacred/SOS screens. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';
import { isSacredOrEmergency } from '@/ads/adsGate';
import { PLAY_MARKET_URL, PLAY_WEB_URL, afterDecision, initialReviewState, shouldAskForReview, type PositiveMoment, type ReviewState } from './reviewGate';

const KEY = 'umrah-review-gate-v1';
let cache: ReviewState | null = null;
let busy = false;

async function load(): Promise<ReviewState> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const p = raw ? (JSON.parse(raw) as Partial<ReviewState>) : null;
    const base = initialReviewState(Date.now());
    cache = p && typeof p.installedAtMs === 'number' ? { ...base, ...p } : base;
  } catch {
    cache = initialReviewState(Date.now());
  }
  return cache;
}
async function save(st: ReviewState): Promise<void> {
  cache = st;
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(st));
  } catch {
    /* ignore */
  }
}

type StoreReviewModule = { isAvailableAsync: () => Promise<boolean>; requestReview: () => Promise<void>; storeUrl: () => string | null };
function storeReview(): StoreReviewModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-store-review') as StoreReviewModule;
  } catch {
    return null;
  }
}

/** Call once per cold start. A remembered positive moment is retried a little later on a normal screen. */
export async function noteAppLaunch(): Promise<void> {
  const st = await load();
  await save({ ...st, launches: st.launches + 1 });
  if (st.pending) setTimeout(() => void maybeAskForReview('pending'), 20_000);
}

export async function noteUserFacingError(): Promise<void> {
  const st = await load();
  await save({ ...st, lastErrorMs: Date.now() });
}

export async function noteSuccessfulSession(): Promise<void> {
  const st = await load();
  await save({ ...st, successfulSessions: st.successfulSessions + 1 });
  if (st.successfulSessions + 1 === 3) void maybeAskForReview('session_success');
}

export async function maybeAskForReview(moment: PositiveMoment): Promise<boolean> {
  if (busy) return false;
  busy = true;
  try {
    const st = await load();
    const now = Date.now();
    const d = shouldAskForReview(st, moment, now, isSacredOrEmergency());
    if (!d.ask) {
      await save(afterDecision(st, d, now));
      return false;
    }
    const sr = storeReview();
    if (!sr || !(await sr.isAvailableAsync().catch(() => false))) return false;
    await save(afterDecision(st, d, now)); // count the attempt even if the OS quota hides the sheet
    await sr.requestReview().catch(() => undefined);
    return true;
  } finally {
    busy = false;
  }
}

/** Settings → "Rate the app" (always allowed; opens the store page). */
export async function openStoreListing(): Promise<boolean> {
  const sr = storeReview();
  const url = sr?.storeUrl?.() ?? null;
  const candidates = [url, Platform.OS === 'android' ? PLAY_MARKET_URL : null, PLAY_WEB_URL].filter((u): u is string => !!u);
  for (const u of candidates) {
    try {
      await Linking.openURL(u);
      return true;
    } catch {
      /* try next */
    }
  }
  return false;
}
