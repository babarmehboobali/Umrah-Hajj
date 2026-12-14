import { Platform } from 'react-native';
import { router } from 'expo-router';
import { useFriendsStore } from '@/store/useFriendsStore';
import { profileIdentity } from '@/engines/ProfileIdentity';
import { secureStorageStatus } from '@/store/secureKv';
import * as Notifications from 'expo-notifications';
import { openThread } from '@/navigation/openThread';
import { canonicalThreadId, notificationContent, notifyDecision, threadAliases, type NotifyKind, type ThreadId } from '@/mesh/ChatModel';
import { notifPrivacyStrings, redactNotification } from '@/features/chat/notifPrivacy';
import { useChatStore } from '@/store/useChatStore';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { t } from '@/i18n/translations';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { noteOpenedFromNotification } from '@/ads/notificationLaunch';
import * as Haptics from '@/utils/haptics';
import { alertPolicy, channelFor } from '@/settings/alertPrefs';

export { channelFor };

/**
 * v10.2 local notifications for mesh messages (no internet, no push server).
 * Android channels: Messages, Voice messages, SOS alerts. One notification per chat, replaced as new
 * messages arrive ("3 new"). Works while the app is in the background because the mesh foreground
 * service keeps the app process and radios alive. iOS uses threadIdentifier grouping.
 */
let initialised = false;
const unreadByThread = new Map<string, number>();

/** Creates / re-labels the Android channels in the app language (channel names show in system settings). */
let channelLang: string | null = null;
async function syncChannels(): Promise<void> {
  const lang = useAppStore.getState().language;
  if (channelLang === lang) return;
  channelLang = lang;
  const strings = t(lang);
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('messages', {
        name: strings.notif_channel_messages_name,
        description: strings.notif_channel_messages_desc,
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 180, 120, 180], lightColor: '#D4AF37', showBadge: true,
      });
      await Notifications.setNotificationChannelAsync('voice', {
        name: strings.notif_channel_voice_name,
        description: strings.notif_channel_voice_desc,
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250], lightColor: PlatinumTheme.colors.cyan, showBadge: true,
      });
      await Notifications.setNotificationChannelAsync('sos', {
        name: strings.notif_channel_sos_name,
        description: strings.notif_channel_sos_desc,
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 600, 200, 600, 200, 600], lightColor: PlatinumTheme.colors.danger, bypassDnd: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });
      // v11.5.0 Settings → Alerts: Android channels cannot change after creation, so each non-SOS channel has twins
      // (no vibration / no sound / silent). SOS has only the full channel: it always vibrates and sounds.
      for (const id of ['messages', 'voice'] as const) {
        const base = id === 'voice'
          ? { name: strings.notif_channel_voice_name, description: strings.notif_channel_voice_desc }
          : { name: strings.notif_channel_messages_name, description: strings.notif_channel_messages_desc };
        const twins: Array<[string, boolean, boolean]> = [['novib', false, true], ['nosound', true, false], ['silent', false, false]];
        for (const [suffix, vib, snd] of twins) {
          await Notifications.setNotificationChannelAsync(`${id}_${suffix}`, {
            ...base,
            importance: Notifications.AndroidImportance.HIGH,
            enableVibrate: vib,
            vibrationPattern: vib ? (id === 'voice' ? [0, 250] : [0, 180, 120, 180]) : [0],
            ...(snd ? {} : { sound: null }),
            showBadge: true,
          });
        }
      }
    }
  } catch {
    channelLang = null;
  }
}

