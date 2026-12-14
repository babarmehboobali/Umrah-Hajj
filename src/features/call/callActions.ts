import { friendCallPlan } from '@/mesh/CallProtocol';
import { directCallTransport, friendSupportsCalls } from '@/features/nearby/nearbyFriends';
/**
 * v11.3.0 one Call flow for every entry point (profile, DM header, long-press, elderly card):
 *  1. In-app call when the member is on a fast link (Nearby / Wi-Fi Direct / LAN).
 *  2. Phone call (tel:) as the second option when they shared a number and the phone is not in airplane mode.
 *  3. Bluetooth-only or out of range: say so and offer walkie-talkie or a voice note instead.
 */
import { Alert, Platform } from 'react-native';
import { groupLiveVoiceEnabled } from '@/config/liveVoice';
import * as Network from 'expo-network';
import { router } from 'expo-router';
import { openThread } from '@/navigation/openThread';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { callEngine } from '@/engines/CallEngine';
import { callNumber, isValidE164 } from '@/engines/PhoneCall';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { callOptions } from '@/mesh/CallProtocol';
import { LIVE_TRANSPORTS } from '@/mesh/LivePtt';
import { t } from '@/i18n/translations';
import { dmThread, groupDmThreadId } from '@/mesh/ChatModel';
import { useMeshStore } from '@/store/useMeshStore';

async function hasPhoneService(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    return !(await Network.isAirplaneModeEnabledAsync());
  } catch {
    return true;
  }
}

function nativeOk(): boolean {
  try {
    return UmrahP2PBridge.isAvailable() && UmrahP2PBridge.isOpusAvailable();
  } catch {
    return false;
  }
}

export async function startCallFlow(memberId: number, name: string, phoneOverride?: string | null): Promise<void> {
  const s = t(useAppStore.getState().language);
  const member = useMeshLinkStore.getState().members[memberId];
  const shared = phoneOverride ?? member?.phone ?? null;
  const opts = callOptions({
    peer: member,
    now: Date.now(),
    fastTransports: LIVE_TRANSPORTS,
    nativeAvailable: nativeOk() && groupLiveVoiceEnabled(),
    sharedPhone: shared && isValidE164(shared) ? shared : null,
    hasCellular: await hasPhoneService(),
  });
  const phoneCall = () =>
    void callNumber(opts.phone!).then((ok) => {
      if (!ok) Alert.alert(s.callLabel, s.callFailed);
    });
  const inApp = () => {
    if (!callEngine.dial(memberId, name)) Alert.alert(s.callLabel, s.callAlreadyInCall);
  };

  if (opts.inApp === 'ok') {
    if (!opts.phone) return inApp();
    Alert.alert(name, undefined, [
      { text: s.callInApp, onPress: inApp },
      { text: s.callPhone, onPress: phoneCall },
      { text: s.cancel, style: 'cancel' },
    ]);
    return;
  }

  const why = opts.inApp === 'ble_only' ? s.callBleOnly : opts.inApp === 'out_of_range' ? s.callOutOfRange : s.callUnavailable;
  const buttons: { text: string; onPress?: () => void; style?: 'cancel' }[] = [];
  if (opts.phone) buttons.push({ text: s.callPhone, onPress: phoneCall });
  buttons.push({ text: s.callUseWalkie, onPress: () => router.push({ pathname: '/(modals)/walkie', params: { to: String(memberId) } }) });
  buttons.push({ text: s.callSendVoiceNote, onPress: () => {
      const g = useMeshStore.getState().group;
      // Round 4: the call sheet can be opened over a modal; Back from the voice-note chat returns to it intact.
      openThread({ pathname: '/(modals)/thread', params: { id: g ? groupDmThreadId(g.groupId, memberId) : dmThread(memberId), groupId: g?.groupId } }, { origin: 'global' });
    },
  });
  buttons.push({ text: s.cancel, style: 'cancel' });
  Alert.alert(name, why, buttons);
}

export function friendCallPlanFor(userId: string, memberId: number) {
  const transport = directCallTransport(userId, memberId);
  return friendCallPlan({
    link: transport ? 'live' : 'offline', groupPeer: undefined, now: Date.now(),
    fastTransports: LIVE_TRANSPORTS, nativeAvailable: nativeOk(),
    friendCallCapable: friendSupportsCalls(userId), friendTransport: transport,
    friendDirect: !!transport, requirePrivate: true,
  });
}

export function startFriendCallFlow(userId: string, memberId: number, name: string): void {
  const language = useAppStore.getState().language;
  const s = t(language);
  // The entry point stays stable when a radio changes. Re-evaluate the private route on every tap.
  const plan = friendCallPlanFor(userId, memberId);
  if (plan.route !== 'friend') {
    const reason = !nativeOk() ? 'native' : plan.decision === 'ble_only' ? 'slow' :
      plan.decision === 'not_live' ? 'link' : 'peer';
    Alert.alert(name, friendCallHint(language, reason));
    return;
  }
  if (!callEngine.dialFriend(userId, memberId, name)) {
    Alert.alert(name, ['idle', 'ended'].includes(callEngine.state.phase) ?
      friendCallHint(language, 'link') : s.callAlreadyInCall);
  }
}

function friendCallHint(language: string, reason: 'native' | 'slow' | 'link' | 'peer'): string {
  const copy = {
    en: {
      native: 'In-app audio is unavailable on this phone.',
      slow: 'This connection is too slow for a call. Connect both phones to the same Wi-Fi or hotspot and try again.',
      link: 'A direct call connection is not ready. Open this chat on both phones and exchange a message, then try again.',
      peer: 'This contact has not confirmed support for private calls yet. Check that both apps are up to date.',
    },
    ur: {
      native: 'اس فون پر ایپ کے اندر آڈیو دستیاب نہیں ہے۔',
      slow: 'کال کے لیے یہ رابطہ سست ہے۔ دونوں فون ایک ہی وائی فائی یا ہاٹ اسپاٹ سے جوڑیں۔',
      link: 'براہ راست رابطہ تیار نہیں۔ دونوں فونز پر یہ چیٹ کھولیں، پیغام بھیجیں اور دوبارہ کوشش کریں۔',
      peer: 'دوسرے فون سے نجی کال کی سہولت کی تصدیق نہیں ہوئی۔ دونوں ایپس کا ورژن چیک کریں۔',
    },
    ar: {
      native: 'صوت المكالمات داخل التطبيق غير متاح على هذا الهاتف.',
      slow: 'الاتصال بطيء للمكالمة. اربط الهاتفين بشبكة واي فاي أو نقطة اتصال واحدة.',
      link: 'الاتصال المباشر غير جاهز. افتح المحادثة على الهاتفين وتبادل رسالة ثم أعد المحاولة.',
      peer: 'لم يؤكد هاتف الطرف الآخر دعم المكالمات الخاصة بعد. تحقق من تحديث التطبيقين.',
    },
  };
  return copy[language === 'ur' || language === 'ar' ? language : 'en'][reason];
}
