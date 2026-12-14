import {isRtlLanguage} from '@/i18n/translations';
import React, {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Platform,Pressable,ScrollView,Share,Text,TextInput,View,useColorScheme,useWindowDimensions} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {router} from 'expo-router';
import {requireOptionalNativeModule} from 'expo-modules-core';
import {CameraView,useCameraPermissions} from 'expo-camera';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import {File,Directory,Paths} from 'expo-file-system';
import {captureRef,releaseCapture} from 'react-native-view-shot';
import QRCode from 'react-native-qrcode-svg';
import {useAppStore} from '@/store/useAppStore';
import {useMeshStore} from '@/store/useMeshStore';
import {profileIdentity} from '@/engines/ProfileIdentity';
import {identityRestoreGeneration} from '@/engines/IdentityRestoreJournal';
import {inspectInvitation,type Invitation} from './invitation';
import {confirmInvitation,knownCode,ownInvitation,ownGroupAllowed,storageReady} from './actions';
import {takeQr,qrRevision,subscribeQr,mayClearShare} from './inbox';
import {qrWords} from './strings';
import {appLabel} from './groupGate';

const native=requireOptionalNativeModule<{decode(uri:string,area:string):Promise<string[]>;pick(photo:boolean):Promise<string|null>;saveCard(uri:string):Promise<boolean>}>('AstraQr');
const cropAreas=[['tl','↖'],['tr','↗'],['center','◎'],['bl','↙'],['br','↘']] as const;
export function QrConnect(){
  const language=useAppStore(s=>s.language), words=qrWords(language), rtl=isRtlLanguage(language);
  const groups=useMeshStore(s=>s.groups);
  const [permission,requestCamera]=useCameraPermissions();
  const [camera,setCamera]=useState(false), [paste,setPaste]=useState('');
  const [choices,setChoices]=useState<Invitation[]>([]),[selected,select]=useState<Invitation|null>(null);
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[imageUri,setImageUri]=useState('');
  const [card,setCard]=useState<{raw:string;title:string;group?:string;generation:number}|null>(null);
  const [showGroups,setShowGroups]=useState(false);
  const ownedPickerCopy=useRef<string|null>(null);
  const drawing=useRef<React.ComponentRef<typeof View>>(null),lock=useRef(false),token=useRef(0),scanned=useRef(false);
  const rev=useSyncExternalStore(subscribeQr,qrRevision);
  const width=useWindowDimensions().width;
  const dark=useColorScheme()==='dark',bg=dark?'#101B23':'#F5F8F8',ink=dark?'#F2F8F9':'#11232B',accent=dark?'#8BD5C5':'#075D55';
  function preview(values:string[]){
    const unique=new Map<string,Invitation>();let failure: 'invalid'|'expired'|'legacy'='invalid';
    for(const value of values.slice(0,16)){
      const result=inspectInvitation(value);
      if(result.kind==='valid')unique.set(result.value.raw,result.value);
      else if(result.kind!=='invalid')failure=result.kind;
    }
    const found=[...unique.values()];setCard(null);setChoices(found);select(found.length===1?found[0]!:null);
    setMessage(found.length?words.signed:words[failure]);setCamera(false);
  }
  async function decode(uri:string,region='all'){
    const id=++token.current;setBusy(true);setMessage(words.busy);select(null);setChoices([]);setCard(null);
    try{
      if(!native)throw Error('unavailable');
      const values=await native.decode(uri,region);
      if(token.current===id){setImageUri(uri);preview(values);}
    }catch{if(token.current===id){setImageUri(uri);setMessage(words.invalid);}}
    finally{if(token.current===id)setBusy(false);}
  }
  useEffect(()=>{
    let shared:ReturnType<typeof Sharing.getSharedPayloads>=[];
    try{shared=Sharing.getSharedPayloads();}catch{}
    const link=takeQr();
    if(link){setImageUri('');preview([link]);}
    else if(shared.length===1){
      const item=shared[0]!;
      if(item.shareType==='image' && (Platform.OS==='ios' ? item.value.startsWith('file://') : /^content:\/\//.test(item.value))){
        // Raw Android content grant. Resolving through the sharing library can download or copy the input.
        void decode(item.value);
        // A selected image remains available for a crop retry until replaced or this screen closes.
        return ()=>{token.current++;const latest=Sharing.getSharedPayloads();if(mayClearShare(rev,item.value,latest.map(v=>v.value)))Sharing.clearSharedPayloads();};
      } else if(item.shareType==='text'||item.shareType==='url'){setImageUri('');preview([item.value]);}
      else setMessage(words.invalid);
      Sharing.clearSharedPayloads();
    }else if(shared.length){Sharing.clearSharedPayloads();setMessage(words.invalid);}
    return ()=>{token.current++;};
  },[rev]);
  function releasePickerCopy(){const u=ownedPickerCopy.current;ownedPickerCopy.current=null;if(u && u.startsWith(Paths.cache.uri+'/')){try{new File(u).delete();}catch{}}}
  useEffect(()=>()=>releasePickerCopy(),[]);
  async function pick(photo:boolean){
    if(busy)return;
    try{
      let uri:string|null=null;
      if(Platform.OS==='android'){uri=await native?.pick(photo)??null;}
      else if(photo){const r=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsMultipleSelection:false});uri=r.canceled?null:r.assets[0]?.uri??null;}
      else{const r=await DocumentPicker.getDocumentAsync({type:['image/png','image/jpeg','image/webp'],copyToCacheDirectory:true});uri=r.canceled?null:r.assets[0]?.uri??null;}
      if(uri){
        if(Platform.OS==='ios'){releasePickerCopy();ownedPickerCopy.current=uri;}
        await decode(uri);
      }
    }catch{setMessage(words.invalid);}
  }
  async function makeCard(group?:string){
    if(lock.current)return;lock.current=true;
    try{
      setChoices([]);select(null);setCard(null);setImageUri('');setCamera(false);
      const raw=await ownInvitation(group);
      if(!raw){setMessage(words.wait);return;}
      setCard({raw,group,title:group?words.group:words.contact,generation:identityRestoreGeneration()});setMessage('');
    }catch{setMessage(words.blocked);}finally{lock.current=false;}
  }
  function cardCurrent() {const parsed=card && inspectInvitation(card.raw);return !!card && parsed?.kind==='valid' && parsed.value.claims.ed25519Pk===profileIdentity.publicKeyHex() && storageReady() && card.generation===identityRestoreGeneration() &&
    (!card.group||ownGroupAllowed(card.group)) && inspectInvitation(card.raw).kind==='valid';}
  async function exportCard(save:boolean){
    if(!card||!drawing.current||!cardCurrent()||lock.current){setMessage(words.blocked);return;}
    lock.current=true;let path:string|undefined;
    try{
      path=await captureRef(drawing.current,{format:'png',result:'tmpfile',width:1024});
      if(!cardCurrent())throw Error('changed');
      if(save && Platform.OS==='android' && Number(Platform.Version)>=29){await native!.saveCard(path);setMessage(words.saved);}
      else if(save && Platform.OS==='android'){
        const dir=await Directory.pickDirectoryAsync();if(!cardCurrent())return;
        const f=dir.createFile('SmartPath-QR-'+Date.now()+'.png','image/png');f.write(await new File(path).bytes());setMessage(words.saved);
      }else{await Sharing.shareAsync(path,{mimeType:'image/png',UTI:'public.png',dialogTitle:words.shareImage});}
    }catch{setMessage(words.blocked);}finally{if(path)releaseCapture(path);lock.current=false;}
  }
  async function approve(action:'add'|'request'|'group'){
    if(!selected||lock.current)return;lock.current=true;
    try{const result=await confirmInvitation(selected.raw,action);setMessage(words[result]);select(null);setChoices([]);}
    catch{setMessage(words.blocked);}finally{lock.current=false;}
  }
  function button(label:string,action:()=>void,key=label){
    return <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} onPress={action}
      style={{minHeight:48,justifyContent:'center',paddingHorizontal:14,paddingVertical:9,borderWidth:1,borderRadius:10,borderColor:accent}}>
      <Text style={{color:accent,fontSize:16,textAlign:rtl?'right':'left',fontWeight:'600'}}>{label}</Text></Pressable>;
  }
  function line(value:string){return <Text style={{color:ink,fontSize:16,textAlign:rtl?'right':'left'}}>{value}</Text>;}
  return <SafeAreaView style={{flex:1,backgroundColor:bg}}><StatusBar style={dark ? 'light' : 'dark'}/><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:18,gap:11,direction:rtl?'rtl':'ltr'}}>
    <Text accessibilityRole="header" style={{color:ink,fontWeight:'700',fontSize:24}}>{words.title}</Text>
    {button(words.gallery,()=>void pick(true))}{button(words.files,()=>void pick(false))}
    {button(words.scan,async()=>{const ok=permission?.granted||(await requestCamera()).granted;if(ok){scanned.current=false;setCard(null);setCamera(true);}else setMessage(words.camera);})}
    {camera&&<CameraView style={{height:240}} barcodeScannerSettings={{barcodeTypes:['qr']}} onBarcodeScanned={({data})=>{if(!scanned.current){scanned.current=true;setImageUri('');preview([data]);}}}/>}
    <TextInput value={paste} onChangeText={setPaste} maxLength={8192} placeholder={words.paste} accessibilityLabel={words.paste} placeholderTextColor={accent} autoCapitalize="none" autoCorrect={false} style={{color:ink,padding:12,borderColor:accent,borderWidth:1,borderRadius:8}}/>
    {button(words.verify,()=>{setImageUri('');const code=knownCode(paste);if(code){select(null);setChoices([]);setMessage(words[code]);}else preview([paste]);})}
    {message? <Text accessibilityLiveRegion="polite" style={{color:ink,fontSize:16}}>{message}</Text>:null}
    {imageUri&&!choices.length&&!busy&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{cropAreas.map(([area,glyph])=>button(glyph,()=>void decode(imageUri,area),area))}</View>}
    {choices.length>1 && !selected && <>{line(words.choose)}{choices.map(v=>button((v.group?.name??v.claims.name)+' · '+v.claims.userId,()=>select(v),v.raw))}</>}
    {selected&&<>{line((selected.group?words.group:words.contact)+' · '+(selected.group?.name??selected.claims.name))}{line(selected.claims.name+' · '+selected.claims.userId)}
      {selected.group?<>{line(words.approval)}{button(words.ask,()=>void approve('group'))}</>:<>{button(words.confirm,()=>void approve('add'))}{button(words.request,()=>void approve('request'))}</>}</>}
    {button(words.shareMine,()=>void makeCard())}{button(words.shareGroup,()=>{setShowGroups(!showGroups);setMessage(words.groupHint);})}
    {showGroups&&groups.filter(g=>ownGroupAllowed(g.groupId)).map(g=>button(g.groupName,()=>void makeCard(g.groupId),g.groupId))}
    {card&&<><View ref={drawing} collapsable={false} style={{alignSelf:'center',alignItems:'center',backgroundColor:'#FFFFFF',padding:16,gap:10}}>
      <QRCode value={card.raw} size={Math.min(340,Math.max(130,width-95))} quietZone={16} ecl="M" color="#000000" backgroundColor="#FFFFFF"/>
      <Text style={{color:'#172328',textAlign:'center',fontWeight:'700'}}>{appLabel} · {card.title}</Text></View>
      {button(words.shareImage,()=>void exportCard(false))}{button(Platform.OS==='ios'?words.saveIos:words.save,()=>void exportCard(true))}
      {button(words.copy,async()=>{if(cardCurrent()){await Clipboard.setStringAsync(card.raw);setMessage(words.copied);}else setMessage(words.blocked);})}
      {button(words.shareText,()=>{if(cardCurrent())void Share.share({message:card.raw});else setMessage(words.blocked);})}</>}
    {button(words.cancel,()=>{if(router.canGoBack())router.back();else router.replace('/');})}
  </ScrollView></SafeAreaView>;
}
