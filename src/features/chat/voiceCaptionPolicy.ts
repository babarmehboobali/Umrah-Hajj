/**
 * B3.4 part 2, DF-3 (owner decision OD-9, 2026-12-03, verbatim: "For voice-note captions, approve optional on-device
 * transcription, disabled by default, with review and editing before sending enabled by default. Automatic caption
 * sending may be offered only through explicit user opt-in. Cloud transcription requires separate consent.")
 *
 * Decides, before any transcription runs, whether a caption is made for a voice note and what happens to it:
 * - captions off (the default for new and existing users): nothing is transcribed or sent;
 * - on: the transcript is made on the device and shown for review (send, edit or skip);
 * - the separate auto opt-in: it is sent without review, labelled automatic;
 * - no on-device recognition: unavailable, unless a cloud engine exists AND the user gave a separate cloud consent.
 */
export type CaptionEngine = 'on_device' | 'cloud';
export type VoiceCaptionPlan =
  | { action: 'none'; reason: 'off' | 'unavailable' }
  | { action: 'review' | 'auto'; engine: CaptionEngine };

export function voiceCaptionPlan(p: {
  enabled: boolean;
  autoSend: boolean;
  onDeviceAvailable: boolean;
  cloudAvailable: boolean;
  cloudConsent: boolean;
}): VoiceCaptionPlan {
  if (p.enabled !== true) return { action: 'none', reason: 'off' };
  const engine: CaptionEngine | null = p.onDeviceAvailable ? 'on_device' : p.cloudAvailable && p.cloudConsent === true ? 'cloud' : null;
  if (!engine) return { action: 'none', reason: 'unavailable' };
  return { action: p.autoSend === true ? 'auto' : 'review', engine };
}
