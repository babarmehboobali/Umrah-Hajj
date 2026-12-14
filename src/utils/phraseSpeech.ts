export type PhraseSpeechLang = 'ar-SA' | 'en-US' | 'ur-PK';

export interface SpeechAdapter {
  speak: (
    text: string,
    options: {
      language: string;
      rate?: number;
      pitch?: number;
      onDone?: () => void;
      onStopped?: () => void;
      onError?: () => void;
    },
  ) => void;
  stop: () => Promise<void> | void;
  getAvailableVoicesAsync?: () => Promise<Array<{ language: string }>>;
}

export interface SpeakPhraseResult {
  started: boolean;
  reason?: 'quiet_mode' | 'empty_text' | 'tts_unavailable' | 'speech_error';
}

function loadExpoSpeechAdapter(): SpeechAdapter | null {
  try {
    // Dynamic require so builds or test environments without native expo-speech never crash.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-speech') as Partial<SpeechAdapter>;
    if (mod && typeof mod.speak === 'function' && typeof mod.stop === 'function') {
      return {
        speak: mod.speak,
        stop: mod.stop,
        getAvailableVoicesAsync: mod.getAvailableVoicesAsync,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function isTtsAvailable(adapter: SpeechAdapter | null = loadExpoSpeechAdapter()): boolean {
  return adapter !== null;
}

export async function hasVoiceForLanguage(
  languagePrefix: 'ar' | 'en' | 'ur',
  adapter: SpeechAdapter | null = loadExpoSpeechAdapter(),
): Promise<boolean> {
  if (!adapter) return false;
  if (!adapter.getAvailableVoicesAsync) return true;
  try {
    const voices = await adapter.getAvailableVoicesAsync();
    if (!Array.isArray(voices) || voices.length === 0) return true;
    return voices.some((v) =>
      typeof v.language === 'string' && v.language.toLowerCase().startsWith(languagePrefix),
    );
  } catch {
    return true;
  }
}

export async function stopPhraseSpeech(
  adapter: SpeechAdapter | null = loadExpoSpeechAdapter(),
): Promise<void> {
  if (!adapter) return;
  try {
    await adapter.stop();
  } catch {
    // Never crash if speech engine is already idle or unavailable.
  }
}

export async function speakPhraseText(params: {
  text: string;
  language: PhraseSpeechLang;
  quietMode: boolean;
  rate?: number;
  onEnd?: () => void;
  adapter?: SpeechAdapter | null;
}): Promise<SpeakPhraseResult> {
  const { text, language, quietMode, rate = 0.88, onEnd, adapter = loadExpoSpeechAdapter() } = params;

  if (quietMode) {
    return { started: false, reason: 'quiet_mode' };
  }
  const cleanText = text.trim();
  if (!cleanText) {
    return { started: false, reason: 'empty_text' };
  }
  if (!adapter) {
    return { started: false, reason: 'tts_unavailable' };
  }

  try {
    await stopPhraseSpeech(adapter);
    adapter.speak(cleanText, {
      language,
      rate,
      pitch: 1.0,
      onDone: onEnd,
      onStopped: onEnd,
      onError: onEnd,
    });
    return { started: true };
  } catch {
    return { started: false, reason: 'speech_error' };
  }
}
