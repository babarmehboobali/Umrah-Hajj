import {usePrivateVoice} from './usePrivateVoice';
import * as Haptics from '@/utils/haptics';
import { nativeAttachmentsEnabled } from '@/features/nearby/nativeAttachmentGate';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { photoViewerStrings } from '@/i18n/photoViewerStrings';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { audioVoiceEngine, VOICE_ISSUE_TEXT } from '@/engines/AudioVoiceEngine';
import { makeChatPhoto, pickChatPhotos } from '@/engines/ImageTools';
import { base64ToBytes } from '@/engines/BeaconProtocol';
import { canStageNativeMedia, prepareNativeAttachment, warmNativeAttachmentRoute } from '@/features/nearby/nearbyFriends';

const ENABLED = nativeAttachmentsEnabled;
const C = PlatinumTheme.colors;
type Recording = { send: NonNullable<ReturnType<typeof prepareNativeAttachment>>; pending: ReturnType<typeof audioVoiceEngine.startRecording>; cancelled: boolean; finishing?: boolean; timer?: ReturnType<typeof setTimeout> };

export function NativeFriendMediaActions({peer}: {peer:string}) {
  const language=useAppStore(s=>s.language);
  const strings = t(language);
  const [ready,setReady] = useState(false);
  const [recording,setRecording] = useState(false);
  const [busy,setBusy] = useState(false);
  const [preparing,setPreparing] = useState<{done:number;of:number}|null>(null);
  const record = useRef<Recording | undefined>(undefined);
  const live = useRef(false);
  const working = useRef(false);

  async function finish(cancel = false) {
    const current = record.current;
    if (!current) return;
    current.cancelled ||= cancel;
    if (current.finishing) return;
    current.finishing = true;
    if (current.timer) clearTimeout(current.timer);
    try {
      const issue = await current.pending;
      if (issue) {
        if (!current.cancelled && live.current) Alert.alert('Voice note',VOICE_ISSUE_TEXT[issue]);
        return;
      }
      if (current.cancelled || !live.current) {
        await audioVoiceEngine.cancelRecording();
        return;
      }
      const clip = await audioVoiceEngine.stopAndEncodeOpus({maxSec:25,holdMaxSec:25,bitrate:16_000});
      if (!clip.ok) throw new Error(VOICE_ISSUE_TEXT[clip.issue]);
      if (!current.cancelled && live.current) {
        await current.send('Voice note.opus',base64ToBytes(clip.opusBase64),
          {kind:'voice',durationMs:Math.round(clip.durationSec * 1000)});
      }
    } catch (error) {
      await audioVoiceEngine.cancelRecording().catch(() => {});
      if (!current.cancelled && live.current) {
        Alert.alert('Voice note',error instanceof Error ? error.message : 'Could not send the recording.');
      }
    } finally {
      audioVoiceEngine.clearHeldPcm();
      if (record.current === current) record.current = undefined;
      if (live.current) setRecording(false);
    }
  }

  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    if (!ENABLED) return;
    live.current = true;
    const refresh = () => {
      warmNativeAttachmentRoute(peer);
      setReady(canStageNativeMedia(peer));
    };
    refresh();
    const timer = setInterval(refresh,1_000);
    const foreground = AppState.addEventListener('change',state => {
      if (state !== 'active') void finishRef.current(true);
    });
    return () => {
      live.current = false;
      clearInterval(timer);
      foreground.remove();
      void finishRef.current(true);
    };
  }, [peer]);

  const gesture=usePrivateVoice(language,recording,voice,cancel=>void finishRef.current(cancel),true);
  if (!ENABLED) return null;

  async function photo(source: 'camera' | 'library') {
    if (record.current || working.current) return;
    const send = prepareNativeAttachment(peer,true);
    if (!send) { Alert.alert('Photo','Nearby media is unavailable for this contact right now.'); return; }
    working.current = true;
    setBusy(true);
    try {
      const choices = await pickChatPhotos(source);
      // QA18: show progress at once; the photo bubble appears as soon as it is stored.
      if (choices.length && live.current) setPreparing({done:0,of:choices.length});
      for (const selected of choices) {
      if (!live.current) return;
      // Use the existing chat photo settings. The transfer sends those bytes unchanged.
      const result = await makeChatPhoto(selected,100_000);
      if (!result) throw new Error('Could not prepare the photo.');
      if (live.current) await send('Photo.jpg',base64ToBytes(result.b64),{kind:'image'});
      if (live.current) setPreparing(v=>v?{...v,done:v.done+1}:v);
      }
    } catch (error) {
      if (live.current) Alert.alert('Photo',error instanceof Error ? error.message : 'Could not send the photo.');
    } finally {
      working.current = false;
      if (live.current) { setBusy(false); setPreparing(null); }
    }
  }

  function voice() {
    if (record.current) { void finish(); return; }
    if (working.current) return;
    if (!ready) { Alert.alert(strings.threadVoiceAlertTitle, 'Nearby media is unavailable for this contact right now.'); return; }
    const send = prepareNativeAttachment(peer,true);
    if (!send) return;
    const pending = audioVoiceEngine.startRecording();
    const current: Recording = {send,pending,cancelled:false};
    record.current = current;
    setRecording(true);
    current.timer = setTimeout(() => void finishRef.current(),25_000);
    void pending.then(issue => {
      if (issue && record.current === current) void finishRef.current();
      if(!issue&&record.current===current&&!current.finishing)void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    },() => { if (record.current === current) void finishRef.current(); });
  }

  return <>
    <Pressable testID="friendNativeCamera" accessibilityRole="button" accessibilityLabel={strings.threadAttachPhotoCamera}
      disabled={busy || recording} onPress={() => void photo('camera')} style={styles.action}>
      <Ionicons name="camera-outline" size={23} color={C.cyan} />
    </Pressable>
    <Pressable testID="friendNativePhoto" accessibilityRole="button" accessibilityLabel={strings.threadAttachPhotoGallery}
      disabled={busy || recording} onPress={() => void photo('library')} style={styles.action}>
      <Ionicons name="image-outline" size={23} color={C.cyan} />
    </Pressable>
    <View testID="friendNativeVoice" accessible accessibilityRole="button"
      accessibilityLabel={recording ? 'Send voice note' : 'Record a voice note'} {...(!busy?gesture.handlers:{})} onAccessibilityTap={gesture.toggle} style={styles.action}>
      <Ionicons name={recording ? 'stop-circle-outline' : 'mic-outline'} size={23} color={recording ? C.danger : C.cyan} />
      {recording && <Text style={[styles.label,{maxWidth:155}]}>{gesture.elapsed} · {gesture.hint}</Text>}
    </View>
    {preparing && <View testID="friendPhotoPreparing" accessibilityLiveRegion="polite" style={styles.preparing}>
      <ActivityIndicator size="small" color={C.cyan} />
      <Text style={styles.preparingText}>{photoViewerStrings(language).preparing}{preparing.of>1?` ${Math.min(preparing.done+1,preparing.of)}/${preparing.of}`:''}</Text>
    </View>}
    {recording && <Pressable accessibilityRole="button" accessibilityLabel={strings.cancel} onPress={() => void finish(true)} style={styles.action}>
      <Ionicons name="close" size={23} color={C.danger} />
    </Pressable>}
  </>;
}

const styles = StyleSheet.create({
  action:{minHeight:48,minWidth:48,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6},
  label:{color:C.cyan},
  preparing:{minHeight:48,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:6},
  preparingText:{color:C.textSecondary,fontSize:13},
});
