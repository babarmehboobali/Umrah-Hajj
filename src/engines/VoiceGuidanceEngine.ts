import { t } from '@/i18n/translations';

export interface SpokenCueOptions {
  enabled: boolean;
  quietMode: boolean;
  language?: string;
}

interface OptionalSpeechBackend {
  speak: (text: string, opts?: { language?: string; rate?: number }) => void;
  stop?: () => void;
}

/**
 * Resolves an optional speech synthesizer at runtime without crashing if
 * expo-speech is not installed in the native binary or Jest environment.
 */
function resolveSpeechBackend(): OptionalSpeechBackend | null {
  try {
    // Dynamic require guarded so missing native modules never throw
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-speech') as OptionalSpeechBackend | undefined;
    if (mod && typeof mod.speak === 'function') {
      return mod;
    }
  } catch {
    // expo-speech not present
  }

  try {
    const nav = (globalThis as { navigator?: unknown; speechSynthesis?: { speak?: (u: unknown) => void; cancel?: () => void } }).speechSynthesis;
    const UtteranceCtor = (globalThis as { SpeechSynthesisUtterance?: new (t: string) => { lang?: string; rate?: number } }).SpeechSynthesisUtterance;
    if (nav && typeof nav.speak === 'function' && UtteranceCtor) {
      return {
        speak: (text, opts) => {
          const u = new UtteranceCtor(text);
          if (opts?.language) u.lang = opts.language;
          u.rate = opts?.rate ?? 0.92;
          nav.speak?.(u);
        },
        stop: () => nav.cancel?.(),
      };
    }
  } catch {
    // Web speech unavailable
  }

  return null;
}

export class VoiceGuidanceEngine {
  private lastFacingCueMs = 0;

  /**
   * Speaks a short cue only when enabled AND not in quietMode.
   * Returns true if a backend accepted the cue, false if suppressed or unavailable.
   */
  speakCue(text: string, options: SpokenCueOptions): boolean {
    if (!options.enabled || options.quietMode) {
      return false;
    }
    const clean = text.trim();
    if (!clean) return false;

    const backend = resolveSpeechBackend();
    if (!backend) {
      return false;
    }

    try {
      backend.stop?.();
      backend.speak(clean, { language: options.language, rate: 0.92 });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Rate-limited cue when compass heading aligns within 12 degrees of the target.
   */
  maybeSpeakTargetAligned(
    relativeArrowDeg: number,
    targetName: string,
    options: SpokenCueOptions,
    nowMs: number = Date.now()
  ): boolean {
    const isAligned = relativeArrowDeg <= 12 || relativeArrowDeg >= 348;
    if (!isAligned) return false;
    if (nowMs - this.lastFacingCueMs < 15_000) return false;

    const strings = t((options.language ?? 'en') as Parameters<typeof t>[0]);
    const cue = strings.voiceFacingTargetWalkStraight.replace('{target}', targetName);
    const spoke = this.speakCue(cue, options);
    if (spoke) {
      this.lastFacingCueMs = nowMs;
    }
    return spoke;
  }

  resetCooldown(): void {
    this.lastFacingCueMs = 0;
  }
}

export const voiceGuidanceEngine = new VoiceGuidanceEngine();
