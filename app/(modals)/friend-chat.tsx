import { captureOperationOrigin,operationOriginCurrent } from '@/engines/FriendCallOrigin';
import {ForwardPrivate} from '@/components/chat/ForwardPrivate';
import {privateTextAllowed,queueParts,splitDraft} from '@/features/chat/chatActions';
import {privateTransmissionBlocked} from '@/engines/PrivateTransmissionAuthority';
import { arrivedVia } from '@/features/nearby/receivedRoute';
import { TranslationBar, InlineTranslation } from '@/components/chat/OfflineChatTranslation';
import { translateIncoming, type TranslationPair } from '@/features/nearby/translationPolicy';
import { Keyboard } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useChatStore } from '@/store/useChatStore';
import { EmojiPanel } from '@/components/chat/EmojiPanel';
import { ContactShareModal } from '@/components/chat/ThreadModals';
import { fetchOneShotProfileLocation } from '@/engines/ProfileLocation';
import { formatPrivateLocation } from '@/features/nearby/formatPrivateLocation';
import { senderLabel } from '@/mesh/bubbleLabels';
import { usePrivateReads } from '@/features/nearby/usePrivateReads';
import { showRead } from '@/features/nearby/friendRead';
import { startFriendCallFlow } from '@/features/call/callActions';
import { confirmLeaveGroup } from '@/components/chat/confirmLeaveGroup';
import { communicationQa, communicationQaEnabled } from '@/features/nearby/communicationQa';
import { NativeFriendMediaActions } from '@/components/chat/NativeFriendMediaActions';
import { mergeTransfers, type AttachmentRow } from '@/features/nearby/attachmentTimeline';
import { DirectAttachmentPanel, DirectAttachmentBubble, useDirectItems } from '@/components/chat/DirectAttachmentPanel';
/**
 * 11.6.0 (t470u, from RoamMesh 1.1.2): private 1:1 chat with a friend who is not in your group (e.g. added from People nearby,
 * possibly a RoamMesh user). Messages go phone-to-phone over the Nearby radio, sealed end-to-end
 * with the X25519 direct key; nobody else (relaying phones included) can read them.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { router, useLocalSearchParams } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { KeyboardSafeView } from '@/components/ui';
import { useAppStore } from '@/store/useAppStore';
import { useFriendsStore } from '@/store/useFriendsStore';
import { isRtlLanguage } from '@/i18n/translations';
import { v116T } from '@/i18n/v116';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
import { friendSupportsV3, retryFriendDm, sendFriendControl, sendFriendDm } from '@/features/nearby/nearbyFriends';
import { parityT, QUICK_REACTIONS } from '@/features/chat/friendChatParityStrings';
import { safetyNumber } from '@/features/field/fieldSuite';
import { FRIEND_DELETE_WINDOW_MS, FRIEND_EDIT_WINDOW_MS } from '@/features/nearby/nearbyFriendsPolicy';
import { ensureMeshRadio } from '@/engines/MeshSession';
import { t } from '@/i18n/translations';
import { useFriendLiveFn } from '@/hooks/useLivePhones';
import { friendPresenceLine } from '@/mesh/friendPresenceText';
import { step3Strings } from '@/i18n/step3Strings';
import { pathLabel } from '@/mesh/livePresence';
import { ui140 } from '@/i18n/ui140';
import { openFriendProfile } from '@/features/profile/useMemberSheetStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { FRIEND_DM_MAX_TEXT, type FriendChatMessage } from '@/features/nearby/nearbyFriendsPolicy';

const C = PlatinumTheme.colors;
const EMPTY: FriendChatMessage[] = [];

export default function FriendChatModal() {
  const { userId:requestedId, accountKey } = useLocalSearchParams<{ userId: string; accountKey?: string }>();
  const language = useAppStore((s) => s.language);
  const r = v116T(language);
  const strings = t(language);
  const ownName = useAppStore(s => s.profile.displayName);
  const rtl = isRtlLanguage(language);
  const textAlign = rtl ? 'right' : 'left';
  const friend = useFriendsStore((s) => s.friends.find((f) => f.userId === requestedId && (!accountKey || f.ed25519PublicKeyHex.toLowerCase() === accountKey.toLowerCase())));
  const userId = friend?.userId;
  const history = useFriendChatStore((s) => (userId ? s.chats[userId] : undefined) ?? EMPTY);
  const [draft, setDraft] = useState('');
  const [emoji, setEmoji] = useState(false);
  const [sharingCard, setSharingCard] = useState(false);
  const [locating, setLocating] = useState(false);
  const focused = useIsFocused();
  const appActive = useChatStore(s => s.appActive);
  const profile = useAppStore(s => s.profile);
  const contacts = useFriendsStore(s => s.friends);
  const inView = focused && appActive;
  const activePeer = useRef<string | undefined>(undefined);
  const scope = friend && inView ? [friend.userId,friend.ed25519PublicKeyHex,profile.userId].join(':') : undefined;
  useEffect(() => {
    activePeer.current = scope;
    return () => { activePeer.current = undefined; };
  },[scope]);
  // Location is a one-time, reviewable draft. Never send a fix from an OS permission callback.
  const addToDraft = (value: string) => {
    if (!scope || scope !== activePeer.current) return;
    setDraft(old => old ? old + '\n' + value : value);
  };
  const friendLocation = async (approximate: boolean) => {
    if (locating || !scope) return;
    setLocating(true);
    try {
      const fix = await fetchOneShotProfileLocation();
      if (activePeer.current !== scope) return;
      const value = fix.ok && fix.coord && formatPrivateLocation(fix.coord.lat,fix.coord.lng,approximate);
      if (value) addToDraft(value);
      else Alert.alert(strings.chatAttachLocation, strings.chatLocationUnavailable);
    } catch {
      if (activePeer.current === scope) Alert.alert(strings.chatAttachLocation, strings.chatLocationUnavailable);
    } finally { setLocating(false); }
  };
  const friendLiveFn = useFriendLiveFn();
  const live = friend ? friendLiveFn({ userId: friend.userId, memberId: friend.memberId, lastSeenMs: friend.lastSeenMs }) : { online: false, reach: null, lastMs: 0 };
  const presence = friendPresenceLine(live, Date.now(), { ...strings, friendLastSeenAny: step3Strings(language).friendLastSeen });
  const path = pathLabel(live, p2pMeshController.isFriendBridgeUsable());
  const privateLine = strings.friendPrivateLine.replace('{path}', path === 'internet' ? strings.friendPathInternet : strings.friendPathNearby);
  const [busy, setBusy] = useState(false);
  // 1.3.0 / 11.8.0 chat parity: long-press a message -> react / reply / edit / delete for everyone.
  const p = parityT(language);
  const [sel, setSel] = useState<FriendChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<FriendChatMessage | null>(null);
  const [editing, setEditing] = useState<FriendChatMessage | null>(null);
  const extras = userId ? friendSupportsV3(String(userId)) : false;
  const messages = useMemo(()=>history.filter(m=>!m.deletedHere),[history]);
  const listRef = useRef<FlatList<AttachmentRow | FriendChatMessage>>(null);
  // Anchor the newest row at the bottom. A virtualised chronological list can stop short before row sizes settle.
  const textRows = useMemo(() => [...messages].reverse(), [messages]);

  // 11.7.1 (t509u/t510u): the private chat needs the radio, not a group — make sure it runs (respects the user's off
  // switch), and keep the chat marked read while it is open (Chats list unread badge).
  useEffect(() => {
    void ensureMeshRadio();
  }, []);
  useEffect(() => {
    if (inView && userId) useFriendChatStore.getState().markRead(String(userId), Date.now());
  }, [userId, inView, messages]);

  const [translation,setTranslation] = useState<{peer:string; pair:TranslationPair}|null>(null);
  const pair = translation && translation.peer === userId ? translation.pair : null;
  const { onViewableItemsChanged, viewabilityConfig, onScreen } = usePrivateReads(userId, inView, messages);
  const media=useDirectItems(userId,inView,focused);
  const data=useMemo(()=>mergeTransfers(textRows,media.rows,row=>row.ts),[textRows,media.rows]);
  const author = friend ? senderLabel(friend.displayName, friend.memberId, ownName, strings.obDefaultName) : '';
  const composing=useRef(false);
  const chatSession=useRef<string|undefined>(undefined);
  useEffect(()=>{chatSession.current=inView?userId:undefined;return ()=>{chatSession.current=undefined;};},[userId,inView]);
  const plan=useMemo(()=>draft.length<=16000?splitDraft(draft,FRIEND_DM_MAX_TEXT,!!replyTo):null,[draft,replyTo]);
  const send = async () => {
    if (!userId || busy || composing.current || !friend || !inView) return;
    if (!plan || (editing&&draft.length>FRIEND_DM_MAX_TEXT))return Alert.alert('Text too long',editing?'Edits are limited to 1,000. Send the rest in a new message.':'Send up to 16,000 at once. Your draft is unchanged.');
    const owner=captureOperationOrigin();
    composing.current=true;
    setBusy(true);
    try {
      if (editing) {
        const result = await sendFriendControl(String(userId), { k: 'edit', id: editing.id, t: draft });
        // The edit is already applied on this phone; tell the user when the friend's phone could not be reached.
        if (!result.ok && result.reason === 'not_supported') Alert.alert(friend?.displayName ?? '', r.fcNoRadio);
        setEditing(null);
        setDraft('');
        return;
      }
      const result=await queueParts(plan,async(body,index)=>{
        const active=useFriendsStore.getState();
        if(!owner?.pk||!operationOriginCurrent(owner)||privateTransmissionBlocked()||chatSession.current!==userId||
          active.isBlocked(userId,friend.memberId)||active.isSessionBlocked(userId)||
          !active.friends.some(f=>f.userId===userId&&f.ed25519PublicKeyHex===friend.ed25519PublicKeyHex&&f.memberId===friend.memberId))return false;
        const quote=index===0&&replyTo?{id:replyTo.id,text:replyTo.text}:undefined;
        return (await sendFriendDm(String(userId),body,quote)).ok;
      });
      if(result.sent){
        setReplyTo(null);
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
        setDraft(previous=>previous===draft?result.rest:previous);
      }
      if(result.rest)Alert.alert('Message not fully queued',result.sent+' of '+plan.length+' parts queued. Unsent text remains in the composer. Check the contact and queue before retrying.');
    } finally {
      composing.current=false;
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={[styles.header, rtl && styles.rowRev]}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={12}>
          <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={C.textPrimary} />
        </Pressable>
        <Pressable style={{ flex: 1 }} onPress={() => userId && openFriendProfile(String(userId))} accessibilityRole="button" accessibilityLabel={ui140(language).profile} testID="friendChatHeaderProfile">
          <Text style={[styles.title, { textAlign }]} numberOfLines={1}>{friend?.displayName ?? String(userId ?? '')}</Text>
          {presence ? (
            <Text style={[styles.sub, { textAlign }, presence.tone === 'live' && { color: C.emerald, fontWeight: '600' }, presence.tone === 'relay' && { color: C.cyan }]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{presence.text}</Text>
          ) : null}
          <Text style={[styles.sub, { textAlign }]} numberOfLines={1} maxFontSizeMultiplier={1.4}>{privateLine}</Text>
        </Pressable>
        {friend && (
          <Pressable accessibilityRole="button" accessibilityLabel={t(language).callLabel} hitSlop={10}
            style={{ padding: 10 }} testID="friendPrivateCall"
            onPress={() => startFriendCallFlow(friend.userId, friend.memberId, friend.displayName)}>
            <Ionicons name="call-outline" size={22} color={C.emerald} />
          </Pressable>
        )}
        <Pressable
          onPress={() => {
            const me = useAppStore.getState().profile;
            if (!friend || !me.userId || !me.ed25519PublicKeyHex || !friend.ed25519PublicKeyHex) return;
            const code = safetyNumber({ userId: me.userId, ed25519Hex: me.ed25519PublicKeyHex }, { userId: friend.userId, ed25519Hex: friend.ed25519PublicKeyHex });
            Alert.alert(p.safety, `${code}\n\n${p.safetyBody}`);
          }}
          accessibilityRole="button"
          accessibilityLabel={p.safety}
          hitSlop={12}
          style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="lock-closed" size={18} color={C.cyan} />
        </Pressable>
      </View>
      <KeyboardSafeView style={{ flex: 1 }}>
        {userId && <TranslationBar key={userId} language={language} pair={pair}
          change={next=>setTranslation(next ? { peer:userId, pair:next } : null)} />}
        <FlatList
          ref={listRef}
          data={data}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          keyExtractor={(m) => m.id}
          inverted
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>{r.fcEmpty}</Text>}
          renderItem={({ item }) =>
            'transfer' in item ? (friend ? <View style={[styles.bubble,item.transfer.mine?styles.mine:styles.theirs,item.transfer.mine!==rtl?styles.alignEnd:styles.alignStart]}>
                <DirectAttachmentBubble chooseFolder={media.chooseFolder} peer={friend.userId} item={item.transfer} ready={item.transfer.media?media.typed:media.ready}
                  name={item.transfer.mine ? ownName?.trim() || strings.youLabel : author}
                  color={item.transfer.mine?C.inkOnGold:C.emerald} ink={item.transfer.mine?C.inkOnGold:C.textPrimary}
                  canRecall={!!extras} forMe={strings.threadActionDeleteForMe} forAll={p.del} cancel={p.cancel}/>
              </View> : null) :
            item.sys === 'groupAdded' ? (
              <View style={styles.groupAddedRow}>
                <Text style={styles.sysLine} allowFontScaling maxFontSizeMultiplier={1.6}>
                  {strings.groupAddedByFriend.replace('{group}', item.text).replace('{name}', friend?.displayName || '')}
                </Text>
                <Pressable
                  onPress={() => {
                    const groupId = item.gid;
                    if (groupId) confirmLeaveGroup(groupId, strings, undefined, () => {
                      router.push({pathname:'/(modals)/group-edit',params:{groupId}});
                    });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={strings.leaveGroup}
                  style={styles.groupLeaveBtn}
                >
                  <Text style={styles.groupLeaveTxt} allowFontScaling maxFontSizeMultiplier={1.6}>{strings.leaveGroup}</Text>
                </Pressable>
              </View>
            ) : item.sys ? (
              <Text style={styles.sysLine}>{strings.friendsAddedTitle}</Text>
            ) : (
              <Pressable
                onLayout={communicationQaEnabled && !item.mine && !item.sys
                  ? () => communicationQa('dm_ui_row',item.id,0) : undefined}
                onPress={() => (item.mine && item.st === 'failed' && userId ? void retryFriendDm(String(userId), item.id) : setSel(!item.del && sel?.id!==item.id ? item : null))}
                onLongPress={() => !item.del && setSel(item)}
                accessibilityHint={p.reply}
                style={[styles.bubble, item.mine ? styles.mine : styles.theirs, item.mine !== rtl ? styles.alignEnd : styles.alignStart, sel?.id === item.id && styles.selected]}
              >
                <Text testID="friendMessageAuthor" style={[styles.author, item.mine && styles.msgMine, { textAlign }]} numberOfLines={2}>
                  {item.mine ? ownName?.trim() || strings.youLabel : author}
                </Text>
                {item.re ? (
                  <View style={styles.quote}>
                    <Text style={[styles.quoteTxt, item.mine && styles.msgMine, { textAlign }]} numberOfLines={2} allowFontScaling maxFontSizeMultiplier={1.6}>{item.re.s}</Text>
                  </View>
                ) : null}
                <Text style={[styles.msg, item.mine && styles.msgMine, { textAlign }, item.del && styles.deleted]}>{item.del ? p.deleted : item.text}</Text>
                {!item.mine && !item.del && arrivedVia(item) ? <Text style={styles.meta}>Last hop · {arrivedVia(item)}</Text> : null}
                {pair && translateIncoming(item,inView) && <InlineTranslation
                  key={JSON.stringify([item.id,item.ed,pair.from,pair.to])} pair={pair} text={item.text} visible={onScreen.includes(item.id)} />}
                {item.rx && (item.rx.me || item.rx.them) ? (
                  <Text style={styles.rx} accessibilityLabel="reactions">{[item.rx.them, item.rx.me].filter(Boolean).join(' ')}</Text>
                ) : null}
                <View style={[styles.metaRow, rtl && styles.rowRev]}>
                  <Text style={[styles.meta, item.mine && styles.metaMine]}>
                    {item.ed && !item.del ? `${p.edited} · ` : ''}
                    {new Date(item.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                  {item.mine ? (
                    <Ionicons
                      name={item.st === 'delivered' ? 'checkmark-done' : item.st === 'sent' ? 'checkmark' : item.st === 'failed' ? 'alert-circle' : item.st === 'pending' ? 'time-outline' : 'checkmark'}
                      size={18}
                      style={showRead(item) ? styles.readTick : undefined}
                      color={showRead(item) ? '#075DCF' : item.st === 'failed' ? C.amber : C.inkOnGold}
                      accessibilityLabel={showRead(item) ? strings.tickReadA11y :
                        item.st === 'delivered' ? strings.tickDeliveredA11y : item.st === 'failed' ? strings.tickFailedA11y :
                        item.st === 'pending' ? strings.tickWaitingA11y : strings.tickSentA11y}
                    />
                  ) : null}
                </View>
              </Pressable>
            )
          }
        />
        {sel ? (
          <View style={styles.actionBar}>
            {extras ? (
              <View style={[styles.reactRow, rtl && styles.rowRev]}>
                {QUICK_REACTIONS.map((e) => (
                  <Pressable
                    key={e}
                    style={styles.reactBtn}
                    accessibilityRole="button"
                    accessibilityLabel={e}
                    onPress={() => {
                      const cur = sel.rx?.me === e ? '' : e;
                      void sendFriendControl(String(userId), { k: 'react', id: sel.id, e: cur });
                      setSel(null);
                    }}
                  >
                    <Text style={styles.reactTxt}>{e}</Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <Text style={styles.hint} allowFontScaling maxFontSizeMultiplier={1.6}>{p.needsUpdate}</Text>
            )}
            <View style={[styles.actRow, rtl && styles.rowRev]}>
              {userId&&privateTextAllowed(sel)&&<ForwardPrivate peer={userId} message={sel} color={C.cyan} close={()=>setSel(null)}/>}
              <Pressable style={styles.actBtn} accessibilityRole="button" onPress={()=>{
                if (!userId) return;
                const target=sel, peer=userId;
                setSel(null);
                Alert.alert(strings.threadActionDeleteForMe,'Only this chat on this phone will change. Unsent items will stop retrying.',[
                  {text:p.cancel,style:'cancel'},
                  {text:strings.threadActionDeleteForMe,style:'destructive',onPress:()=>{
                    useFriendChatStore.getState().removeHere(peer,target);
                    if (replyTo?.id===target.id) setReplyTo(null);
                    if (editing?.id===target.id) {setEditing(null);setDraft('');}
                  }},
                ]);
              }}><Text style={styles.actTxt}>{strings.threadActionDeleteForMe}</Text></Pressable>
              <Pressable style={styles.actBtn} accessibilityRole="button" onPress={() => { setReplyTo(sel); setEditing(null); setSel(null); }}>
                <Text style={styles.actTxt} allowFontScaling maxFontSizeMultiplier={1.5}>{p.reply}</Text>
              </Pressable>
              {extras && sel.mine && Date.now() - sel.ts < FRIEND_EDIT_WINDOW_MS ? (
                <Pressable style={styles.actBtn} accessibilityRole="button" onPress={() => { setEditing(sel); setReplyTo(null); setDraft(sel.text); setSel(null); }}>
                  <Text style={styles.actTxt} allowFontScaling maxFontSizeMultiplier={1.5}>{p.edit}</Text>
                </Pressable>
              ) : null}
              {extras && sel.mine && Date.now() - sel.ts < FRIEND_DELETE_WINDOW_MS ? (
                <Pressable
                  style={styles.actBtn}
                  accessibilityRole="button"
                  onPress={() => {
                    const target = sel;
                    setSel(null);
                    Alert.alert(p.del, target.text.slice(0, 80), [
                      { text: p.cancel, style: 'cancel' },
                      { text: p.del, style: 'destructive', onPress: () => {
                        if (!userId || !friendSupportsV3(userId)) {Alert.alert(p.needsUpdate);return;}
                        void sendFriendControl(userId,{k:'del',id:target.id}).then(r=>Alert.alert(r.ok?'Recall requested':'Could not send recall',
                          r.ok?'The other phone must receive the request. Saved copies may remain.':'The other phone may still have a copy.'))
                          .catch(()=>Alert.alert('Recall could not be confirmed.'));
                      } },
                    ]);
                  }}
                >
                  <Text style={[styles.actTxt, { color: C.amber }]} allowFontScaling maxFontSizeMultiplier={1.5}>{p.del}</Text>
                </Pressable>
              ) : null}
              <Pressable style={styles.actBtn} accessibilityRole="button" onPress={() => setSel(null)}>
                <Text style={styles.actTxt} allowFontScaling maxFontSizeMultiplier={1.5}>{p.cancel}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {replyTo || editing ? (
          <View style={[styles.banner, rtl && styles.rowRev]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTitle} allowFontScaling maxFontSizeMultiplier={1.5}>{editing ? p.editing : p.replying}</Text>
              <Text style={[styles.bannerTxt, { textAlign }]} numberOfLines={1} allowFontScaling maxFontSizeMultiplier={1.5}>{(editing ?? replyTo)!.text}</Text>
            </View>
            <Pressable
              onPress={() => { if (editing) setDraft(''); setReplyTo(null); setEditing(null); }}
              accessibilityRole="button"
              accessibilityLabel={p.cancel}
              hitSlop={12}
            >
              <Ionicons name="close" size={20} color={C.textMuted} />
            </Pressable>
          </View>
        ) : null}
        {friend && !editing && (
          <View style={[styles.tools, rtl && styles.rowRev]}>
            <Pressable style={styles.tool} accessibilityRole="button" accessibilityLabel={strings.threadEmojiA11y}
              accessibilityState={{ expanded: emoji }} onPress={() => { Keyboard.dismiss(); setEmoji(!emoji); }}>
              <Ionicons name="happy-outline" color={C.cyan} size={23} />
            </Pressable>
            <NativeFriendMediaActions key={friend.userId} peer={friend.userId} />
            <Pressable style={styles.tool} testID="friendLocation" accessibilityRole="button"
              accessibilityLabel={strings.chatAttachLocation} disabled={locating || busy || !!draft}
              onPress={() => Alert.alert(strings.chatAttachLocation, friend.displayName, [
                { text: language === 'ar' ? 'تقريبي' : language === 'ur' ? 'تقریباً' : 'Approximate', onPress: () => void friendLocation(true) },
                { text: language === 'ar' ? 'دقيق' : language === 'ur' ? 'درست مقام' : 'Precise', onPress: () => void friendLocation(false) },
                { text: strings.cancel, style: 'cancel' },
              ])}>
              <Ionicons name={locating ? 'time-outline' : 'location-outline'} color={locating || busy || draft ? C.textMuted : C.cyan} size={23} />
            </Pressable>
            <Pressable style={styles.tool} accessibilityRole="button" accessibilityLabel={strings.chatAttachContact}
              disabled={busy || !!draft} onPress={() => setSharingCard(true)}>
              <Ionicons name="person-add-outline" color={busy || draft ? C.textMuted : C.cyan} size={22} />
            </Pressable>
          </View>
        )}
        {friend && sharingCard && <ContactShareModal visible onClose={() => setSharingCard(false)}
          myCard={{memberId:profile.memberId,displayName:profile.displayName,userId:profile.userId}}
          members={contacts.map(f => ({memberId:f.memberId,displayName:f.displayName,userId:f.userId}))}
          onSelect={person => { setSharingCard(false); addToDraft(person.displayName + '\n' + (person.userId ?? '')); }} />}
        {friend && emoji && <EmojiPanel onPick={value => setDraft(text => text + value)} />}
        {friend&&(!plan||editing&&draft.length>FRIEND_DM_MAX_TEXT||plan.length>1)&&<Text style={{textAlign:'center',color:C.textMuted,fontSize:13,paddingVertical:4}}>
          {!plan?'Over 16,000 · Shorten before sending':editing?'Edit limit · 1,000':plan.length+' numbered parts · '+draft.length.toLocaleString()+' / 16,000'}
        </Text>}
        {friend && <DirectAttachmentPanel key={friend.userId} peer={friend.userId} color={C.cyan} ready={media.ready} />}
        <View style={[styles.composer, rtl && styles.rowRev]}>
          <TextInput
            style={[styles.input, { textAlign }]}
            value={draft}
            onFocus={() => setEmoji(false)}
            onChangeText={setDraft}
            placeholder={r.fcPlaceholder}
            placeholderTextColor={C.textMuted}
            multiline
            editable={Boolean(friend) && !locating && !busy}
          />
          <Pressable
            style={[styles.sendBtn, (!draft.trim() || busy || !friend) && styles.sendOff]}
            disabled={!draft.trim() || busy || !friend}
            onPress={() => void send()}
            accessibilityRole="button"
            accessibilityLabel={r.fcSend}
          >
            <Ionicons name="send" size={18} color={C.inkOnGold} />
          </Pressable>
        </View>
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  rowRev: { flexDirection: 'row-reverse' },
  title: { color: C.textPrimary, fontSize: 17, fontWeight: '700' },
  sub: { color: C.textMuted, fontSize: 12 },
  list: { padding: 12, gap: 8, flexGrow: 1 },
  empty: { color: C.textMuted, textAlign: 'center', marginTop: 40, paddingHorizontal: 24, lineHeight: 20 },
  bubble: { maxWidth: '80%', minWidth: 72, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 },
  mine: { backgroundColor: C.gold },
  theirs: { backgroundColor: C.surfaceElevated },
  alignEnd: { alignSelf: 'flex-end' },
  alignStart: { alignSelf: 'flex-start' },
  author: { fontSize: 13, fontWeight: '700', color: C.emerald, marginBottom: 3 },
  readTick: { borderRadius: 10, backgroundColor: '#EFF6FF', color: '#075DCF', paddingHorizontal: 3 },
  msg: { color: C.textPrimary, fontSize: 15 },
  msgMine: { color: C.inkOnGold },
  meta: { color: C.textMuted, fontSize: 11 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2, alignSelf: 'flex-end' },
  groupAddedRow: { alignItems: 'center', gap: 6, marginVertical: 6 },
  groupLeaveBtn: { minHeight: 44, minWidth: 96, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  groupLeaveTxt: { color: C.danger, fontSize: 13, fontWeight: '700' },
  sysLine: { alignSelf: 'center', color: C.textMuted, fontSize: 12, backgroundColor: C.surface, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  metaMine: { color: C.inkOnGold, opacity: 0.7 },
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-evenly', paddingHorizontal: 4 },
  tool: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  input: { flex: 1, minHeight: 48, maxHeight: 120, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: C.surface, color: C.textPrimary, fontSize: 15, borderWidth: 1, borderColor: C.border, },
  sendBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.4 },
  selected: { borderWidth: 2, borderColor: C.cyan },
  quote: { borderLeftWidth: 3, borderLeftColor: C.cyan, paddingLeft: 8, marginBottom: 4, opacity: 0.85 },
  quoteTxt: { color: C.textSecondary, fontSize: 13 },
  deleted: { fontStyle: 'italic', opacity: 0.7 },
  rx: { fontSize: 16, marginTop: 2 },
  actionBar: { paddingHorizontal: 10, paddingTop: 8, gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border, backgroundColor: C.surface },
  reactRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reactBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: C.surfaceElevated },
  reactTxt: { fontSize: 22 },
  actRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 6 },
  actBtn: { minHeight: 48, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: C.border },
  actTxt: { color: C.textPrimary, fontSize: 14, fontWeight: '600' },
  hint: { color: C.textMuted, fontSize: 12, lineHeight: 17 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border, backgroundColor: C.surface },
  bannerTitle: { color: C.cyan, fontSize: 12, fontWeight: '700' },
  bannerTxt: { color: C.textSecondary, fontSize: 13 },
});
