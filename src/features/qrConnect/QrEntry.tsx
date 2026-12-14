import React from 'react';
import {Pressable,Text,useColorScheme} from 'react-native';
import {router} from 'expo-router';
import {useAppStore} from '@/store/useAppStore';
import {qrWords} from './strings';
export function QrEntry(){
 const label=qrWords(useAppStore(s=>s.language)).open;
 const dark=useColorScheme()==='dark';
 return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={()=>router.push('/(modals)/qr-connect')} style={{minHeight:44,padding:10,justifyContent:'center',alignSelf:'flex-start',borderRadius:8,backgroundColor:dark?'#173D38':'#E2F4EF'}}>
  <Text style={{color:dark?'#B2EBDD':'#075D55',fontSize:16,fontWeight:'600'}}>{label}</Text></Pressable>;
}
