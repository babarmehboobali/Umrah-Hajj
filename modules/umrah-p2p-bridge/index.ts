import { requireOptionalNativeModule, EventEmitter } from 'expo-modules-core';
import type {
  DutyCycleMode,
  HotspotJoinResult,
  HotspotStartResult,
  MeshLinks,
  RadioCapabilities,
  MeshStartConfig,
  MeshStartResult,
  MeshWireChannel,
  NativeRadioErrorEvent,
  NativeRadioStateEvent,
  RadioState,
  NetworkMeteredState,
  NativeBeaconEvent,
  NativePayloadEvent,
  NativePeerStateEvent,
  PocketGuardHealth,
} from './src/UmrahP2PBridge.types';

export * from './src/UmrahP2PBridge.types';

interface NativeUmrahP2PModule {
  checkConsentMeshToken?: (token: string) => boolean;
  isCommunicationQaEmulator?(): boolean;
  logCommunicationQa?(stage: string, ref: string, bytes: number, detail: number): void;
  logP05Frame?(stage: string, frame: string, detail: string): void;
  startMesh(config: MeshStartConfig): Promise<MeshStartResult | boolean>;
  getLinks?(): Promise<MeshLinks>;
  getRadioState?(): Promise<RadioState>;
  /** B3.2: read-only ConnectivityManager metered state of the active network (volunteer relay allowance). */
  getNetworkMetered?(): Promise<NetworkMeteredState>;
  /** B3.3: watch the default network's capabilities; emits onNetworkMeteredChanged when metered or transport change. */
  startNetworkMeteredWatch?(): Promise<boolean>;
  stopNetworkMeteredWatch?(): Promise<boolean>;
  openBluetoothSettings?(): Promise<boolean>;
  openLocationSettings?(): Promise<boolean>;
  openWifiSettings?(): Promise<boolean>;
  stopMesh(): Promise<void>;
  updateBeaconPayload(payloadBase64: string): Promise<void>;
  setDutyCycleMode(mode: DutyCycleMode): Promise<void>;
  setCommunityRelayEnabled?(enabled: boolean): Promise<void>;
  saveChatPhoto?(data:string,gallery:boolean):Promise<boolean>;
  sendPrivateRange?(via:string,target:string,data:string):Promise<number>;
  broadcastPayload(channel: string, dataBase64: string): Promise<number>;
  /** 11.5.0 / 1.1.0 (review H10): hand a payload to ONE connected phone (Nearby endpoint name or BLE address). */
  stageNearbyFile?(token: string, binding: string, data: string): Promise<string | null>;
  expectNearbyFile?(token: string, binding: string, id: string, length: number): Promise<boolean>;
  submitNearbyFile?(token: string, binding: string, id: string): Promise<boolean>;
  consumeNearbyFile?(token: string, binding: string, id: string): Promise<string | null>;
  cancelNearbyFile?(token: string, binding: string, id: string): Promise<boolean>;
  getNearbyBinding?(token: string): Promise<string | null>;
  sendNearbyTokenBytes?(token: string, binding: string, data: string): Promise<number>;
  sendPayloadTo?(peerId: string, channel: string, dataBase64: string): Promise<number>;
  /** 11.5.0 / 1.1.0 (review C05): the headless JS mesh engine reports it is running inside the foreground service. */
  noteEngineRunning?(running: boolean): Promise<void>;
  /** 11.5.0 / 1.1.0: experimental Wi-Fi Direct transport (feature flag, default OFF, hidden). */
  setWifiDirectEnabled?(enabled: boolean): Promise<{ ok: boolean; error?: string }>;
  encodeOpusFrame(pcm16Base64: string, sampleRate: number, bitrate: number): Promise<string>;
  decodeOpusFrame(opusBase64: string, sampleRate: number): Promise<string>;
  /** QA18: continuous low-latency call playout; returns a generation (0 = unavailable). */
  startCallPlayout?(sampleRate: number, maxQueueMs: number): number;
  /** Queue decoded PCM16LE for that generation; returns ms waiting, or -1 if refused. */
  writeCallPlayout?(generation: number, pcmBase64: string): number;
  callPlayoutQueuedMs?(): number;
  stopCallPlayout?(): void;
  /** QA18: echo-cancelled call microphone; returns the attached effects ("aec,ns,agc") or null. */
  startCallCapture?(sampleRate: number): string | null;
  stopCallCapture?(): void;
  routeCallAudio?(speaker: boolean): void;
  isOpusAvailable?(): boolean;
  getPocketGuardHealth(): Promise<PocketGuardHealth>;
  /** v11.5.0 / v1.1.0: relaunch the app so a new layout direction (RTL/LTR) applies. */
  restartApp?(): Promise<boolean>;
  /** 11.6.0: Play Integrity classic-request token for `nonce` (base64url), or null when unavailable. */
  requestIntegrityToken?(nonce: string): Promise<string | null>;
  openBatteryOptimizationSettings(): Promise<boolean>;
  openOemAutoStartSettings(): Promise<boolean>;
  // v11.2 range (older native builds lack these — every wrapper below degrades safely)
  getRadioCapabilities?(): Promise<RadioCapabilities>;
  startLocalHotspot?(): Promise<HotspotStartResult>;
  stopLocalHotspot?(): Promise<boolean>;
  joinLocalHotspot?(ssid: string, passphrase: string): Promise<HotspotJoinResult>;
  leaveLocalHotspot?(): Promise<boolean>;
  // interop (feat/ble-interop) — absent on older native builds and on iOS
  isForeignBleSupported?(): boolean;
  startForeignProfile?(config: ForeignProfileStartConfig): Promise<{ ok: boolean; error?: string; advertising?: boolean; scanning?: boolean; server?: boolean }>;
  stopForeignProfile?(id: string): Promise<void>;
  writeForeign?(id: string, dataBase64: string, peer: string | null): Promise<number>;
  getForeignStatus?(): Promise<ForeignStatus>;
}

