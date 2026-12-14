import * as FileSystem from 'expo-file-system/legacy';

/**
 * v10.2: voice clips and photos live in files, not in the persisted chat store.
 * (v10.1 kept up to 150 base64 voice clips inside one AsyncStorage value; on Android a value over ~2 MB
 * cannot be read back, which could silently wipe the saved group and messages.)
 */
const DIR = `${FileSystem.documentDirectory ?? ''}mesh-media/`;
let ready: Promise<void> | null = null;

function ensureDir(): Promise<void> {
  if (!ready) {
    ready = FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
  }
  return ready;
}

function safe(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

export const mediaStore = {
  /** Saves base64 text (e.g. an Opus clip) and returns its file uri. */
  async saveText(id: string, ext: string, text: string): Promise<string | undefined> {
    try {
      await ensureDir();
      const uri = `${DIR}${safe(id)}.${ext}`;
      await FileSystem.writeAsStringAsync(uri, text);
      return uri;
    } catch {
      return undefined;
    }
  },
  /** Saves base64 bytes as a binary file (e.g. a JPEG) and returns its uri. */
  async saveBinary(id: string, ext: string, b64: string): Promise<string | undefined> {
    try {
      await ensureDir();
      const uri = `${DIR}${safe(id)}.${ext}`;
      await FileSystem.writeAsStringAsync(uri, b64, { encoding: FileSystem.EncodingType.Base64 });
      return uri;
    } catch {
      return undefined;
    }
  },
  async readText(uri: string): Promise<string | undefined> {
    try {
      return await FileSystem.readAsStringAsync(uri);
    } catch {
      return undefined;
    }
  },
  async readBase64(uri: string): Promise<string | undefined> {
    try {
      return await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    } catch {
      return undefined;
    }
  },
  async remove(uri?: string): Promise<void> {
    if (!uri || !uri.startsWith(DIR)) return;
    try {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch {
      /* ignore */
    }
  },
};
