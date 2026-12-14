import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

/**
 * v10.2: offline caption for a voice message (speech-to-text ON THE SENDER'S PHONE, before sending),
 * so a member in traffic or a noisy crowd can read it. Uses only on-device recognition
 * (Android 13+ with the on-device speech pack, iOS 13+ on-device). Nothing goes to the internet;
 * when on-device recognition is not available it returns null and the sender can type a caption instead.
 */
type Mod = {
  isRecognitionAvailable: () => boolean;
  supportsOnDeviceRecognition: () => boolean;
  requestPermissionsAsync?: () => Promise<{ granted: boolean }>;
  start: (o: Record<string, unknown>) => void;
  abort: () => void;
  addListener: (e: string, cb: (ev: any) => void) => { remove: () => void };
};

function mod(): Mod | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('expo-speech-recognition').ExpoSpeechRecognitionModule as Mod;
  } catch {
    return null;
  }
}

const LANG: Record<string, string> = { en: 'en-US', ar: 'ar-SA', ur: 'ur-PK', fa: 'fa-IR', id: 'id-ID', ms: 'ms-MY', bn: 'bn-BD', tr: 'tr-TR', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', ru: 'ru-RU', uz: 'uz-UZ', sw: 'sw-KE', zh: 'zh-CN', ha: 'ha-NG', ps: 'ps-AF', sd: 'sd-PK' };

/**
 * B3.4 DF-3 (OD-9): this app has no cloud or OS-server transcription engine: recognition always requires the on-device
 * mode, and where it is missing captions are unavailable. A cloud engine would also need a separate cloud consent.
 */
export const CLOUD_CAPTION_ENGINE_AVAILABLE = false;

export function captionAvailable(): boolean {
  const m = mod();
  if (!m) return false;
  const api = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
  if (Platform.OS === 'android' && api < 33) return false;
  try {
    return m.isRecognitionAvailable() && m.supportsOnDeviceRecognition();
  } catch {
    return false;
  }
}

let busy = false;

export async function captionVoiceFile(wavUri: string | undefined, language: string, timeoutMs = 12_000): Promise<string | null> {
  if (!wavUri) return null;
  const m = mod();
  try {
    if (!m || busy || !captionAvailable()) return null;
    if (Platform.OS === 'ios' && m.requestPermissionsAsync) {
      const p = await m.requestPermissionsAsync();
      if (!p.granted) return null;
    }
    busy = true;
    return await new Promise<string | null>((resolve) => {
      let best = '';
      let done = false;
      const subs: Array<{ remove: () => void }> = [];
      const finish = (v: string | null) => {
        if (done) return;
        done = true;
        subs.forEach((s) => s.remove());
        resolve(v && v.trim() ? v.trim().slice(0, 300) : null);
      };
      subs.push(m.addListener('result', (ev) => {
        const t = ev?.results?.[0]?.transcript;
        if (typeof t === 'string' && t.length >= best.length) best = t;
        if (ev?.isFinal) finish(best);
      }));
      subs.push(m.addListener('error', () => finish(best || null)));
      subs.push(m.addListener('end', () => finish(best || null)));
      setTimeout(() => {
        try {
          m.abort();
        } catch {
          /* ignore */
        }
        finish(best || null);
      }, timeoutMs);
      m.start({
        lang: LANG[language] ?? 'en-US',
        interimResults: false,
        requiresOnDeviceRecognition: true,
        addsPunctuation: true,
        audioSource: { uri: wavUri, audioChannels: 1, audioEncoding: 2 /* PCM 16-bit */, sampleRate: 16000 },
      });
    });
  } catch {
    return null;
  } finally {
    busy = false;
    void FileSystem.deleteAsync(wavUri, { idempotent: true }).catch(() => undefined);
  }
}
