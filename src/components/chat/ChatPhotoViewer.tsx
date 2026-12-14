import React,{useMemo,useRef,useState,useEffect} from 'react';
import {Alert,Image,Modal,PanResponder,Platform,Pressable,ScrollView,Text,View,useWindowDimensions,type GestureResponderEvent} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import * as FS from 'expo-file-system/legacy';
import {UmrahP2PBridge} from '@modules/umrah-p2p-bridge';
import {Ionicons} from '@/components/ui/Icon';
import {useAppStore} from '@/store/useAppStore';
import {photoViewerStrings} from '@/i18n/photoViewerStrings';
import {boundZoom,JPEG_PREFIX,localMedia} from '@/features/chat/chatActions';
import {runViewerAction,type ViewerAction} from '@/features/chat/photoViewerActions';

export type {ViewerAction} from '@/features/chat/photoViewerActions';
/** Shown by the Info action. Width and height fall back to the decoded image size. */
export type PhotoInfo={sender?:string;time?:number;bytes?:number;width?:number;height?:number};
type Options={uri:string|null;onClose:()=>void;allowCopy?:()=>boolean;onShare?:()=>void;
  /** Message-bound actions (Forward, Delete…). Non-danger actions come first in the bar, danger actions last. */
  actions?:ViewerAction[];info?:PhotoInfo};
