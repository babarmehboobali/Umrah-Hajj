import React,{useState,useRef} from 'react';
import {Alert,Pressable,Text} from 'react-native';
import {ForwardPickerModal,type ForwardTarget} from './ThreadModals';
import {useFriendsStore} from '@/store/useFriendsStore';
import {useFriendChatStore} from '@/features/nearby/useFriendChatStore';
import {prepareNativeAttachment,readNativeAttachment,sendFriendDm} from '@/features/nearby/nearbyFriends';
import type {FriendChatMessage} from '@/features/nearby/nearbyFriendsPolicy';
import type {AttachmentView} from '@/features/nearby/directAttachments';
import {captureOperationOrigin,operationOriginCurrent} from '@/engines/FriendCallOrigin';
import {privateTransmissionBlocked} from '@/engines/PrivateTransmissionAuthority';
import {privateTextAllowed} from '@/features/chat/chatActions';

function eligible(){
  const store=useFriendsStore.getState();
  return store.friends.filter(f=>!!f.ed25519PublicKeyHex&&!store.isBlocked(f.userId,f.memberId)&&!store.isSessionBlocked(f.userId));
}
/** The friend this chat is with is still trusted (has a key, not blocked, session not blocked). */
export function privatePeerTrusted(peer:string){
  return eligible().some(f=>f.userId===peer);
}
type ForwardProps={peer:string;message?:FriendChatMessage;file?:AttachmentView;close?:()=>void};
/** The existing private forward flow (trusted picker, confirmation, identity and integrity re-checks) without its button,
 * so the photo viewer can start it for the exact file it shows. `open()` is a no-op when the item is not forwardable. */
export function usePrivateForward({peer,message,file,close}:ForwardProps){
  const [targets,show]=useState<ForwardTarget[]>([]);
  const locked=useRef(false);
  const snapshot=useRef<ReturnType<typeof eligible>>([]);
  const owner=useRef<ReturnType<typeof captureOperationOrigin>>(null);
  const mounted=useRef(true);
  React.useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[peer]);
  const available=!((!file||!file.complete||file.peer!==peer)&&(!message||!privateTextAllowed(message)));
  function open(){
    if(locked.current||!available)return;
    const options=eligible();
    snapshot.current=options;
    owner.current=captureOperationOrigin();
    const others=options.filter(f=>f.userId!==peer);
    if(!others.length)return Alert.alert('Forward','Add another trusted friend to forward this message.');
    show(others.map(f=>({id:f.userId,title:f.displayName,subtitle:'Private chat · '+String(f.memberId),isGroup:false})));
  }
  async function send(target:ForwardTarget){
    if(locked.current||!mounted.current)return;
    locked.current=true;
    const origin=owner.current;
    function current(){
      const friends=eligible();
      return !!origin&&operationOriginCurrent(origin)&&!privateTransmissionBlocked()&&mounted.current&&target.id!==peer&&
        [peer,target.id].every(id=>{
          const was=snapshot.current.find(f=>f.userId===id);
          return !!was&&friends.some(f=>f.userId===id&&was.memberId===f.memberId&&was.ed25519PublicKeyHex===f.ed25519PublicKeyHex);
        });
    }
    try{
      if(!current())throw Error();
      if(file){
        const stage=prepareNativeAttachment(target.id,!!file.media);
        if(!stage||!file.complete||file.peer!==peer)throw Error();
        const data=await readNativeAttachment(peer,file.id,file.mine);
        if(!data||file.size!==data.data.length||data.media?.kind!==file.media?.kind||!current())throw Error();
        await stage(data.name,data.data,data.media);
      }else{
        const source=useFriendChatStore.getState().chats[peer]?.find(m=>m.id===message?.id&&m.mine===message?.mine);
        if(!source||source.text!==message?.text||!privateTextAllowed(source))throw Error();
        if(!(await sendFriendDm(target.id,source.text)).ok)throw Error();
      }
      close?.();Alert.alert('Queued for '+target.title,'Open their chat to check delivery.');
    }catch{Alert.alert('Unable to forward','Check the original message, contact and sharing permissions.');}
    finally{locked.current=false;}
  }
  const picker=!!targets.length&&<ForwardPickerModal visible targets={targets} count={1} onClose={()=>show([])}
      onSelect={t=>Alert.alert('Forward to '+t.title+'?','Send a separate private copy to '+String(t.subtitle)+'.',[
        {text:'Cancel',style:'cancel'},{text:'Forward',onPress:()=>void send(t)}])}/>;
  return {available,open,picker};
}
export function ForwardPrivate({color,...props}:ForwardProps&{color:string}){
  const {available,open,picker}=usePrivateForward(props);
  if(!available)return null;
  return <>
    <ForwardButton color={color} onPress={open}/>
    {picker}
  </>;
}
export function ForwardButton({color,onPress}:{color:string;onPress:()=>void}){
  return <Pressable accessibilityRole="button" accessibilityLabel="Forward" onPress={onPress} style={{minHeight:44,paddingHorizontal:10,justifyContent:'center'}}>
    <Text style={{color,fontWeight:'600'}}>Forward</Text>
  </Pressable>;
}