export interface ForeignProfileStartConfig {
  id: 'bitchat' | 'nipbe';
  serviceUuid: string;
  writeCharUuid: string;
  notifyCharUuid?: string;
  mode?: 'notify' | 'read_queue';
  advertise?: boolean;
  scan?: boolean;
  serviceDataBase64?: string;
  roleByServiceData?: boolean;
  maxClients?: number;
}

export interface ForeignProfileStatus {
  id: string;
  advertising: boolean;
  scanning: boolean;
  server: boolean;
  subscribers: number;
  clients: number;
  rx: number;
  tx: number;
  lastError: string | null;
}

export interface ForeignStatus {
  supported: boolean;
  profiles: ForeignProfileStatus[];
}

export interface NativeForeignDataEvent {
  profile: string;
  peer: string;
  dataBase64: string;
}

export interface NativeForeignPeerEvent {
  profile: string;
  peer: string;
  state: 'connected' | 'disconnected';
  role: 'central' | 'peripheral';
}

const NativeModule = requireOptionalNativeModule<NativeUmrahP2PModule>('UmrahP2PBridge');

export interface NearbyFileReceived { token: string; binding: string; payloadId: string; length: number }

export const isNativeP2PAvailable = NativeModule !== null;
const emitter = NativeModule ? new EventEmitter(NativeModule as never) : null;

