import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { fetch as expoFetch } from 'expo/fetch';
import * as Network from 'expo-network';
import { readPersistedProfilePublicKey, signWithPersistedProfile } from '@/engines/ProfileIdentity';
import { subscribeVolunteer, volunteerState } from '@/mesh/relayAccounting/volunteerLedger';
import { secureGetEncryptedItem, secureSetEncryptedItem } from '@/store/secureKv';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { maxReportAttempts, SupportService, type ReportAuthority } from './service';
import { isolatedSpinHost, SpinReportClient } from './spinClient';
import { reportAppPackage } from './app';

export const manualReportsEnabled = process.env.EXPO_PUBLIC_SMARTPATH_TECHNICAL_REPORTS === '1';
const qaOrigin = process.env.EXPO_PUBLIC_SMARTPATH_SPIN_QA_ORIGIN ?? '';
const qaRealm = process.env.EXPO_PUBLIC_SMARTPATH_SPIN_QA_REALM ?? '';
export const spinQaEnabled = manualReportsEnabled && Platform.OS === 'android' &&
  !!isolatedSpinHost(qaOrigin) && /^[0-9a-f]{64}$/.test(qaRealm);

let authority: ReportAuthority | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let wakeVersion = 0;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach(listener => listener());
export function subscribeSupport(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function priorityPause(): string | null {
  const app = useAppStore.getState();
  const mesh = useMeshStore.getState();
  if (mesh.isSosActive || Object.values(mesh.peers).some(peer => peer.isSos)) return 'SOS has priority';
  if (volunteerState()?.stopped === true) return 'Stop All is active';
  if (app.batterySaverEnabled) return 'Battery Saver is active';
  if (typeof app.localBatteryPct === 'number' && app.localBatteryPct < 40) return 'Battery is below 40%';
  return null;
}

function foregroundPause(): string | null {
  if (!manualReportsEnabled) return 'Manual reporting is disabled';
  if (AppState.currentState !== 'active') return 'SmartPath is not in the foreground';
  return priorityPause();
}

let uploadPause = '';
async function uploadAllowed(): Promise<boolean> {
  const before = foregroundPause();
  if (before) { uploadPause = before; return false; }
  const state = await Network.getNetworkStateAsync();
  const allowedNetwork = state.isConnected === true && (spinQaEnabled || state.isInternetReachable === true) &&
    (state.type === Network.NetworkStateType.WIFI || state.type === Network.NetworkStateType.ETHERNET);
  uploadPause = foregroundPause() ?? (allowedNetwork ? '' : 'No permitted Wi-Fi or Ethernet connection');
  return uploadPause === '';
}

export const support = new SupportService({
  profile:readPersistedProfilePublicKey,
  get:secureGetEncryptedItem,
  set:secureSetEncryptedItem,
  now:Date.now,
  jitter:() => Math.floor(Math.random() * 3_000),
  allowed:uploadAllowed,
  authority:() => authority,
}, spinQaEnabled ? qaRealm : '');

let registrationStage = '';
export function spinQaRegistrationStage(): string {
  return spinQaEnabled ? registrationStage : '';
}

const spin = spinQaEnabled ? new SpinReportClient({
  origin:qaOrigin, realm:qaRealm,
  appPackage:reportAppPackage,
  appVersion:Constants.expoConfig?.version ?? 'unknown',
  policyVersion:'2026-12-01',
  profile:readPersistedProfilePublicKey,
  signProfile:signWithPersistedProfile,
  getSecret:key => SecureStore.getItemAsync(key),
  setSecret:(key,value) => SecureStore.setItemAsync(key,value,{ keychainAccessible:SecureStore.AFTER_FIRST_UNLOCK }),
  get:secureGetEncryptedItem, set:secureSetEncryptedItem, allowed:uploadAllowed,
  now:Date.now, randomBytes:Crypto.getRandomBytes,
  post:(url,init) => expoFetch(url,init),
  support,
  registrationTrace:(stage,outcome) => {
    registrationStage = stage === 'connection-policy' && uploadPause ? uploadPause : stage + ' · ' + outcome;
  },
}) : null;

let profileGeneration = 0;

async function restoreSpinAuthority(): Promise<void> {
  if (!spin) return;
  const generation = profileGeneration;
  try {
    const profile = await readPersistedProfilePublicKey();
    const recovered = profile ? await spin.restore(profile) : null;
    if (generation === profileGeneration && !authority && recovered) setTechnicalReportAuthority(recovered);
  } catch {
    // Encrypted store faults keep the transport unavailable without changing profile identity.
  }
}

export async function connectSpinQaAccount(profile: string): Promise<void> {
  if (!spin) throw new Error('SPIN QA registration is unavailable');
  const generation = profileGeneration;
  registrationStage = '';
  try {
    const registered = await spin.register(profile);
    if (await readPersistedProfilePublicKey() !== profile || generation !== profileGeneration) {
      throw new Error('Profile changed during test registration');
    }
    setTechnicalReportAuthority(registered);
  } finally {
    notify();
  }
}

/** The registered identity integration must use its existing authenticated HTTPS client here. */
export function setTechnicalReportAuthority(next: ReportAuthority | null): void {
  support.interrupt();
  authority = next;
  wakeTechnicalReports();
  notify();
}

function stopWake(): void {
  wakeVersion++;
  clearTimeout(retry);
  retry = undefined;
  support.interrupt();
  spin?.stop();
}

export function sendTechnicalReportNow(profile: string): void {
  void support.sendDue(profile,true).catch(() => {}).finally(notify);
}

export function wakeTechnicalReports(): void {
  clearTimeout(retry);
  retry = undefined;
  const version = ++wakeVersion;
  if (!manualReportsEnabled || !authority) return;
  void (async () => {
    const profile = await readPersistedProfilePublicKey();
    if (!profile || version !== wakeVersion) return;
    await support.sendDue(profile);
    notify();
    const view = await support.view(profile);
    const next = view.report;
    if (!view.available || next?.phase !== 'pending' || next.mode !== 'connected' || next.attempts >= maxReportAttempts ||
        !await uploadAllowed() || version !== wakeVersion) return;
    const delay = next.due - Date.now();
    if (delay > 0) retry = setTimeout(wakeTechnicalReports,delay);
  })().catch(() => {});
}

export function watchTechnicalReports(): () => void {
  if (!manualReportsEnabled) return () => {};
  const foreground = AppState.addEventListener('change', state => {
    if (state === 'active') { void restoreSpinAuthority(); wakeTechnicalReports(); }
    else stopWake();
  });
  const connection = Network.addNetworkStateListener(state => {
    if (state.isConnected && (spinQaEnabled || state.isInternetReachable) &&
        (state.type === Network.NetworkStateType.WIFI || state.type === Network.NetworkStateType.ETHERNET)) {
      wakeTechnicalReports();
    } else stopWake();
  });
  const stop = subscribeVolunteer(() => {
    if (priorityPause()) stopWake();
    else wakeTechnicalReports();
  });
  const sos = useMeshStore.subscribe((next, previous) => {
    const hasSos = (state: typeof next) => state.isSosActive || Object.values(state.peers).some(peer => peer.isSos);
    if (hasSos(next) === hasSos(previous)) return;
    if (hasSos(next)) stopWake();
    else wakeTechnicalReports();
  });
  const battery = useAppStore.subscribe((next, previous) => {
    if (next.profile.ed25519PublicKeyHex !== previous.profile.ed25519PublicKeyHex) {
      profileGeneration++;
      stopWake();
      setTechnicalReportAuthority(null);
      void restoreSpinAuthority();
      return;
    }
    if (next.batterySaverEnabled === previous.batterySaverEnabled &&
        (next.localBatteryPct < 40) === (previous.localBatteryPct < 40)) return;
    if (priorityPause()) stopWake();
    else wakeTechnicalReports();
  });
  void restoreSpinAuthority();
  wakeTechnicalReports();
  return () => { profileGeneration++; foreground.remove(); connection.remove(); stop(); sos(); battery(); stopWake(); };
}