export function ChatPhotoViewer({uri,onClose,allowCopy,onShare,actions,info}:Options){
  if(!uri)return null;
  return <OpenPhoto key={uri.startsWith(JPEG_PREFIX)?'private':uri} uri={uri} onClose={onClose} allowCopy={allowCopy} onShare={onShare} actions={actions} info={info}/>;
}
const sizeText=(n:number)=>n<1024?n+' B':n>=1048576?(n/1048576).toFixed(2)+' MiB':(n/1024).toFixed(1)+' KiB';
function OpenPhoto({uri,onClose,allowCopy,onShare,actions,info}:Options&{uri:string}){
  const s=photoViewerStrings(useAppStore(st=>st.language));
  const {width,height}=useWindowDimensions();
  const landscape=width>height;
  const [ready,setReady]=useState(false), [busy,setBusy]=useState(false);
  const frame=useRef({w:0,h:0}), current=useRef({scale:1,x:0,y:0}),lastTap=useRef(0),natural=useRef({w:0,h:0});
  const active=useRef(true), saving=useRef(false), canCopy=useRef(allowCopy);
  canCopy.current=allowCopy;
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  const [pose,setPose]=useState(current.current);
  function zoom(z:number,x=0,y=0){
    current.current=boundZoom(frame.current.w,frame.current.h,z,x,y);
    setPose(current.current);
  }
  const responder=useMemo(()=>{
    function point(e:GestureResponderEvent){
      const [a,b]=e.nativeEvent.touches;
      if(!a)return null;
      return {x:b?(a.pageX+b.pageX)/2:a.pageX,y:b?(a.pageY+b.pageY)/2:a.pageY,
        gap:b?Math.hypot(a.pageX-b.pageX,a.pageY-b.pageY):0};
    }
    let prev:ReturnType<typeof point>=null, moved=false;
    return PanResponder.create({onStartShouldSetPanResponder:()=>true,onMoveShouldSetPanResponder:()=>true,
      onPanResponderGrant:e=>{prev=point(e);moved=false;},
      onPanResponderMove:(e,g)=>{
        const next=point(e),old=prev;prev=next;
        if(!next||!old)return;
        moved=moved||!!next.gap||Math.abs(g.dx)+Math.abs(g.dy)>6;
        if(!!next.gap!==!!old.gap)return;
        const {scale,x,y}=current.current;
        zoom(old.gap>2?scale*next.gap/old.gap:scale,x+next.x-old.x,y+next.y-old.y);
      },
      onPanResponderRelease:()=>{
        if(moved){lastTap.current=0;return;}
        const now=Date.now();
        if(now-lastTap.current<300){zoom(current.current.scale>1?1:2);lastTap.current=0;}
        else lastTap.current=now;
      }});
  },[]);
  async function copy(toGallery:boolean){
    if(saving.current||!active.current||!ready)return;
    saving.current=true;setBusy(true);
    try{
      if(canCopy.current&&!canCopy.current())throw Error();
      const data=uri.startsWith(JPEG_PREFIX)?uri.slice(JPEG_PREFIX.length):
        localMedia(uri,FS.documentDirectory,'jpg')?await FS.readAsStringAsync(uri,{encoding:FS.EncodingType.Base64}):null;
      if(!data||!active.current||(canCopy.current&&!canCopy.current()))throw Error();
      const ok=await UmrahP2PBridge.saveChatPhoto(data,toGallery);
      if(!ok)throw Error();
      if(active.current)Alert.alert(toGallery?'Saved to gallery':'Saved to Downloads');
    }catch{if(active.current)Alert.alert('Photo could not be saved','Check the photo and available storage.');}
    finally{saving.current=false;if(active.current)setBusy(false);}
  }
  function ask(gallery:boolean){
    Alert.alert(gallery?'Save to gallery?':'Save to Downloads?',
      'This copy will be outside the private chat. Removing the message will not remove the copy.',
      [{text:'Cancel',style:'cancel'},{text:'Save',onPress:()=>void copy(gallery)}]);
  }
  function showInfo(){
    const w=info?.width||natural.current.w, h=info?.height||natural.current.h;
    const lines=[
      s.sender+': '+(info?.sender?.trim()||s.unknown),
      s.time+': '+(info?.time?new Date(info.time).toLocaleString():s.unknown),
      ...(info?.bytes?[s.size+': '+sizeText(info.bytes)]:[]),
      ...(w&&h?[s.dimensions+': '+w+' × '+h]:[]),
    ];
    Alert.alert(s.infoTitle,lines.join('\n'));
  }
  const exportable=()=>Platform.OS==='android'&&Number(Platform.Version)>=29&&(!canCopy.current||canCopy.current());
  const own=actions??[];
  // Built-in actions re-check the caller's allowCopy both when shown and when pressed (copy() checks it again).
  const bar:ViewerAction[]=[
    ...own.filter(a=>!a.danger),
    {key:'saveGallery',label:s.saveGallery,icon:'image-outline',allowed:exportable,run:()=>ask(true)},
    {key:'saveDownloads',label:s.saveDownloads,icon:'download-outline',allowed:exportable,run:()=>ask(false)},
    ...(onShare?[{key:'share',label:s.share,icon:'share-social-outline' as const,allowed:()=>exportable()&&!!canCopy.current?.(),run:onShare}]:[]),
    ...(info?[{key:'info',label:s.info,icon:'information-circle-outline' as const,allowed:()=>true,run:showInfo}]:[]),
    ...own.filter(a=>a.danger),
  ];
  const shown=bar.filter(a=>{try{return a.allowed();}catch{return false;}});
  const needsPhoto=(k:string)=>k==='saveGallery'||k==='saveDownloads'||k==='share'||k==='forward';
  function press(a:ViewerAction){
    if(!active.current||saving.current||(needsPhoto(a.key)&&!ready))return;
    runViewerAction(a,()=>Alert.alert(s.unavailableTitle,s.unavailableBody));
  }
  const button=(label:string,fn:()=>void,disabled=false)=><Pressable key={label} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={fn}
    accessibilityState={{disabled}} style={({pressed})=>({minHeight:48,minWidth:48,paddingHorizontal:14,borderRadius:22,justifyContent:'center',alignItems:'center',backgroundColor:pressed?'#166658':'#20313d',opacity:disabled ? 0.45 : 1})}>
    <Text maxFontSizeMultiplier={1.6} style={{fontWeight:'600',color:'white'}}>{label}</Text></Pressable>;
  const zoomRow=<ScrollView horizontal style={{flexGrow:landscape?1:0}} contentContainerStyle={{gap:6,flexGrow:1,justifyContent:'center'}}>
    {button(s.zoomOut,()=>zoom(pose.scale/1.5,pose.x,pose.y),pose.scale<=1)}
    {button(s.fit,()=>zoom(1))}{button(s.zoomIn,()=>zoom(pose.scale*1.5,pose.x,pose.y),pose.scale>=6)}
  </ScrollView>;
  return <Modal visible onRequestClose={onClose} animationType="fade" supportedOrientations={['portrait','landscape']}>
    <SafeAreaView style={{flex:1,padding:8,backgroundColor:'#08121b'}}>
      <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6}}>
        {button(s.close,onClose)}{landscape&&zoomRow}<Text style={{color:'white'}}>{Math.round(100*pose.scale)}%</Text>
      </View>
      <View style={{flex:1,overflow:'hidden',marginVertical:landscape?4:8}} {...responder.panHandlers}
        onLayout={e=>{const {width:w,height:h}=e.nativeEvent.layout;frame.current={w,h};zoom(1);}}>
        <Image accessibilityLabel="Photo" source={{uri}} onLoad={e=>{const src=e?.nativeEvent?.source;if(src)natural.current={w:src.width,h:src.height};setReady(true);}}
          onError={()=>{setReady(false);Alert.alert('Photo unavailable');}} resizeMode="contain"
          style={{width:'100%',height:'100%',transform:[{translateX:pose.x},{translateY:pose.y},{scale:pose.scale}]}}/>
      </View>
      {!landscape&&zoomRow}
      {shown.length>0&&<ScrollView testID="photoViewerActions" horizontal accessibilityLabel={s.actions} style={{flexGrow:0,marginTop:landscape?2:8}}
        contentContainerStyle={{gap:4,flexGrow:1,justifyContent:'center',paddingHorizontal:2}}>
        {shown.map(a=>{
          const disabled=busy||(needsPhoto(a.key)&&!ready);
          const tint=a.danger?'#ff9b8f':'white';
          return <Pressable key={a.key} testID={'photoViewerAction-'+a.key} accessibilityRole="button" accessibilityLabel={a.label}
            accessibilityState={{disabled}} disabled={disabled} onPress={()=>press(a)}
            style={({pressed})=>({minWidth:64,maxWidth:104,minHeight:56,paddingHorizontal:6,paddingVertical:landscape?4:6,borderRadius:14,
              alignItems:'center',justifyContent:'center',gap:3,backgroundColor:pressed?'#166658':'#20313d',opacity:disabled?0.45:1})}>
            <Ionicons name={a.icon} size={22} color={tint}/>
            <Text numberOfLines={2} maxFontSizeMultiplier={1.5} style={{color:tint,fontSize:12,fontWeight:'600',textAlign:'center'}}>{a.label}</Text>
          </Pressable>;
        })}
      </ScrollView>}
    </SafeAreaView>
  </Modal>;
}