export const UmrahP2PBridge = {
  isCommunicationQaEmulator(): boolean {
    return NativeModule?.isCommunicationQaEmulator?.() === true;
  },

  logP05Frame(stage: string, frame: string, detail: string): void {
    NativeModule?.logP05Frame?.(stage,frame,detail);
  },
  logCommunicationQa(stage: string, ref: string, bytes: number, detail: number): void {
    NativeModule?.logCommunicationQa?.(stage,ref,bytes,detail);
  },

  checkConsentMeshToken(token: string): boolean {
    return NativeModule?.checkConsentMeshToken?.(token) === true;
  },

  isAvailable(): boolean {
    return isNativeP2PAvailable;
  },
  /** interop: true only when this native build has the second (foreign) BLE profile. */
  isForeignBleSupported(): boolean {
    if (!NativeModule || typeof NativeModule.isForeignBleSupported !== 'function') return false;
    try {
      return NativeModule.isForeignBleSupported() === true;
    } catch {
      return false;
    }
  },
  async startForeignProfile(config: ForeignProfileStartConfig) {
    if (!NativeModule?.startForeignProfile) return { ok: false, error: 'not_supported' };
    return NativeModule.startForeignProfile(config);
  },
  async stopForeignProfile(id: string): Promise<void> {
    if (NativeModule?.stopForeignProfile) await NativeModule.stopForeignProfile(id);
  },
  async writeForeign(id: string, dataBase64: string, peer?: string): Promise<number> {
    if (!NativeModule?.writeForeign) return 0;
    return NativeModule.writeForeign(id, dataBase64, peer ?? null);
  },
  async getForeignStatus(): Promise<ForeignStatus> {
    if (!NativeModule?.getForeignStatus) return { supported: false, profiles: [] };
    return NativeModule.getForeignStatus();
  },
  addForeignDataListener(cb: (event: NativeForeignDataEvent) => void) {
    if (!emitter) return { remove: () => {} };
    return (emitter as unknown as { addListener: (e: string, fn: (d: NativeForeignDataEvent) => void) => { remove: () => void } }).addListener('onForeignData', cb);
  },
  addForeignPeerListener(cb: (event: NativeForeignPeerEvent) => void) {
    if (!emitter) return { remove: () => {} };
    return (emitter as unknown as { addListener: (e: string, fn: (d: NativeForeignPeerEvent) => void) => { remove: () => void } }).addListener('onForeignPeer', cb);
  },
  /** v10: true only when the native libopus codec actually loaded (v9 silently passed raw bytes through). */
  isOpusAvailable(): boolean {
    if (!NativeModule) return false;
    try {
      return NativeModule.isOpusAvailable ? Boolean(NativeModule.isOpusAvailable()) : true;
    } catch {
      return false;
    }
  },
  async startMesh(config: MeshStartConfig): Promise<MeshStartResult> {
    if (!NativeModule) return { ok: false, errors: { app: 'Native mesh module missing' } };
    try {
      const r = await NativeModule.startMesh(config);
      return typeof r === 'boolean' ? { ok: r, errors: {} } : { ok: Boolean(r?.ok), errors: r?.errors ?? {} };
    } catch (e) {
      return { ok: false, errors: { app: e instanceof Error ? e.message : String(e) } };
    }
  },
  async getLinks(): Promise<MeshLinks | null> {
    if (!NativeModule?.getLinks) return null;
    try {
      return await NativeModule.getLinks();
    } catch {
      return null;
    }
  },
  async getRadioState(): Promise<RadioState | null> {
    if (!NativeModule?.getRadioState) return null;
    try {
      return await NativeModule.getRadioState();
    } catch {
      return null;
    }
  },
  /** B3.2: null when unknown (no native support or an error); the ledger then counts the network as metered. */
  async getNetworkMetered(): Promise<NetworkMeteredState | null> {
    if (!NativeModule?.getNetworkMetered) return null;
    try {
      const r = await NativeModule.getNetworkMetered();
      if (!r || typeof r !== 'object' || typeof r.known !== 'boolean') return null;
      return { known: r.known, metered: r.metered !== false, transport: typeof r.transport === 'string' ? r.transport : 'unknown' };
    } catch {
      return null;
    }
  },
  /**
   * B3.3 item 10: calls `cb` when the default network's metered capability or transport changes (the caller re-reads
   * getNetworkMetered). Starts the native watch; returns a remover. A no-op without native support.
   */
  addNetworkMeteredListener(cb: () => void): { remove: () => void } {
    if (!emitter || !NativeModule?.startNetworkMeteredWatch) return { remove: () => undefined };
    const sub = (emitter as unknown as { addListener: (e: string, fn: () => void) => { remove: () => void } }).addListener('onNetworkMeteredChanged', () => cb());
    void NativeModule.startNetworkMeteredWatch().catch(() => false);
    return {
      remove: () => {
        sub.remove();
        void NativeModule?.stopNetworkMeteredWatch?.().catch(() => false);
      },
    };
  },
  async openBluetoothSettings(): Promise<boolean> {
    if (!NativeModule?.openBluetoothSettings) return false;
    return NativeModule.openBluetoothSettings();
  },
  async openLocationSettings(): Promise<boolean> {
    if (!NativeModule?.openLocationSettings) return false;
    return NativeModule.openLocationSettings();
  },
  async openWifiSettings(): Promise<boolean> {
    if (!NativeModule?.openWifiSettings) return false;
    return NativeModule.openWifiSettings();
  },
  async stopMesh(): Promise<void> {
    if (!NativeModule) return;
    return NativeModule.stopMesh();
  },
  async updateBeaconPayload(payloadBase64: string): Promise<void> {
    if (!NativeModule) return;
    return NativeModule.updateBeaconPayload(payloadBase64);
  },
  async setDutyCycleMode(mode: DutyCycleMode): Promise<void> {
    if (!NativeModule) return;
    return NativeModule.setDutyCycleMode(mode);
  },
  /** v11.2: enable/disable connecting to and relaying encrypted frames for other groups. Safe no-op on older native builds. */
  async setCommunityRelayEnabled(enabled: boolean): Promise<void> {
    if (!NativeModule?.setCommunityRelayEnabled) return;
    try {
      await NativeModule.setCommunityRelayEnabled(enabled);
    } catch {
      /* ignore */
    }
  },
  /** Returns how many phone links the payload was handed to (0 = nobody connected right now). Never throws. */
  async saveChatPhoto(data:string,gallery:boolean):Promise<boolean>{
    if (!NativeModule?.saveChatPhoto) return false;
    return NativeModule.saveChatPhoto(data,gallery);
  },
  async sendPrivateRange(via:string,target:string,data:string):Promise<number>{
    if (!NativeModule?.sendPrivateRange || (via!=='ble' && via!=='lan_udp'))return 0;
    try{return await NativeModule.sendPrivateRange(via,target,data);}catch{return 0;}
  },
  async broadcastPayload(channel: MeshWireChannel, dataBase64: string): Promise<number> {
    if (!NativeModule) return 0;
    try {
      return await NativeModule.broadcastPayload(channel, dataBase64);
    } catch {
      return 0;
    }
  },
  /** Targeted send to one phone; 0 when unsupported/not connected (callers fall back to broadcast). Never throws. */
  supportsNearbyFile(): boolean {
    return typeof NativeModule?.stageNearbyFile === 'function' && typeof NativeModule?.expectNearbyFile === 'function';
  },
  async stageNearbyFile(token: string, binding: string, data: string): Promise<string | null> {
    try { return await NativeModule?.stageNearbyFile?.(token,binding,data) ?? null; } catch { return null; }
  },
  async expectNearbyFile(token: string, binding: string, id: string, length: number): Promise<boolean> {
    try { return await NativeModule?.expectNearbyFile?.(token,binding,id,length) ?? false; } catch { return false; }
  },
  async submitNearbyFile(token: string, binding: string, id: string): Promise<boolean> {
    try { return await NativeModule?.submitNearbyFile?.(token,binding,id) ?? false; } catch { return false; }
  },
  async consumeNearbyFile(token: string, binding: string, id: string): Promise<string | null> {
    try { return await NativeModule?.consumeNearbyFile?.(token,binding,id) ?? null; } catch { return null; }
  },
  async cancelNearbyFile(token: string, binding: string, id: string): Promise<boolean> {
    try { return await NativeModule?.cancelNearbyFile?.(token,binding,id) ?? false; } catch { return false; }
  },
  addNearbyFileListener(cb: (event: NearbyFileReceived) => void): { remove: () => void } {
    if (!emitter || !this.supportsNearbyFile()) return { remove: () => {} };
    return (emitter as unknown as { addListener(name:string, callback:typeof cb): {remove: () => void} }).addListener('onNearbyFileReceived',cb);
  },
  async getNearbyBinding(token: string): Promise<string | null> {
    try { return await NativeModule?.getNearbyBinding?.(token) ?? null; } catch { return null; }
  },
  async sendNearbyTokenBytes(token: string, binding: string, data: string): Promise<number> {
    try { return await NativeModule?.sendNearbyTokenBytes?.(token, binding, data) ?? 0; } catch { return 0; }
  },
  async sendPayloadTo(peerId: string, channel: MeshWireChannel, dataBase64: string): Promise<number> {
    if (!NativeModule?.sendPayloadTo || !peerId) return 0;
    try {
      return await NativeModule.sendPayloadTo(peerId, channel, dataBase64);
    } catch {
      return 0;
    }
  },
  async noteEngineRunning(running: boolean): Promise<void> {
    if (!NativeModule?.noteEngineRunning) return;
    try {
      await NativeModule.noteEngineRunning(running);
    } catch {
      /* ignore */
    }
  },
  async setWifiDirectEnabled(enabled: boolean): Promise<{ ok: boolean; error?: string }> {
    if (!NativeModule?.setWifiDirectEnabled) return { ok: false, error: 'unsupported' };
    try {
      return await NativeModule.setWifiDirectEnabled(enabled);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'error' };
    }
  },
  async encodeOpusFrame(pcm16Base64: string, sampleRate = 16000, bitrate = 20000): Promise<string> {
    if (!NativeModule) return pcm16Base64;
    return NativeModule.encodeOpusFrame(pcm16Base64, sampleRate, bitrate);
  },
  startCallPlayout(sampleRate: number, maxQueueMs: number): number {
    try { return NativeModule?.startCallPlayout?.(sampleRate, maxQueueMs) ?? 0; } catch { return 0; }
  },
  writeCallPlayout(generation: number, pcmBase64: string): number {
    try { return NativeModule?.writeCallPlayout?.(generation, pcmBase64) ?? -1; } catch { return -1; }
  },
  callPlayoutQueuedMs(): number {
    try { return NativeModule?.callPlayoutQueuedMs?.() ?? 0; } catch { return 0; }
  },
  stopCallPlayout(): void {
    try { NativeModule?.stopCallPlayout?.(); } catch { /* unavailable */ }
  },
  hasCallCapture(): boolean {
    return typeof NativeModule?.startCallCapture === 'function';
  },
  startCallCapture(sampleRate: number): string | null {
    try { return NativeModule?.startCallCapture?.(sampleRate) ?? null; } catch { return null; }
  },
  stopCallCapture(): void {
    try { NativeModule?.stopCallCapture?.(); } catch { /* unavailable */ }
  },
  routeCallAudio(speaker: boolean): void {
    try { NativeModule?.routeCallAudio?.(speaker); } catch { /* unavailable */ }
  },
  addCallPcmListener(cb: (e: { data: string }) => void): { remove: () => void } {
    if (!emitter) return { remove: () => undefined };
    return (emitter as unknown as { addListener: (e: string, fn: (d: { data: string }) => void) => { remove: () => void } }).addListener('onCallPcm', cb);
  },
  async decodeOpusFrame(opusBase64: string, sampleRate = 16000): Promise<string> {
    if (!NativeModule) return opusBase64;
    return NativeModule.decodeOpusFrame(opusBase64, sampleRate);
  },
  async requestIntegrityToken(nonce: string): Promise<string | null> {
    if (!NativeModule?.requestIntegrityToken) return null;
    try {
      return (await NativeModule.requestIntegrityToken(nonce)) ?? null;
    } catch {
      return null;
    }
  },
  async restartApp(): Promise<boolean> {
    if (!NativeModule?.restartApp) return false;
    try {
      return await NativeModule.restartApp();
    } catch {
      return false;
    }
  },
  async getPocketGuardHealth(): Promise<PocketGuardHealth> {
    if (!NativeModule) {
      return {
        batteryOptimizationIgnored: true,
        foregroundServiceActive: true,
        dutyCycleMode: 'high_alert_1s',
        manufacturer: 'Simulator',
      };
    }
    return NativeModule.getPocketGuardHealth();
  },
  async openBatteryOptimizationSettings(): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.openBatteryOptimizationSettings();
  },
  async openOemAutoStartSettings(): Promise<boolean> {
    if (!NativeModule) return false;
    return NativeModule.openOemAutoStartSettings();
  },
  /** v11.2: radio capabilities (null when the native build predates v11.2). */
  async getRadioCapabilities(): Promise<RadioCapabilities | null> {
    if (!NativeModule?.getRadioCapabilities) return null;
    try {
      return await NativeModule.getRadioCapabilities();
    } catch {
      return null;
    }
  },
  /** v11.2: leader starts an offline Wi-Fi bubble (Android 8+ only; iOS returns ok:false). Never throws. */
  async startLocalHotspot(): Promise<HotspotStartResult> {
    if (!NativeModule?.startLocalHotspot) return { ok: false, error: 'unsupported' };
    try {
      return await NativeModule.startLocalHotspot();
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },
  async stopLocalHotspot(): Promise<boolean> {
    if (!NativeModule?.stopLocalHotspot) return false;
    try {
      return await NativeModule.stopLocalHotspot();
    } catch {
      return false;
    }
  },
  /** v11.2: join the leader's hotspot (Android 10+ shows a system confirmation). Never throws. */
  async joinLocalHotspot(ssid: string, passphrase: string): Promise<HotspotJoinResult> {
    if (!NativeModule?.joinLocalHotspot) return { ok: false, state: 'unsupported' };
    try {
      return await NativeModule.joinLocalHotspot(ssid, passphrase);
    } catch (e) {
      return { ok: false, state: 'failed', error: e instanceof Error ? e.message : String(e) };
    }
  },
  async leaveLocalHotspot(): Promise<boolean> {
    if (!NativeModule?.leaveLocalHotspot) return false;
    try {
      return await NativeModule.leaveLocalHotspot();
    } catch {
      return false;
    }
  },
  addBeaconListener(cb: (event: NativeBeaconEvent) => void) {
    if (!emitter) return { remove: () => {} };
    return (emitter as unknown as { addListener: (e: string, fn: (d: NativeBeaconEvent) => void) => { remove: () => void } })
      .addListener('onBeaconReceived', cb);
  },
  addPayloadListener(cb: (event: NativePayloadEvent) => void) {
    if (!emitter) return { remove: () => {} };
    return (emitter as unknown as { addListener: (e: string, fn: (d: NativePayloadEvent) => void) => { remove: () => void } })
      .addListener('onPayloadReceived', cb);
  },
  addPeerStateListener(cb: (event: NativePeerStateEvent) => void) {
    if (!emitter) return { remove: () => {} };
    return (emitter as unknown as { addListener: (e: string, fn: (d: NativePeerStateEvent) => void) => { remove: () => void } })
      .addListener('onPeerStateChanged', cb);
  },
  addRadioErrorListener(cb: (event: NativeRadioErrorEvent) => void) {
    if (!emitter) return { remove: () => {} };
    return (emitter as unknown as { addListener: (e: string, fn: (d: NativeRadioErrorEvent) => void) => { remove: () => void } })
      .addListener('onRadioError', cb);
  },
  addRadioStateListener(cb: (event: NativeRadioStateEvent) => void) {
    if (!emitter) return { remove: () => {} };
    return (emitter as unknown as { addListener: (e: string, fn: (d: NativeRadioStateEvent) => void) => { remove: () => void } })
      .addListener('onRadioStateChanged', cb);
  },
};
