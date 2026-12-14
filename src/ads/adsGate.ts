import { isSuppressed, type AdSuppression } from './adPolicy';

/** Ads may be requested only after UMP consent + SDK init said canRequestAds. */
let adsReady = false;
const readyListeners = new Set<(ready: boolean) => void>();

export function setAdsReady(ready: boolean): void {
  adsReady = ready;
  readyListeners.forEach((l) => l(ready));
}
export function isAdsReady(): boolean {
  return adsReady;
}
export function subscribeAdsReady(l: (ready: boolean) => void): () => void {
  readyListeners.add(l);
  return () => {
    readyListeners.delete(l);
  };
}

/** Live suppression flags (sacred screen, emergency, paid pass). */
const suppression: AdSuppression = { sacredScreen: false, emergency: false, paidAdFree: false };
const suppressionListeners = new Set<(s: boolean) => void>();
let sacredDepth = 0;

function emitSuppression(): void {
  const s = isSuppressed(suppression);
  suppressionListeners.forEach((l) => l(s));
}
/** 11.7.0 (from RoamMesh 1.1.3): last time an SOS / emergency / sacred no-ads screen was opened or closed, or an
 * emergency started or ended. Interstitials wait 5 minutes after that (AD_RULES.interstitialSosCooldownMs). */
let lastSosInteractionAt = 0;
export function markSosInteraction(now: number = Date.now()): void {
  lastSosInteractionAt = now;
}
export function msSinceLastSos(now: number = Date.now()): number {
  return lastSosInteractionAt === 0 ? Number.POSITIVE_INFINITY : now - lastSosInteractionAt;
}
export function enterSacredScreen(): () => void {
  sacredDepth += 1;
  suppression.sacredScreen = true;
  markSosInteraction();
  emitSuppression();
  return () => {
    markSosInteraction();
    sacredDepth = Math.max(0, sacredDepth - 1);
    suppression.sacredScreen = sacredDepth > 0;
    emitSuppression();
  };
}
export function setEmergencyActive(active: boolean): void {
  if (active || suppression.emergency) markSosInteraction();
  suppression.emergency = active;
  emitSuppression();
}
export function setPaidAdFree(active: boolean): void {
  suppression.paidAdFree = active;
  emitSuppression();
}
export function isAdsSuppressed(): boolean {
  return isSuppressed(suppression);
}
/** v11.2.0: true while a sacred (dua / Tawaf) or emergency (SOS) screen is open — no prompts of any kind. */
export function isSacredOrEmergency(): boolean {
  return suppression.sacredScreen || suppression.emergency;
}
export function isPaidAdFree(): boolean {
  return suppression.paidAdFree;
}
export function subscribeSuppression(l: (suppressed: boolean) => void): () => void {
  suppressionListeners.add(l);
  return () => {
    suppressionListeners.delete(l);
  };
}

/** Natural-break actions (closing a utility modal, finishing a flow) for interstitial pacing. */
let actionsSinceAd = 0;
export function recordNaturalBreak(): void {
  actionsSinceAd += 1;
}
export function getActionsSinceAd(): number {
  return actionsSinceAd;
}
export function resetActionsSinceAd(): void {
  actionsSinceAd = 0;
}
