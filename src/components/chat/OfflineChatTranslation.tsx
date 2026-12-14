import React, {useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Modal,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {requireOptionalNativeModule} from 'expo-modules-core';
import {Ionicons} from '@expo/vector-icons';
import {PlatinumTheme} from '@/theme/platinumTheme';
import {chatLanguages,installPacks,enableTranslation,validPair,type TranslationPair,type Translator} from '@/features/nearby/translationPolicy';

const C=PlatinumTheme.colors;
const native = process.env.EXPO_PUBLIC_SMARTPATH_TRANSLATION_QA === '1'
  ? requireOptionalNativeModule<{offlineChatTranslation:Translator}>('UmrahP2PBridge') : null;
const call: Translator = (...args) => native ? native.offlineChatTranslation(...args) : Promise.resolve(null);
const label=(code:string)=>chatLanguages.find(([key])=>key===code)?.[1]??code;
export function TranslationBar({language,pair,change}:{language:string;pair:TranslationPair|null;change:(p:TranslationPair|null)=>void}) {
  const [open,setOpen]=useState(false);
  const [choose,setChoose]=useState<'from'|'to'|null>(null);
  const [p,setPair]=useState<TranslationPair>({from:'en',to:language!=='en'&&chatLanguages.some(([k])=>k===language)?language:'ur'});
  const [phase,setPhase]=useState<'idle'|'busy'|'failed'|'missing'|'paused'|'cancelled'|'ready'>('idle');
  const [packs,report]=useState<{done:number;total:number;code:string}|null>(null);
  const generation=useRef(0);
  function stop(mode:'paused'|'cancelled'){generation.current++;setPhase(mode);}

  useEffect(()=>()=>{generation.current++;},[]);
  if(!native?.offlineChatTranslation) return null;
  function close(){generation.current++;setOpen(false);setChoose(null);report(null);setPhase('idle');}
  async function enable(){
    const seq=++generation.current;
    const consent=phase==='missing'||phase==='paused';
    setPhase('busy');report(null);
    const status=await (consent?installPacks(call,p,()=>seq===generation.current,(done,total,code)=>{
      if(seq===generation.current)report({done,total,code});
    }):enableTranslation(call,p,false)).catch(()=>'failed');
    if(seq!==generation.current)return;
    if(status==='ready'){change(p);if(consent)setPhase('ready');else close();}
    else setPhase(status==='missing'?'missing':'failed');
  }
  const busy=phase==='busy';
  return <View>
    <Pressable testID="chat-translate" accessibilityRole="button" onPress={()=>{if(pair)setPair(pair);setOpen(true);}} style={s.row}>
      <Ionicons name="language-outline" size={19} color={C.emerald}/>
      <Text style={s.label}>{pair?label(pair.from)+' → '+label(pair.to):'Offline translation'}</Text>
      <Ionicons name="chevron-down" size={16} color={C.textMuted}/>
    </Pressable>
    <Modal transparent visible={open} animationType="fade" onRequestClose={close}>
      <View style={s.overlay}>
        <View style={s.card}>
          <View style={s.heading}><Text style={s.title}>Offline translation</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={s.close}><Ionicons name="close" size={22} color={C.textPrimary}/></Pressable></View>
          <ScrollView keyboardShouldPersistTaps="handled">
          {choose ? chatLanguages.map(([k,l])=><Pressable key={k} accessibilityRole="button" style={s.option}
            onPress={()=>{setPair({...p,[choose]:k});setPhase('idle');setChoose(null);}}>
            <Text style={s.label}>{l}</Text>{p[choose]===k&&<Ionicons name="checkmark" color={C.emerald} size={20}/>}
          </Pressable>) : <>
            <Text style={s.note}>Show a translation below incoming text while this chat is open. Your original messages stay unchanged.</Text>
            {(['from','to'] as const).map(k=><Pressable key={k} style={s.option} disabled={busy} accessibilityRole="button" onPress={()=>{report(null);setChoose(k);}}>
              <Text style={s.note}>{k==='from'?'From':'To'}</Text><Text style={s.label}>{label(p[k])} ▾</Text></Pressable>)}
            <Pressable style={s.row} accessibilityRole="button" disabled={busy} onPress={()=>{report(null);setPair({to:p.from,from:p.to});setPhase('idle');}}>
              <Ionicons name="swap-horizontal" size={19} color={C.emerald}/><Text style={s.label}>Swap languages</Text>
            </Pressable>
            <Text style={s.note}>Google Translate processes text on this phone. Packs need Wi-Fi to install and can use tens of MB each. Automatic translations can be inaccurate.</Text>
            {!validPair(p)&&<Text style={s.note}>Choose two different languages.</Text>}
            {phase==='failed'&&<Text accessibilityRole="alert" style={s.note}>Language pack unavailable. Check Wi-Fi and free space, then retry.</Text>}
            {phase==='missing'&&<Text style={s.note}>Download the missing pack over Wi-Fi to use this pair offline.</Text>}
            {packs&&(busy||phase==='ready'||phase==='paused')&&<>
              <Text style={s.note} accessibilityLiveRegion="polite">{Math.floor(100*packs.done/packs.total)}% of packs installed · {packs.done} of {packs.total}</Text>
              <View accessibilityRole="progressbar" accessibilityValue={{min:0,max:packs.total,now:packs.done}} style={{height:6,borderRadius:3,backgroundColor:'#7896a440',overflow:'hidden'}}>
                <View style={{backgroundColor:C.emerald,height:6,width:(100*packs.done/packs.total+'%') as import('react-native').DimensionValue}}/>
              </View>
              {busy&&!!packs.code&&<Text style={s.note}>Waiting for Wi-Fi or downloading {label(packs.code)}. Byte progress is unavailable.</Text>}
              {phase==='paused'&&<Text style={s.note}>Queue paused. Resume checks already installed packs.</Text>}
              {phase!=='ready'&&<Text style={s.note}>Closing, pausing or cancelling stops the queue. Google may finish the current pack.</Text>}
              {busy&&<Pressable style={s.row} accessibilityRole="button" onPress={()=>stop('paused')}><Text style={s.label}>Pause queue</Text></Pressable>}
              {phase!=='ready'&&<Pressable style={s.row} accessibilityRole="button" onPress={()=>stop('cancelled')}><Text style={s.label}>Cancel queue</Text></Pressable>}
            </>}
            {phase==='cancelled'&&<Text style={s.note}>Queue cancelled. The current pack may finish. Installed packs are kept.</Text>}
            <Pressable disabled={busy||!validPair(p)} style={[s.primary,!validPair(p)&&{opacity:0.45}]} accessibilityRole="button" onPress={()=>phase==='ready'?close():void enable()}>
              {busy?<ActivityIndicator color="#fff"/>:<Text style={s.action}>{phase==='ready'?'Done':phase==='paused'?'Resume queue':phase==='missing'?'Download over Wi-Fi':phase==='failed'?'Retry':'Translate this chat'}</Text>}
            </Pressable>
            {pair&&<Pressable accessibilityRole="button" style={s.row} onPress={()=>{change(null);close();}}><Text style={s.label}>Turn off translation</Text></Pressable>}
          </>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
}

export function InlineTranslation({pair,text,visible}:{pair:TranslationPair;text:string;visible:boolean}) {
  const [result,show]=useState<string|null>(null);
  useEffect(()=>{
    if(!visible||result!==null||!validPair(pair))return;
    let active=true;
    void call('translate',pair.from,pair.to,text).then(value=>{
      if(active)show(typeof value==='string'&&value.trim()?value:'');
    }).catch(()=>{if(active)show('');});
    return ()=>{active=false;};
  },[pair,text,visible,result]);
  if(result===null)return null;
  return <View style={s.answer}>
    {!!result&&<Text selectable style={[s.translated,{textAlign:['ur','ar','fa'].includes(pair.to)?'right':'left'}]}>{result}</Text>}
    <Text style={s.caption}>{result?'Auto-translated by Google Translate':'Translation unavailable. Check the language pack.'}</Text>
  </View>;
}
const s=StyleSheet.create({
  row:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,paddingHorizontal:12},
  label:{fontSize:15,color:C.emerald,fontWeight:'600',flexShrink:1},
  overlay:{flex:1,backgroundColor:'rgba(0,0,0,0.42)',justifyContent:'center',padding:20},
  card:{width:'100%',maxWidth:460,maxHeight:'85%',alignSelf:'center',backgroundColor:C.surface,borderRadius:22,padding:20},
  heading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  title:{fontSize:20,fontWeight:'700',color:C.textPrimary,flexShrink:1},
  close:{width:44,height:44,justifyContent:'center',alignItems:'center'},
  note:{fontSize:15,color:C.textPrimary,lineHeight:22,marginVertical:6},
  option:{flexDirection:'row',alignItems:'center',minHeight:50,justifyContent:'space-between',borderBottomColor:C.border,borderBottomWidth:StyleSheet.hairlineWidth},
  primary:{marginTop:14,minHeight:48,padding:12,borderRadius:14,alignItems:'center',backgroundColor:'#09675e'},
  action:{fontSize:16,color:'#fff',fontWeight:'600'},
  answer:{marginTop:8,paddingTop:6,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:C.border},
  translated:{fontSize:16,lineHeight:23,color:C.textPrimary},
  caption:{fontSize:12,color:C.textMuted,marginTop:3},
});
