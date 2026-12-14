/**
 * v11.2.0 elderly listening: in elderly mode, incoming group voice messages play by themselves and
 * text messages are read aloud ("Message from Ahmed: meet at Gate 79"), one after another, never on top
 * of each other, never during prayer quiet mode, never while the user is talking or a live talk plays.
 */
import type { SupportedLanguage } from '@/types';
import { audioVoiceEngine } from './AudioVoiceEngine';

// ------------------------------------------------------------------ pure helpers (unit-tested)
export const ANNOUNCE_MAX_QUEUE = 20;
export const TTS_MAX_CHARS = 220;
export const REMINDER_INTERVAL_MS = 30_000;
export const REMINDER_WINDOW_MS = 3 * 60_000;

export type AnnounceItem =
  | { kind: 'voice'; id: string; senderName: string; opusUri?: string; opusBase64?: string; voiceUri?: string; durationSec?: number }
  | { kind: 'text'; id: string; senderName: string; text: string };

/** "Message from {name}: {text}" with links/emoji noise removed and a length cap for speech. */
export function buildTtsText(template: string, name: string, text: string, maxChars = TTS_MAX_CHARS): string {
  const clean = text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const body = clean.length > maxChars ? `${clean.slice(0, maxChars - 1).trimEnd()}…` : clean;
  return template.replace('{name}', name.trim() || '—').replace('{text}', body);
}

export class AnnounceQueue {
  private items: AnnounceItem[] = [];
  private seen = new Set<string>();
  enqueue(item: AnnounceItem): boolean {
    if (this.seen.has(item.id)) return false;
    if (item.kind === 'text' && !item.text.trim()) return false;
    this.seen.add(item.id);
    if (this.seen.size > 400) this.seen = new Set(Array.from(this.seen).slice(-200));
    this.items.push(item);
    // Bounded: drop the oldest TEXT first (a voice message is never silently dropped from the queue).
    while (this.items.length > ANNOUNCE_MAX_QUEUE) {
      const idx = this.items.findIndex((i) => i.kind === 'text');
      this.items.splice(idx >= 0 ? idx : 0, 1);
    }
    return true;
  }
  next(): AnnounceItem | undefined {
    return this.items.shift();
  }
  remove(id: string): void {
    this.items = this.items.filter((i) => i.id !== id);
  }
  clear(): void {
    this.items = [];
  }
  get size(): number {
    return this.items.length;
  }
}

/** Reminder chime/vibration: every 30 s, only during the first 3 minutes after the oldest unplayed arrived. */
export function shouldRemind(oldestUnplayedMs: number | null, lastReminderMs: number, now: number): boolean {
  if (oldestUnplayedMs === null) return false;
  if (now - oldestUnplayedMs > REMINDER_WINDOW_MS) return false;
  return now - lastReminderMs >= REMINDER_INTERVAL_MS;
}

/** BCP-47 voice for expo-speech from the app language. */
export function ttsLanguageTag(lang: SupportedLanguage | string): string {
  const map: Record<string, string> = {
    en: 'en-US', ar: 'ar-SA', ur: 'ur-PK', fa: 'fa-IR', ps: 'ps-AF', sd: 'sd-PK', id: 'id-ID', ms: 'ms-MY', bn: 'bn-BD',
    tr: 'tr-TR', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', ru: 'ru-RU', uz: 'uz-UZ', ha: 'ha-NG', sw: 'sw-KE', zh: 'zh-CN',
    hi: 'hi-IN', ta: 'ta-IN', ml: 'ml-IN', az: 'az-AZ', kk: 'kk-KZ', sq: 'sq-AL', bs: 'bs-BA', so: 'so-SO',
  };
  return map[lang] ?? 'en-US';
}

// ------------------------------------------------------------------ runtime
interface SpeechModule {
  speak: (text: string, opts?: { language?: string; rate?: number; onDone?: () => void; onStopped?: () => void; onError?: () => void }) => void;
  stop: () => Promise<void> | void;
}
function speech(): SpeechModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-speech') as SpeechModule;
    return mod && typeof mod.speak === 'function' ? mod : null;
  } catch {
    return null;
  }
}

export interface AnnouncerEnv {
  enabled: () => boolean; // elderly mode on
  autoPlayVoice: (senderId: number) => boolean;
  readAloud: () => boolean;
  quiet: () => boolean;
  busy: () => boolean; // recording or live talk playing
  language: () => SupportedLanguage;
  template: () => string;
  markPlayed: (id: string) => void;
}

class ElderlyAnnouncerService {
  private queue = new AnnounceQueue();
  private running = false;
  private env: AnnouncerEnv | null = null;

  configure(env: AnnouncerEnv): void {
    this.env = env;
  }

  offerVoice(senderId: number, item: Extract<AnnounceItem, { kind: 'voice' }>): void {
    const env = this.env;
    if (!env || !env.enabled() || env.quiet() || !env.autoPlayVoice(senderId)) return;
    if (this.queue.enqueue(item)) void this.run();
  }

  offerText(item: Extract<AnnounceItem, { kind: 'text' }>): void {
    const env = this.env;
    if (!env || !env.enabled() || env.quiet() || !env.readAloud()) return;
    if (this.queue.enqueue(item)) void this.run();
  }

  /** Speaks one line now (Replay last message). */
  speakNow(text: string): Promise<boolean> {
    const env = this.env;
    const sp = speech();
    if (!sp || !text.trim()) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(true), Math.min(30_000, 2000 + text.length * 90));
      const done = () => {
        clearTimeout(timer);
        resolve(true);
      };
      try {
        void sp.stop();
        sp.speak(text, { language: ttsLanguageTag(env?.language() ?? 'en'), rate: 0.9, onDone: done, onStopped: done, onError: done });
      } catch {
        clearTimeout(timer);
        resolve(false);
      }
    });
  }

  stop(): void {
    this.queue.clear();
    try {
      void speech()?.stop();
    } catch {
      /* ignore */
    }
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let guard = 0; guard < 200; guard++) {
        const env = this.env;
        if (!env || !env.enabled() || env.quiet()) {
          this.queue.clear();
          break;
        }
        if (env.busy()) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
        const item = this.queue.next();
        if (!item) break;
        if (item.kind === 'voice') await this.playVoice(item);
        else await this.speakNow(buildTtsText(env.template(), item.senderName, item.text));
      }
    } finally {
      this.running = false;
    }
  }

  private async playVoice(item: Extract<AnnounceItem, { kind: 'voice' }>): Promise<void> {
    const ok = await audioVoiceEngine.replayMessage(item.id, item);
    if (!ok) return;
    this.env?.markPlayed(item.id);
    const limit = Date.now() + ((item.durationSec ?? 25) + 3) * 1000;
    while (Date.now() < limit && audioVoiceEngine.getPlayback().id === item.id) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

export const elderlyAnnouncer = new ElderlyAnnouncerService();
