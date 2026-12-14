import React, { useEffect, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { contactLabel } from '@/features/profile/contactSelection';
import { cachedPrivateProfile, transactPrivateProfile, watchPrivateProfile } from '@/features/profile/privateProfileStore';
import { emptyProfileFields, PROFILE_FIELDS, updatePrivateProfile, type ProfileDraft, type ProfileField } from '@/features/profile/privateProfile';
import { privateProfileText } from '@/features/profile/privateProfileText';
import { profileIdentity, readPersistedProfilePublicKey } from '@/engines/ProfileIdentity';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { isRtlLanguage } from '@/i18n/translations';

const C=PlatinumTheme.colors;

export function PrivateProfileFields() {
  const language=useAppStore(s=>s.language);
  const rtl=isRtlLanguage(language);
  const text=privateProfileText(language);
  const friends=useFriendsStore(s=>s.friends);
  const blocked=useFriendsStore(s=>s.blocked);
  const [owner,setOwner]=useState('');
  const [editing,setEditing]=useState(false);
  const [working,setWorking]=useState(false);
  const [draft,setDraft]=useState<ProfileDraft>(emptyProfileFields);
  const [sharing,setSharing]=useState<Partial<Record<ProfileField,boolean>>>({});
  const [rev,setRev]=useState(0);
  const [waiting,setWaiting]=useState(false);
  const choices=friends.filter(friend => friend.ed25519PublicKeyHex && !blocked.some(b=>b.userId===friend.userId));
  const ink={color:C.textPrimary,textAlign:rtl ? 'right' as const : 'left' as const};

  useEffect(() => {
    if (!owner) return;
    return watchPrivateProfile(() => {
      const profile=cachedPrivateProfile(owner);
      if (profile) setWaiting(Object.values(profile.delivery).some(entry=>entry.applied!==entry.wanted));
    });
  },[owner]);

  async function open() {
    try {
      const key=await readPersistedProfilePublicKey();
      if (!key) throw new Error('identity');
      const profile=await transactPrivateProfile(key);
      setOwner(key);
      setRev(profile.revision);
      setDraft(profile.fields);
      setSharing(Object.fromEntries(PROFILE_FIELDS.map(field=>[field,profile.fields[field].audience.length>0])));
      setWaiting(Object.values(profile.delivery).some(entry=>entry.applied!==entry.wanted));
      setEditing(true);
    } catch { Alert.alert(text.details,text.failure); }
  }

  async function save() {
    if (working) return;
    setWorking(true);
    try {
      if (owner!==await readPersistedProfilePublicKey()) throw new Error('identity');
      const current=useFriendsStore.getState();
      const eligible=new Set(current.friends.filter(f=>!current.isBlocked(f.userId,f.memberId)).map(f=>f.ed25519PublicKeyHex.toLowerCase()));
      const clean=Object.fromEntries(PROFILE_FIELDS.map(field=>[field,{...draft[field],
        audience:sharing[field] ? draft[field].audience.filter(key=>eligible.has(key)) : [],
      }])) as ProfileDraft;
      if (PROFILE_FIELDS.some(field=>clean[field].value.trim() && sharing[field] && !clean[field].audience.length)) {
        Alert.alert(text.audience,text.nobody);
        return;
      }
      const updated=await transactPrivateProfile(owner, state=>{
        if (state.revision!==rev) throw new Error('concurrent edit');
        return updatePrivateProfile(state,clean,eligible);
      });
      setWaiting(Object.values(updated.delivery).some(entry=>entry.wanted!==entry.applied));
      setEditing(false);
    } catch { Alert.alert(text.details,text.failure); }
    finally { setWorking(false); }
  }

  function setAudience(field:ProfileField,key:string) {
    setDraft(d=>{
      const current=d[field].audience;
      return {...d,[field]:{...d[field],audience:current.includes(key) ? current.filter(k=>k!==key) : [...current,key]}};
    });
  }

  return <View style={{gap:12,paddingVertical:16}}>
    <Pressable accessibilityRole="button" testID="open-private-profile-details" onPress={()=>void open()}>
      <Text style={[ink,{fontWeight:'700',fontSize:16}]}>{text.edit}</Text>
    </Pressable>
    {waiting && <Text style={ink} accessibilityLiveRegion="polite" testID="profile-details-pending">{text.waiting}</Text>}
    {editing && <>
      <Text style={ink}>{text.help}</Text>
      {PROFILE_FIELDS.map(field=><View key={field} style={{gap:8,padding:12,borderWidth:1,borderColor:C.border,borderRadius:10}}>
        <Text style={[ink,{fontWeight:'700'}]}>{text[field]}</Text>
        <TextInput style={[ink,{padding:8,minHeight:48}]} value={draft[field].value} testID={'private-profile-'+field}
          autoCapitalize={field==='email' || field==='mobile' ? 'none' : 'words'} accessibilityLabel={text[field]}
          keyboardType={field==='email' ? 'email-address' : field==='mobile' ? 'phone-pad' : 'default'}
          onChangeText={value=>setDraft(d=>({...d,[field]:{...d[field],value}}))} maxLength={256} />
        <View style={{flexDirection:rtl ? 'row-reverse' : 'row',gap:16}}>
          {[false,true].map(share=><Pressable key={String(share)} accessibilityRole="radio" accessibilityState={{selected:!!sharing[field]===share}}
            testID={'private-profile-'+field+(share?'-share':'-hide')}
            onPress={()=>setSharing(s=>({...s,[field]:share}))}>
            <Text style={[ink,{paddingVertical:10,fontWeight:!!sharing[field]===share ? '700' : '400'}]}>{share ? text.share : text.hide}</Text>
          </Pressable>)}
        </View>
        {sharing[field] && <>
          <Text style={ink}>{text.audience}</Text>
          {choices.map(friend=>{
            const key=friend.ed25519PublicKeyHex.toLowerCase();
            const selected=draft[field].audience.includes(key);
            return <Pressable key={key} accessibilityRole="checkbox" accessibilityState={{checked:selected}}
              testID={'profile-audience-'+field+'-'+friend.userId} onPress={()=>setAudience(field,key)}>
              <Text style={[ink,{paddingVertical:8}]}>{selected ? '✓ ' : '□ '}{friend.displayName} · {contactLabel(friend.userId,key)}</Text>
            </Pressable>;
          })}
        </>}
      </View>)}
      <Pressable onPress={()=>void save()} disabled={working} accessibilityRole="button" testID="save-private-profile-details">
        <Text style={[ink,{fontWeight:'700',paddingVertical:12}]}>{text.save}</Text>
      </Pressable>
    </>}
  </View>;
}

export function SharedProfileFields({account}:{account:string}) {
  const language=useAppStore(s=>s.language);
  const text=privateProfileText(language);
  const [values,setValues]=useState<Partial<Record<ProfileField,string>>>({});
  useEffect(()=>{
    let live=true;
    let owner='';
    const refresh=()=>{
      if (live && owner && owner===profileIdentity.publicKeyHex()) {
        setValues(cachedPrivateProfile(owner)?.received[account.toLowerCase()]?.fields ?? {});
      }
    };
    setValues({});
    const stop=watchPrivateProfile(refresh);
    void readPersistedProfilePublicKey().then(async key=>{
      if (!key || !live) return;
      owner=key;
      await transactPrivateProfile(owner);
      refresh();
    }).catch(()=>{});
    return ()=>{live=false;stop();};
  },[account]);
  if (!PROFILE_FIELDS.some(field=>values[field])) return null;
  return <View style={{gap:5,paddingHorizontal:22,paddingVertical:12}}>
    {PROFILE_FIELDS.map(field=>values[field] ? <Text key={field} selectable
      style={{color:C.textPrimary,textAlign:isRtlLanguage(language) ? 'right' : 'left'}}
      testID={'shared-profile-'+field}>{text[field]} · {values[field]}</Text> : null)}
  </View>;
}
