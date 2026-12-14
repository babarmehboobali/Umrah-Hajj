import AsyncStorage from '@react-native-async-storage/async-storage';
import { remainingAdFreeMs, stackAdFreeUntil } from './adPolicy';

const KEY_UNTIL = '@umrah/ad_free_until';
const KEY_SEEN = '@umrah/ad_free_last_seen';

export type AdFreeState = { until: number; remainingMs: number; isActive: boolean };

const listeners = new Set<(s: AdFreeState) => void>();
let cachedUntil: number | null = null;
let lastSeen = 0;

async function load(): Promise<void> {
  if (cachedUntil !== null) return;
  try {
    const [u, s] = await Promise.all([AsyncStorage.getItem(KEY_UNTIL), AsyncStorage.getItem(KEY_SEEN)]);
    const nu = u ? Number(u) : 0;
    const ns = s ? Number(s) : 0;
    cachedUntil = Number.isFinite(nu) ? nu : 0;
    lastSeen = Number.isFinite(ns) ? ns : 0;
  } catch {
    cachedUntil = 0;
  }
}

function toState(now: number): AdFreeState {
  const until = cachedUntil ?? 0;
  const remainingMs = remainingAdFreeMs(until, now, lastSeen);
  return { until, remainingMs, isActive: remainingMs > 0 };
}

function touch(now: number): void {
  if (now > lastSeen) {
    lastSeen = now;
    void AsyncStorage.setItem(KEY_SEEN, String(now)).catch(() => undefined);
  }
}

export async function getAdFreeState(now = Date.now()): Promise<AdFreeState> {
  await load();
  const state = toState(now);
  touch(now);
  return state;
}

/** Synchronous check (false until the stored value was read once). */
export function isAdFreeNow(now = Date.now()): boolean {
  return cachedUntil !== null && toState(now).isActive;
}

export function subscribeAdFree(listener: (s: AdFreeState) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** +6 h from a FINISHED rewarded video only (earned-reward callback). Stacks, capped at 24 h. */
export async function grantAdFreeFromReward(now = Date.now()): Promise<AdFreeState> {
  await load();
  const effectiveNow = Math.max(now, lastSeen);
  cachedUntil = stackAdFreeUntil(cachedUntil ?? 0, effectiveNow);
  try {
    await AsyncStorage.setItem(KEY_UNTIL, String(cachedUntil));
  } catch (err) {
    console.warn('[ads] could not persist ad-free time', err);
  }
  touch(now);
  const state = toState(now);
  listeners.forEach((l) => l(state));
  return state;
}

export function formatRemaining(ms: number): string {
  if (ms <= 0) return '0m';
  const totalMin = Math.ceil(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h <= 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function __resetAdFreeCacheForTests(): void {
  cachedUntil = null;
  lastSeen = 0;
  listeners.clear();
}
