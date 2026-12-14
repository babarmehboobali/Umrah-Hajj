/**
 * B3.4 part 2, DF-3 (owner decision OD-9, 2026-12-03): voice-note captions.
 * - On-device transcription only, OFF by default for new and existing users; a setting turns it on.
 * - When on, each transcript is shown for review and editing before it is sent; the user sends it, edits it or skips it
 *   (review is the default).
 * - Sending captions automatically without review is a SEPARATE explicit opt-in, off by default.
 * - Transcription that would use a cloud or OS server never runs without a separate cloud consent: where on-device
 *   recognition is unavailable, captions are unavailable (this app has no cloud engine and no cloud consent).
 * - Without these settings no caption is generated or sent (and the temporary recording is deleted).
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
import * as fs from 'fs';
import * as path from 'path';
import { useAppStore } from '@/store/useAppStore';
import { voiceCaptionPlan } from '@/features/chat/voiceCaptionPolicy';
import { voiceCaptionStrings, VOICE_CAPTION_LOCALES } from '@/i18n/voiceCaptionStrings';
import { ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
type Persist = { merge: (p: unknown, c: unknown) => any; partialize: (s: unknown) => Record<string, unknown> };
const opts = (): Persist => (useAppStore as any).persist.getOptions();
const app0 = useAppStore.getState();
beforeEach(() => useAppStore.setState(app0, true));

describe('DF-3 policy: off by default, review by default, auto only by opt-in, cloud never without consent', () => {
  const base = { enabled: false, autoSend: false, onDeviceAvailable: true, cloudAvailable: false, cloudConsent: false };

  it('off: no caption is generated or sent', () => {
    expect(voiceCaptionPlan(base)).toEqual({ action: 'none', reason: 'off' });
    // the auto opt-in alone does nothing while captions are off
    expect(voiceCaptionPlan({ ...base, autoSend: true })).toEqual({ action: 'none', reason: 'off' });
  });

  it('on: the transcript is made on the device and shown for review (default)', () => {
    expect(voiceCaptionPlan({ ...base, enabled: true })).toEqual({ action: 'review', engine: 'on_device' });
  });

  it('auto send only with the separate opt-in', () => {
    expect(voiceCaptionPlan({ ...base, enabled: true, autoSend: true })).toEqual({ action: 'auto', engine: 'on_device' });
  });

  it('no on-device recognition: unavailable, never the cloud without consent', () => {
    expect(voiceCaptionPlan({ ...base, enabled: true, onDeviceAvailable: false })).toEqual({ action: 'none', reason: 'unavailable' });
    expect(voiceCaptionPlan({ ...base, enabled: true, onDeviceAvailable: false, cloudAvailable: true })).toEqual({ action: 'none', reason: 'unavailable' });
    expect(voiceCaptionPlan({ ...base, enabled: true, autoSend: true, onDeviceAvailable: false, cloudAvailable: true })).toEqual({ action: 'none', reason: 'unavailable' });
    // Only a separate cloud consent could ever allow a cloud engine (this app has none: see SpeechCaption).
    expect(voiceCaptionPlan({ ...base, enabled: true, onDeviceAvailable: false, cloudAvailable: true, cloudConsent: true })).toEqual({ action: 'review', engine: 'cloud' });
    // On-device is always preferred when it exists.
    expect(voiceCaptionPlan({ ...base, enabled: true, cloudAvailable: true, cloudConsent: true })).toEqual({ action: 'review', engine: 'on_device' });
  });

  it('the app has no cloud engine and keeps recognition on the device', () => {
    const sc = read('src/engines/SpeechCaption.ts');
    expect(sc).toMatch(/export const CLOUD_CAPTION_ENGINE_AVAILABLE = false;/);
    expect(sc).toMatch(/requiresOnDeviceRecognition: true/);
    expect(sc).toMatch(/m\.isRecognitionAvailable\(\) && m\.supportsOnDeviceRecognition\(\)/);
  });
});

describe('DF-3 settings: off for new and existing users, separate auto opt-in, every other preference kept', () => {
  it('new install: both off', () => {
    const s = useAppStore.getState();
    expect(s.voiceCaptionsEnabled).toBe(false);
    expect(s.voiceCaptionsAutoSend).toBe(false);
  });

  it('existing user (store saved before this setting): off, other saved preferences unchanged', () => {
    const old = { ...opts().partialize(useAppStore.getState()) } as Record<string, unknown>;
    delete old.voiceCaptionsEnabled;
    delete old.voiceCaptionsAutoSend;
    old.pocketOffsetDb = 7.5;
    old.autoPlayWalkieTalkie = true;
    const m = opts().merge(JSON.parse(JSON.stringify(old)), { ...useAppStore.getState() });
    expect(m.voiceCaptionsEnabled).toBe(false);
    expect(m.voiceCaptionsAutoSend).toBe(false);
    expect(m.pocketOffsetDb).toBe(7.5);
    expect(m.autoPlayWalkieTalkie).toBe(true);
  });

  it('the choices are saved and survive a restart; the auto opt-in is separate', () => {
    useAppStore.getState().setVoiceCaptionsEnabled(true);
    expect(useAppStore.getState().voiceCaptionsAutoSend).toBe(false);
    useAppStore.getState().setVoiceCaptionsAutoSend(true);
    const saved = JSON.parse(JSON.stringify(opts().partialize(useAppStore.getState())));
    expect(saved.voiceCaptionsEnabled).toBe(true);
    expect(saved.voiceCaptionsAutoSend).toBe(true);
    useAppStore.setState(app0, true);
    const m = opts().merge(saved, { ...useAppStore.getState() });
    expect([m.voiceCaptionsEnabled, m.voiceCaptionsAutoSend]).toEqual([true, true]);
  });

  it('turning captions off also clears the auto opt-in (it must be chosen again)', () => {
    useAppStore.getState().setVoiceCaptionsEnabled(true);
    useAppStore.getState().setVoiceCaptionsAutoSend(true);
    useAppStore.getState().setVoiceCaptionsEnabled(false);
    expect(useAppStore.getState().voiceCaptionsAutoSend).toBe(false);
  });

  it('the auto opt-in cannot be set while captions are off', () => {
    useAppStore.getState().setVoiceCaptionsAutoSend(true);
    expect(useAppStore.getState().voiceCaptionsAutoSend).toBe(false);
  });

  it('Settings > Voice shows the caption settings', () => {
    const settings = read('app/(modals)/settings.tsx');
    const walkie = settings.slice(settings.indexOf("{sec === 'walkie' ? ("), settings.indexOf("{sec === 'appearance' ? ("));
    expect(walkie).toMatch(/<VoiceCaptionSettings \/>/);
    const comp = read('src/features/settings/VoiceCaptionSettings.tsx');
    expect(comp).toMatch(/testID="voice-captions-enabled"/);
    expect(comp).toMatch(/testID="voice-captions-auto"[\s\S]*?disabled=\{!enabled\}/);
    expect(comp).toMatch(/!onDevice \? \(/);
  });
});

describe('DF-3 thread: review, edit or skip; auto only by opt-in; nothing without the setting', () => {
  const thread = read('app/(modals)/thread.tsx');
  const start = thread.indexOf('const dispatchVoice = async');
  const flow = thread.slice(start, thread.indexOf('const heldSec = audioVoiceEngine.heldDurationSec();', start));

  it('the plan decides before any transcription; off or unavailable deletes the recording and sends nothing', () => {
    expect(flow).toMatch(/const plan = voiceCaptionPlan\(\{/);
    expect(flow).toMatch(/cloudAvailable: CLOUD_CAPTION_ENGINE_AVAILABLE,\s*cloudConsent: false,/);
    expect(flow.indexOf('voiceCaptionPlan(')).toBeLessThan(flow.indexOf('captionVoiceFile('));
    expect(flow).toMatch(/if \(plan\.action === 'none' \|\| plan\.engine !== 'on_device'\) \{\s*if \(clip\.wavUri\) void mediaStore\.remove\(clip\.wavUri\);\s*return;\s*\}/);
    expect(flow).not.toMatch(/if \(captionAvailable\(\)\) \{/);
  });

  it('auto opt-in sends it labelled automatic; otherwise the review sheet opens with the transcript to edit', () => {
    expect(flow).toMatch(/if \(plan\.action === 'auto'\) \{\s*await p2pMeshController\.sendVoiceCaption\(sent\.id, cap, peerId, \{ auto: true \}\);/);
    expect(flow).toMatch(/setCaptionReview\(true\);\s*setCaptionDraft\(cap\);\s*setCaptionFor\(sent\);/);
    // only one automatic send in the whole screen
    expect((thread.match(/\{ auto: true \}/g) ?? []).length).toBe(1);
  });

  it('the review sheet: editable text, Skip sends nothing, Send sends the reviewed text (not labelled automatic)', () => {
    const sheet = thread.slice(thread.indexOf('<Modal visible={!!captionFor}'));
    expect(sheet).toMatch(/captionReview \? vc\.reviewTitle : copy\.voiceCaptionTitle/);
    expect(sheet).toMatch(/captionReview \? vc\.reviewSub : copy\.voiceCaptionSubtitle/);
    expect(sheet).toMatch(/onChangeText=\{setCaptionDraft\}/);
    expect(sheet).toMatch(/captionReview \? vc\.skip : copy\.voiceCaptionCancel/);
    expect(sheet).toMatch(/void p2pMeshController\.sendVoiceCaption\(m\.id, captionDraft, peerId\);/);
  });
});

describe('DF-3 strings: en, ar, ur and every shipped locale, same keys', () => {
  it('every language has every string, translated', () => {
    const en = voiceCaptionStrings('en');
    const keys = Object.keys(en).sort();
    expect(ALL_SUPPORTED_LANGUAGES.length).toBe(26);
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      expect([lang, VOICE_CAPTION_LOCALES[lang] !== undefined]).toEqual([lang, true]);
      const s = voiceCaptionStrings(lang);
      expect(Object.keys(s).sort()).toEqual(keys);
      for (const k of keys) {
        const v = (s as unknown as Record<string, string>)[k]!;
        expect([lang, k, v.trim().length > 0]).toEqual([lang, k, true]);
        if (lang !== 'en' && k !== 'skip') expect([lang, k, v === (en as unknown as Record<string, string>)[k]]).toEqual([lang, k, false]);
      }
    }
  });

  it('English says on-device, off unless turned on, review before sending, and no online service', () => {
    const s = voiceCaptionStrings('en');
    expect(s.settingDesc).toMatch(/on this phone only/);
    expect(s.settingDesc).toMatch(/Off unless you turn it on/);
    expect(s.settingDesc).toMatch(/before it is sent/);
    expect(s.autoDesc).toMatch(/without you checking/);
    expect(s.unavailable).toMatch(/never sent to an online service/);
  });
});
