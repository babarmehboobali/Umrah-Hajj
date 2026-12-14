/**
 * Range: persistent, encrypted store-carry-forward (review H03 / "Persistent DTN").
 * The DTN carry buffer (frames this phone carries for its group and, with community relay, for other groups) is
 * snapshotted to app storage so it survives process death, a reboot or an app update, and is restored on the next mesh
 * start. The frames inside are already end-to-end encrypted; the snapshot is additionally sealed with
 * ChaCha20-Poly1305 under a random per-install key kept in the Android Keystore-backed secure store, so routing
 * metadata (channels, routing tags, ingress peers) is not readable from a copied app-data backup either.
 *  - Expiry: entries keep their original receive time and expire after DTN_TTL_MS like in memory.
 *  - Size: the cache itself is capped (60 frames / 512 KB); the snapshot is skipped above MAX_SNAPSHOT_BYTES.
 *  - Writes are debounced and only happen when the cache changed.
 * Storage + key store are injected, so the logic is unit-tested without React Native.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { DtnRelayCache, type DtnSnapshot } from './DtnRelayCache';

export const DTN_STORE_KEY = 'mesh_dtn_carry_v1';
export const DTN_SECRET_KEY = 'mesh_dtn_key_v1';
/** 11.6.0: raised from 900 KB so a Group-mailbox phone (up to 2 MB of frames, ~2.7 MB sealed) can persist. */
export const MAX_SNAPSHOT_BYTES = 3 * 1024 * 1024;
const AAD = new TextEncoder().encode('mesh-dtn-snapshot-v1');

export interface KvStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
}

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return typeof btoa === 'function' ? btoa(s) : Buffer.from(bytes).toString('base64');
}
function unb64(s: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(s, 'base64'));
}
function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function sealSnapshot(snap: DtnSnapshot, key: Uint8Array): string {
  const nonce = randomBytes(12);
  const ct = chacha20poly1305(key, nonce, AAD).encrypt(new TextEncoder().encode(JSON.stringify(snap)));
  return `1.${b64(nonce)}.${b64(ct)}`;
}

export function openSnapshot(sealed: string, key: Uint8Array): unknown | null {
  try {
    const [v, n, c] = sealed.split('.');
    if (v !== '1' || !n || !c) return null;
    const pt = chacha20poly1305(key, unb64(n), AAD).decrypt(unb64(c));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    return null;
  }
}

export class DtnPersistence {
  private key: Uint8Array | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private savedVersion = -1;
  private disabled = false;

  constructor(
    private readonly store: KvStore,
    private readonly secrets: KvStore,
    private readonly debounceMs = 2000,
  ) {}

  private async getKey(): Promise<Uint8Array | null> {
    if (this.key) return this.key;
    try {
      const existing = await this.secrets.getItem(DTN_SECRET_KEY);
      if (existing) {
        const k = unb64(existing);
        if (k.length === 32) {
          this.key = k;
          return k;
        }
      }
      const k = randomBytes(32);
      await this.secrets.setItem(DTN_SECRET_KEY, b64(k));
      this.key = k;
      return k;
    } catch {
      return null;
    }
  }

  /** Restores the snapshot into `cache`. Never throws; a corrupt/foreign snapshot restores nothing. */
  async load(cache: DtnRelayCache, scope: string, now = Date.now(), ownsScope?: () => boolean): Promise<number> {
    if (this.disabled) return 0;
    try {
      const raw = await this.store.getItem(DTN_STORE_KEY);
      if (!raw) return 0;
      const key = await this.getKey();
      if (!key) return 0;
      if (ownsScope && !ownsScope()) return 0;
      const snap = openSnapshot(raw, key);
      const n = snap ? cache.restore(snap, scope, now) : 0;
      this.savedVersion = -1;
      return n;
    } catch {
      return 0;
    }
  }

  /** Writes now if the cache changed since the last write. */
  async saveNow(cache: DtnRelayCache, scope: string, now = Date.now()): Promise<boolean> {
    if (this.disabled) return false;
    if (cache.changeVersion === this.savedVersion) return false;
    try {
      const key = await this.getKey();
      if (!key) return false;
      const version = cache.changeVersion;
      const sealed = sealSnapshot(cache.serialize(scope, now), key);
      if (sealed.length > MAX_SNAPSHOT_BYTES) return false;
      await this.store.setItem(DTN_STORE_KEY, sealed);
      this.savedVersion = version;
      return true;
    } catch {
      return false;
    }
  }

  /** Debounced save after a mutation. */
  schedule(cache: DtnRelayCache, scope: () => string): void {
    if (this.disabled || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.saveNow(cache, scope());
    }, this.debounceMs);
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Kill switch (e.g. storage errors in the field). */
  disable(): void {
    this.cancel();
    this.disabled = true;
  }
}
