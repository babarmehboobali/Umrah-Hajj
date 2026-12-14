import {useEffect,useMemo,useRef,useState} from 'react';
import {PanResponder} from 'react-native';
import * as Haptics from '@/utils/haptics';
import {getThreadCopy} from '@/i18n/threadCopy';
import {isRtlLanguage} from '@/i18n/translations';
import {discardVoice} from './voiceMovement';

// Use the same release gesture and localized feedback as the group microphone.
// A pending permission request or teardown never sends an interrupted capture.
export function usePrivateVoice(language:Parameters<typeof getThreadCopy>[0],recording:boolean,
  start:()=>void,finish:(cancel:boolean)=>void,allowTap:boolean) {
  const [seconds,setSeconds]=useState(0);
  const [discard,setDiscard]=useState(false);
  const move=useRef(false),since=useRef(0),hadRecording=useRef(false);
  const actions=useRef({start,finish,recording,language});
  actions.current={start,finish,recording,language};
  useEffect(()=>{
    setSeconds(0);
    if(!recording){move.current=false;setDiscard(false);return;}
    const at=Date.now();
    const timer=setInterval(()=>setSeconds(Math.min(25,Math.floor((Date.now()-at)/1000))),1000);
    return ()=>clearInterval(timer);
  },[recording]);
  const pan=useMemo(()=>PanResponder.create({
    onStartShouldSetPanResponder:()=>true,
    onPanResponderGrant:()=>{
      move.current=false;setDiscard(false);since.current=Date.now();
      hadRecording.current=actions.current.recording;
      if(!hadRecording.current)actions.current.start();
    },
    onPanResponderMove:(_,g)=>{
      const cancel=discardVoice(isRtlLanguage(actions.current.language),g.dx);
      if(move.current===cancel)return;
      move.current=cancel;setDiscard(cancel);
      if(cancel)void Haptics.selectionAsync();
    },
    onPanResponderRelease:()=>{
      if(!move.current&&allowTap&&!hadRecording.current&&Date.now()-since.current<500)return;
      actions.current.finish(move.current);
    },
    onPanResponderTerminate:()=>actions.current.finish(true),
  }),[allowTap]);
  const copy=getThreadCopy(language);
  return {handlers:pan.panHandlers,hint:discard?copy.releaseToCancel:copy.slideToCancel,
    elapsed:'0:'+String(seconds).padStart(2,'0'),discard,
    toggle:()=>recording?finish(false):start(),cancel:()=>finish(true)};
}
