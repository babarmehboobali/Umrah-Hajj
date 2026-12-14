import {captureOperationOrigin,operationOriginCurrent} from '@/engines/FriendCallOrigin';
import {privateTransmissionBlocked} from '@/engines/PrivateTransmissionAuthority';
import {exportVerifiedFile} from '@/features/nearby/attachmentExport';
import {validFileJpeg,jpegFileName} from '@/features/nearby/directAttachmentMedia';
import {previewUri} from '@/features/nearby/transferPreview';
import { Platform } from 'react-native';
import {ChatPhotoViewer} from './ChatPhotoViewer';
import {ForwardButton,privatePeerTrusted,usePrivateForward} from './ForwardPrivate';
import {privatePhotoCopyAllowed,privatePhotoViewerActions,privateRecallAllowed} from '@/features/chat/photoViewerActions';
import {useAppStore} from '@/store/useAppStore';
import {t} from '@/i18n/translations';
import { observeRate, estimate, type Sample } from '@/features/nearby/transferSpeed';
import { nativeAttachmentsEnabled } from '@/features/nearby/nativeAttachmentGate';
import React, { useEffect, useRef, useState } from 'react';
import { useWindowDimensions, type DimensionValue, Alert, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Crypto from 'expo-crypto';
import { pickChatFiles } from '@/engines/ImageTools';
import { cleanPickedAttachment, readDirectAttachmentFile } from '@/features/nearby/directAttachmentFile';
import { VoiceBubble } from './VoiceBubble';
import { mediaStatus } from '@/features/nearby/attachmentTimeline';
import { bytesToBase64 } from '@/engines/BeaconProtocol';
import type { AttachmentView as Item } from '@/features/nearby/directAttachments';
import {
  canSendNativeAttachment, removePrivateAttachment, controlPrivateTransfer,
  listNativeAttachments,
  prepareNativeAttachment,
  readNativeAttachment,
  warmNativeAttachmentRoute,
} from '@/features/nearby/nearbyFriends';

import { communicationQa, communicationQaEnabled } from '@/features/nearby/communicationQa';

const ENABLED = nativeAttachmentsEnabled;

type Row = import('@/features/nearby/directAttachments').AttachmentView;
const EMPTY: Row[] = [];
export function useDirectItems(peer:string | undefined, active:boolean, focused:boolean) {
  // AppState becomes inactive during Android's picker. The private list must still
  // disappear immediately. Keep only the confirmed request on the focused chat.
  type Request={file:Row;authorized:()=>boolean;directory?:string};
  const saving=useRef<Request|null>(null);
  const visible=useRef(false);
  const [approved,setApproved]=useState<Request|null>(null);
  React.useLayoutEffect(()=>{
    visible.current=active && focused;
    return ()=>{visible.current=false;};
  },[peer,active,focused]);
  React.useLayoutEffect(()=>{
    setApproved(null);
    return ()=>{saving.current=null;};
  },[peer,focused]);
  async function chooseFolder(file:Row){
    if(saving.current || !visible.current || !peer || file.peer!==peer ||
       file.media || !file.complete || file.removed || privateTransmissionBlocked())return;
    const owner=captureOperationOrigin();
    if(!owner?.pk)return;
    const req:Request={file,authorized:()=>operationOriginCurrent(owner) && !privateTransmissionBlocked()};
    saving.current=req;
    try {
      const grant=await FS.StorageAccessFramework.requestDirectoryPermissionsAsync();
      if(saving.current!==req)return;
      if(!grant.granted){saving.current=null;return;}
      req.directory=grant.directoryUri;
      setApproved(req);
    }catch{
      if(saving.current===req){saving.current=null;Alert.alert('Could not open the folder picker');}
    }
  }
  useEffect(()=>{
    if(!approved || !active || !focused || saving.current!==approved)return;
    const {file,directory}=approved;
    if(!directory || file.peer!==peer)return;
    setApproved(null);
    const current=()=>visible.current && saving.current===approved && approved.authorized();
    const saf=FS.StorageAccessFramework;
    void exportVerifiedFile(file,{
      current, rows:()=>listNativeAttachments(peer),
      read:()=>readNativeAttachment(peer,file.id,file.mine),
      create:(name,bytes)=>saf.createFileAsync(directory,name,
        jpegFileName(file.name)&&validFileJpeg(bytes)?'image/jpeg':'application/octet-stream'),
      write:(dest,bytes)=>saf.writeAsStringAsync(dest,bytesToBase64(bytes),{encoding:FS.EncodingType.Base64}),
    }).then(()=>{if(current())Alert.alert('File saved');})
      .catch(()=>{if(current())Alert.alert('Could not save file','Check the attachment, folder and available space.');})
      .finally(()=>{if(saving.current===approved)saving.current=null;});
  },[approved,active,focused,peer]);
  const [state,set] = useState<{peer:string;rows:Row[];ready:boolean;typed:boolean}>();
  useEffect(() => {
    set(undefined);
    if (!active || !ENABLED || !peer) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh(id:string) {
      try {
        warmNativeAttachmentRoute(id);
        const rows = await listNativeAttachments(id);
        if (!live) return;
        const ready=canSendNativeAttachment(id), typed=canSendNativeAttachment(id,true);
        set(last=>last?.peer===id && ready===last.ready && typed===last.typed && last.rows.length===rows.length &&
          rows.every((x,i)=>x===last.rows[i]) ? last : {peer:id,ready,typed,rows});
      } catch { if (live) set(undefined); }
      if (live) timer=setTimeout(()=>void refresh(id),1000);
    }
    void refresh(peer);
    return ()=>{live=false;clearTimeout(timer);};
  },[peer,active]);
  return active && peer && state?.peer===peer ? {...state,chooseFolder} : {rows:EMPTY,ready:false,typed:false,chooseFolder};
}

export function DirectAttachmentPanel({peer,color,ready}:{peer:string;color:string;ready:boolean}) {
  const currentPeer=useRef(peer);
  const [busy,setBusy]=useState(false);
  currentPeer.current=peer;
  useEffect(()=>()=>{currentPeer.current='';},[]);
  if (!ENABLED || !peer) return null;
  async function add(type:'*/*'|'video/*'|'audio/*') {
    if (busy) return;
    const send=prepareNativeAttachment(peer,false);
    if (!send) return Alert.alert('Send file','File sharing is unavailable for this contact right now. Check privacy and battery settings.');
    setBusy(true);
    let files: Awaited<ReturnType<typeof pickChatFiles>> = [];
    let sent=0;
    try {
      files=await pickChatFiles(type);
      for (const file of files) {
        if (currentPeer.current!==peer) return;
        const data=await readDirectAttachmentFile(file.uri);
        if (currentPeer.current!==peer) return;
        const name=file.name.replace(/[\\/:\u0000-\u001f\u007f]/g,'_').trim().slice(0,100);
        await send(name||'Attachment',data);
        sent++;
      }
    } catch (e) {
      Alert.alert('Nearby files',(sent ? sent+' queued. ' : '')+(e instanceof Error ? e.message : 'Could not send this file.'));
    } finally {
      for (const file of files) await cleanPickedAttachment(file.uri).catch(()=>{});
      setBusy(false);
    }
  }
  return <View style={styles.panel}>
    {([['*/*','File'],['video/*','Video'],['audio/*','Audio or song']] as const).map(([type,label])=>
      <Pressable key={type} testID={type==='*/*'?'nativeNearbyAttachment':undefined}
        accessibilityLabel={type==='*/*'?'Send file':label} accessibilityRole="button"
        onPress={()=>void add(type)} disabled={busy} style={styles.choice}>
        <Text style={{color,fontWeight:'600'}}>{label}</Text>
      </Pressable>)}
    <Text style={{color,fontSize:12}}>{ready?'5 MiB each':'Can queue offline'}</Text>
  </View>;
}

type Detail = {key:string; data:string|null};
export function DirectAttachmentBubble({chooseFolder,peer,item,ready,name,color,ink,canRecall,forMe,forAll,cancel}:{
  chooseFolder:(file:Item)=>Promise<void>;peer:string;item:Item;ready:boolean;name:string;color:string;ink:string;canRecall:boolean;forMe:string;forAll:string;cancel:string
}) {
  const key=JSON.stringify([peer,item.scope,item.id,item.hash,item.mine]);
  const [detail,setDetail]=useState<Detail>();
  const [zoom,setZoom]=useState(false);
  const [busy,setBusy]=useState(false);
  const [retry,setRetry]=useState(0);
  const mounted=useRef(true);
  const kind=item.media?.kind;
  const photoFile=!kind && jpegFileName(item.name);
  const preview=React.useMemo(()=>previewUri(item.thumb),[item.thumb]);
  const activeKey=useRef(key);
  activeKey.current=key;
  const latest=useRef(item);
  latest.current=item;
  const forwardLabel=t(useAppStore(s=>s.language)).chatForwardAction;
  const fwd=usePrivateForward({peer,file:item});
  const {percent,label}=mediaStatus(item,ready);
  const stopped=item.complete || item.hold==='cancel'||item.remote==='cancel';
  const track=ready && !stopped && !item.remote && !item.hold;
  const samples=useRef<{id:string;points:Sample[]}>({id:'',points:[]});
  const [rate,setRate]=useState({key:'',text:''});
  useEffect(()=>{
    if(!track){samples.current={id:'',points:[]};setRate({key:'',text:''});return;}
    const now=Date.now();
    const points=observeRate(samples.current.id===key?samples.current.points:[],item.offset,now);
    samples.current={id:key,points};
    setRate({key,text:estimate(points,item.size,now)});
    const timer=setTimeout(()=>{samples.current={id:'',points:[]};setRate({key,text:'Waiting for progress'});},15000);
    return ()=>clearTimeout(timer);
  },[track,key,item.offset,item.size]);
  async function change(action:import('@/features/nearby/directAttachments').TransferAction){
    if (busy || !mounted.current) return;
    setBusy(true);
    try {
      if (!await controlPrivateTransfer(peer,item,action))throw Error();
    }catch{if(mounted.current)Alert.alert('Transfer changed','Check the current status and try again.');}
    finally{if(mounted.current)setBusy(false);}
  }
  const controls=stopped?[]:([
    ...(item.hold==='wait'?[['Download','download']]:item.hold==='pause'?[['Resume','resume']]:item.remote?[]:[['Pause','pause']]),
    [item.hold==='wait'?'Decline':'Cancel transfer','cancel']
  ] as [string,import('@/features/nearby/directAttachments').TransferAction][]);
  const value=detail?.key===key ? detail.data : undefined;
  const bytes=(n:number)=>n<1024?n+' B':n>=1048576?(n/1048576).toFixed(2)+' MiB':(n/1024).toFixed(1)+' KiB';
  useEffect(()=>{
    mounted.current=true;
    let live=true;
    setZoom(false);setDetail(undefined);
    if (item.complete && (kind||photoFile) && peer===item.peer) {
      void readNativeAttachment(peer,item.id,item.mine).then(result=>{
        if (!live) return;
        // completed() checks the full digest, media type and JPEG bounds. Never decode a partial image.
        const valid=!!result && result.media?.kind===kind && result.data.length===item.size &&
          (!photoFile || validFileJpeg(result.data));
        setDetail({key,data:valid && result ? bytesToBase64(result.data) : null});
        if (valid && !item.mine && kind==='image') communicationQa('media_ui_content',item.id,item.size);
      }).catch(()=>{if(live)setDetail({key,data:null});});
    }
    return ()=>{live=false;mounted.current=false;};
  },[key,item.complete,kind,photoFile,retry]);
  const uri=value && (kind==='image'||photoFile) ? 'data:image/jpeg;base64,'+value : undefined;
  async function remove(everyone:boolean) {
    if (!mounted.current || busy) return;
    setBusy(true);
    try {
      if (!await removePrivateAttachment(peer,item,everyone)) throw new Error();
      if (everyone) Alert.alert('Recall requested','The other phone must receive and apply the request. Saved copies may remain.');
    } catch {Alert.alert('Could not remove this item','Check your connection and try again.');}
    finally {setBusy(false);}
  }
  function menu(){
    const all=privateRecallAllowed(item,canRecall,Date.now());
    Alert.alert(item.name,'Removing here stops any remaining transfer on this phone. Saved copies may remain.',[
      {text:cancel,style:'cancel'},
      {text:forMe,style:'destructive',onPress:()=>void remove(false)},
      ...(all?[{text:forAll,style:'destructive' as const,onPress:()=>void remove(true)}]:[]),
    ]);
  }
  function askToSave(){
    Alert.alert('Save file?','A copy will leave this private chat. Removing the message will not remove your saved copy.',[
      {text:cancel,style:'cancel'},{text:'Choose folder',onPress:()=>{if(mounted.current && activeKey.current===key)void chooseFolder(item);}}]);
  }
  async function share(){
    if (busy || !mounted.current || activeKey.current!==key || !item.complete || kind) return;
    setBusy(true);
    let directory: string | undefined;
    try {
      const result=await readNativeAttachment(peer,item.id,item.mine);
      if(!mounted.current || activeKey.current!==key || !result || result.media) return;
      if (!FS.cacheDirectory || !(await Sharing.isAvailableAsync())) throw new Error('The saved attachment is unavailable.');
      directory = FS.cacheDirectory + 'qa-direct-share-' + Crypto.randomUUID() + '/';
      await FS.makeDirectoryAsync(directory);
      const uri = directory + encodeURIComponent(result.name === '.' || result.name === '..' ? 'Attachment' : result.name);
      await FS.writeAsStringAsync(uri,bytesToBase64(result.data),{encoding:FS.EncodingType.Base64});
      if(!mounted.current || activeKey.current!==key)return;
      const isPhoto=jpegFileName(result.name) && validFileJpeg(result.data);
      await Sharing.shareAsync(uri,{mimeType:isPhoto?'image/jpeg':'application/octet-stream',dialogTitle:result.name});
    } catch (e) {
      Alert.alert('Nearby attachment',e instanceof Error ? e.message : 'Could not share this attachment.');
    } finally {
      if (directory) await FS.deleteAsync(directory,{idempotent:true}).catch(() => {});
      setBusy(false);
    }
  }
  // QA18 viewer: actions are bound to this exact file (peer, scope, id, hash, sender) and re-checked when pressed.
  const bound=()=>{const i=latest.current;return mounted.current && activeKey.current===key && i.peer===peer ? i : undefined;};
  const copyAllowed=(i:Item)=>privatePhotoCopyAllowed(i,{peer,trusted:privatePeerTrusted(peer),transmissionBlocked:privateTransmissionBlocked()});
  const viewerActions=privatePhotoViewerActions({
    current:bound, copyAllowed, recallAllowed:i=>privateRecallAllowed(i,canRecall,Date.now()),
    labels:{forward:forwardLabel,deleteMe:forMe,deleteAll:forAll},
    forward:()=>{setZoom(false);fwd.open();},
    deleteForMe:()=>Alert.alert(forMe,'Removing here stops any remaining transfer on this phone. Saved copies may remain.',[
      {text:cancel,style:'cancel'},{text:forMe,style:'destructive',onPress:()=>{if(bound()){setZoom(false);void remove(false);}}}]),
    deleteForAll:()=>Alert.alert(forAll,'Removing here stops any remaining transfer on this phone. Saved copies may remain.',[
      {text:cancel,style:'cancel'},{text:forAll,style:'destructive',onPress:()=>{const i=bound();if(i&&privateRecallAllowed(i,canRecall,Date.now())){setZoom(false);void remove(true);}}}]),
  });
  const id=communicationQaEnabled && kind ? 'qa-'+(item.mine?'sent-':'received-')+(kind==='image'?'picture-':'voice-')+item.id.slice(0,8) : undefined;
  // The primary tap never opens a removal menu or shares a photo that is still decoding.
  function openItem(){
    if (busy || !mounted.current || activeKey.current!==key) return;
    if (item.complete) {
      if (uri) setZoom(true);
      else if (value===null) setRetry(x=>x+1);
      else if (!kind && !photoFile) { if(Platform.OS==='android')askToSave();else void share(); }
    } else if (!stopped && item.hold==='wait') void change('download');
    else if (!stopped && item.hold==='pause') void change('resume');
  }
  const photoStyle={width:Math.min(242,useWindowDimensions().width*.58),aspectRatio:1.32,borderRadius:12};
  return <View testID={id} style={{gap:5}} onLayout={()=>{if(!item.mine && kind==='image' && item.complete)communicationQa('media_ui_row',item.id,item.size);}}>
    <View style={styles.head}>
      <Text testID="friendMessageAuthor" style={{color,fontWeight:'700',flexShrink:1}} numberOfLines={2}>{name}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Attachment options" disabled={busy} hitSlop={7} onPress={menu} style={{paddingHorizontal:9,paddingVertical:5}}>
        <Text style={{color:ink,fontWeight:'700'}}>•••</Text>
      </Pressable>
    </View>
    <Pressable accessibilityRole="button" onLongPress={menu} onPress={openItem}
      accessibilityHint={uri?'Open photo':item.hold==='wait'?'Download':item.hold==='pause'?'Resume':undefined}>
      {photoFile && <Text numberOfLines={2} style={{color:ink,fontWeight:'600'}}>{item.name}</Text>}
      {(kind==='image' || (photoFile && value!==null)) ? uri ?
        <Image testID="inlineVerifiedPhoto" accessibilityLabel="Open photo" source={{uri}} resizeMode="cover" style={photoStyle}
          onLoad={()=>communicationQa('media_ui_image',item.id,item.size)} onError={()=>setDetail({key,data:null})}/> :
        <View style={[photoStyle,styles.placeholder]}>
          {preview && !stopped && item.hold!=='wait' && <Image testID="incomingTinyPreview" accessible accessibilityLabel="Photo preview"
            source={{uri:preview}} resizeMode="cover" blurRadius={2} style={[photoStyle,{position:'absolute'}]}/>}
          <View style={{backgroundColor:'#142733d9',borderRadius:18,paddingHorizontal:12,paddingVertical:6}}>
            <Text style={{color:'#fff',fontSize:15,fontWeight:'700'}}>{item.complete?'Opening photo…':stopped?'Cancelled':item.hold==='wait'?'↓ Download':item.hold==='pause'?'Resume':percent+'%'}</Text>
          </View>
        </View>
        : photoFile ? null : <Text style={{color:ink,fontWeight:'600'}} numberOfLines={2}>{kind==='voice'?'Voice note':item.name}</Text>}
      {value===null && photoFile && <Text style={{color:ink}}>Photo preview unavailable. Save the file to open it on your device.</Text>}
      {value===null && !photoFile && <Text style={{color:ink}}>Unavailable · Tap to retry</Text>}
      {!item.complete && <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:percent}}>
        <View style={{width:(percent+'%') as DimensionValue,height:5,backgroundColor:color}}/>
      </View>}
    </Pressable>
    {item.media?.kind==='voice' && value && <VoiceBubble mine={item.mine} msg={{
      id:'native-attachment:'+item.id,senderId:0,senderName:name,type:'voice',timestampMs:item.created,
      hopCount:0,verifiedSignature:true,voiceDurationSec:item.media.durationMs/1000,opusBase64:value
    }}/>}
    <Text style={{color:ink,fontSize:12}} accessibilityLiveRegion="polite">{label} · {item.complete ? bytes(item.size) : bytes(item.offset)+' / '+bytes(item.size)}</Text>
    {track && rate.key===key && !!rate.text && <Text style={{color:ink,fontSize:13}}>{rate.text}</Text>}
    {item.carrier && !item.hold && <Text style={{color:ink,fontSize:12}}>{item.carrier==='lan_udp'?'Local Wi-Fi':item.carrier==='ble'?'Bluetooth LE':'Nearby'}</Text>}
    {controls.length>0 && <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>
      {controls.map(([title,action])=><Pressable key={action} disabled={busy} accessibilityRole="button"
        style={{minHeight:44,justifyContent:'center'}} onPress={()=>{
          if(action!=='cancel'||item.hold==='wait')void change(action);
          else Alert.alert('Cancel transfer?','This stops the transfer and keeps the chat entry.',[
            {text:'Keep transfer',style:'cancel'},{text:'Cancel transfer',style:'destructive',onPress:()=>void change('cancel')}]);
        }}><Text style={{color:ink,fontWeight:'700'}}>{title}</Text></Pressable>)}
    </View>}
    {item.complete && <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
      {uri && <Pressable accessibilityRole="button" style={styles.choice} onPress={()=>setZoom(true)}>
        <Text style={{color,fontWeight:'700'}}>View photo</Text>
      </Pressable>}
      {!kind && Platform.OS==='android' && <Pressable accessibilityRole="button" disabled={busy} style={styles.choice} onPress={askToSave}>
        <Text style={{color,fontWeight:'700'}}>Save file</Text>
      </Pressable>}
      {!kind && <Pressable accessibilityRole="button" disabled={busy} style={styles.choice} onPress={()=>void share()}>
        <Text style={{color,fontWeight:'700'}}>Share</Text>
      </Pressable>}
    </View>}
    {item.complete&&fwd.available&&<ForwardButton color={color} onPress={fwd.open}/>}
    {fwd.picker}
    {zoom && uri && item.complete && <ChatPhotoViewer uri={uri} onClose={()=>setZoom(false)} actions={viewerActions}
      info={{sender:name,time:item.created,bytes:item.size}}
      onShare={photoFile && !busy ? ()=>{setZoom(false);void share();} : undefined} allowCopy={()=>{const i=bound();return !!i&&i.complete&&copyAllowed(i);}}/>}
  </View>;
}
const styles=StyleSheet.create({
  panel:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'center',paddingHorizontal:6,gap:5,paddingVertical:4},
  choice:{minHeight:44,justifyContent:'center',paddingHorizontal:12,borderRadius:22,backgroundColor:'#7392a41c'},
  head:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10},
  track:{marginTop:6,height:5,borderRadius:3,overflow:'hidden',backgroundColor:'#8297a847'},
  placeholder:{backgroundColor:'#8297a822',justifyContent:'center',alignItems:'center'},
  preview:{flex:1,paddingTop:42,backgroundColor:'#101828'},
  close:{color:'#fff',padding:16},
  photo:{width:'100%',flex:1},
});