export const notificationEngine = {
  async init(): Promise<void> {
    if (initialised) return;
    initialised = true;
    try {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
      });
      await syncChannels();
      Notifications.addNotificationResponseReceivedListener((resp) => openFromNotification(resp));
      const last = Notifications.getLastNotificationResponse();
      if (last) setTimeout(() => openFromNotification(last), 600);
    } catch {
      /* notifications unavailable: chat still works */
    }
  },

  async requestPermission(): Promise<boolean> {
    try {
      const cur = await Notifications.getPermissionsAsync();
      if (cur.granted) return true;
      const req = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: true } });
      return req.granted;
    } catch {
      return false;
    }
  },

  /** Called for every incoming text / voice / photo / SOS. Decides (pure rules in ChatModel) and posts. */
  async onIncoming(args: { thread: ThreadId; isMine: boolean; kind: NotifyKind; senderName: string; text?: string; durationSec?: number; mayPost?: () => boolean }): Promise<void> {
    await syncChannels();
    const chat = useChatStore.getState();
    const app = useAppStore.getState();
    const strings = t(app.language);
    // Recheck the authenticated contact and protected storage after asynchronous channel setup.
    if (args.mayPost && !args.mayPost()) return;
    // Round 2: the chat-list id (threadFor gives legacy 'dm:<id>' / 'group'), so the tap opens the same thread the chat
    // list does; the open-chat check and mutes accept either id.
    const activeGroupId = useMeshStore.getState().group?.groupId;
    const thread = canonicalThreadId(args.thread, activeGroupId);
    const activeThread = chat.activeThread ? canonicalThreadId(chat.activeThread, activeGroupId) : chat.activeThread;
    const mutedThreads = threadAliases(thread, activeGroupId).some((a) => chat.mutedThreads[a]) ? { ...chat.mutedThreads, [thread]: true } : chat.mutedThreads;
    const d = notifyDecision({
      appActive: chat.appActive, activeThread, thread, isMine: args.isMine, kind: args.kind,
      globalMute: chat.notificationsMuted, mutedThreads, quiet: app.quietMode,
    });
    const policy = alertPolicy(app);
    // v11.5.0: Message notifications OFF → nothing for chats (SOS is never affected).
    if (args.kind !== 'sos' && !policy.messages) return;
    if (!d.show) {
      // v11.5.0: the user is reading this chat (no notification) → one short in-app buzz, unless muted / quiet.
      const ctx = { appActive: false, activeThread, thread, isMine: args.isMine, kind: args.kind,
        globalMute: chat.notificationsMuted, mutedThreads, quiet: app.quietMode };
      if (!app.quietMode && policy.vibrate && notifyDecision(ctx).show) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return;
    }
    const unread = (unreadByThread.get(thread) ?? 0) + 1;
    unreadByThread.set(thread, unread);
    const groupName = useMeshStore.getState().group?.groupName ?? strings.notif_fallback_group;
    // §99 step 3, A21 (U047): "Hide notification content" redacts every chat notification at post time (no new channel
    // ids needed); the thread id stays in `data`. SOS is never hidden.
    const hidden = args.kind !== 'sos' && app.notifPrivate === true;
    const c = redactNotification(notificationContent({ thread, senderName: args.senderName, groupName, kind: args.kind, text: args.text, durationSec: args.durationSec, unread }), hidden, notifPrivacyStrings(app.language));
    const sosTitle = strings.notif_sos_title.replace('{{name}}', args.senderName);
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: args.kind === 'sos' ? `sos-${Date.now()}` : c.identifier,
        content: {
          title: args.kind === 'sos' ? sosTitle : c.title,
          body: args.kind === 'sos' ? args.text ?? strings.notif_sos_body_fallback : c.body,
          data: c.data,
          sound: args.kind === 'sos' ? 'default' : d.silent || !policy.sound ? false : 'default',
          threadIdentifier: c.identifier,
          color: args.kind === 'sos' ? '#C93C3C' : '#D4AF37',
        },
        trigger: Platform.OS === 'android' ? { channelId: channelFor(d.channel ?? 'messages', d.silent && args.kind !== 'sos' ? { ...policy, sound: false } : policy) } : null,
      });
    } catch {
      /* ignore */
    }
  },

  /** Opening a chat clears its notification and counter. */
  async clearThread(thread: ThreadId): Promise<void> {
    // Round 2 (Hajj port of RoamMesh R7): also the legacy-id notification ('thread-group' / 'thread-dm:<id>') an older
    // build, or a post before this fix, left for the same chat.
    for (const id of threadAliases(thread, useMeshStore.getState().group?.groupId)) {
      unreadByThread.delete(id);
      try {
        await Notifications.dismissNotificationAsync(`thread-${id}`);
      } catch {
        /* ignore */
      }
    }
  },
};

function openFromNotification(resp: Notifications.NotificationResponse) {
  noteOpenedFromNotification();
  const thread = (resp.notification.request.content.data as { thread?: unknown } | undefined)?.thread;
  if (typeof thread !== 'string') return;
  // Elderly mode: the full-screen elderly home already shows the big "Listen" card for unplayed voice.
  if (useAppStore.getState().elderlyMode) return;
  try {
    if (thread.startsWith('f:')) {
      const friends = useFriendsStore.getState();
      const friend = friends.friends.find(contact => contact.userId === thread.slice(2));
      if (secureStorageStatus().mode !== 'encrypted' || profileIdentity.recoveryState() ||
          !friend || friends.isBlocked(friend.userId, friend.memberId)) return;
      router.push({ pathname: '/(modals)/friend-chat', params: { userId: friend.userId } });
      return;
    }
    // Round 4: a notification can be tapped over any modal; it must not throw that modal away.
    // Round 2: a notification posted with a legacy id opens the chat-list thread (same read / receipt path).
    openThread({ pathname: '/(modals)/thread', params: { id: canonicalThreadId(thread, useMeshStore.getState().group?.groupId) } }, { origin: 'global' });
  } catch {
    /* router not ready */
  }
}
