/**
 * §99 step 3, A20 (U035): "Listen" on a received message (long-press menu). Reads it aloud once with the phone's own
 * text-to-speech, through the same buildTtsText (links and emoji removed, 220 characters) and speakNow used by
 * elderly mode. Only on request: never automatic, never in quiet mode.
 */
import type { MeshMessage } from '@/types';
import { buildTtsText } from '@/engines/ElderlyAnnouncer';

export type ListenResult = 'started' | 'quiet_mode' | 'empty_text' | 'tts_unavailable';

export function canOfferListen(m: MeshMessage, selfId: number): boolean {
  if (m.senderId === selfId || m.deletedForAll || m.viewOnce) return false;
  if (m.type !== 'text' && m.type !== 'voice') return false;
  return typeof m.text === 'string' && m.text.trim().length > 0;
}

export async function listenToMessage(args: {
  m: MeshMessage;
  /** "Message from {name}: {text}" in the app language (elderlyTtsMessageFrom). */
  template: string;
  quiet: boolean;
  speak: (text: string) => Promise<boolean>;
}): Promise<ListenResult> {
  if (args.quiet) return 'quiet_mode';
  const body = buildTtsText('{text}', '', args.m.text ?? '');
  if (!body.trim()) return 'empty_text';
  try {
    const ok = await args.speak(buildTtsText(args.template, args.m.senderName ?? '', args.m.text ?? ''));
    return ok ? 'started' : 'tts_unavailable';
  } catch {
    return 'tts_unavailable';
  }
}
