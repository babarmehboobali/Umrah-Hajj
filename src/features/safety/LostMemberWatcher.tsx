/** v11.3.0: background check (every 30 s) that warns a leader when a member drifts too far or goes quiet. */
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { alertPolicy, channelFor } from '@/settings/alertPrefs';
import * as Notifications from 'expo-notifications';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { displayNameFor } from '@/features/profile/sameNameTags';
import { t } from '@/i18n/translations';
import { findLostMembers, lostAlertEnabled } from './lostMember';

export function LostMemberWatcher() {
  const groupId = useMeshStore((s) => s.group?.groupId ?? null);
  const alerted = useRef(new Map<number, number>());
  const sessionStart = useRef(Date.now());

  useEffect(() => {
    alerted.current.clear();
    sessionStart.current = Date.now();
    if (!groupId) return;
    const check = () => {
      const app = useAppStore.getState();
      const mesh = useMeshStore.getState();
      const selfId = app.profile.memberId;
      const isLeader = app.profile.role === 'leader' || (mesh.group?.admins ?? []).includes(selfId);
      if (!lostAlertEnabled(app.lostAlertMode, isLeader)) return;
      const members = useMeshLinkStore.getState().members;
      const peers = Object.values(members).map((m) => ({
        memberId: m.memberId,
        name: displayNameFor(m.memberId, members, m.name, app.profile.displayName),
        lastHeardMs: m.lastHeardMs,
        distanceMeters: mesh.peers[m.memberId]?.distanceMeters,
      }));
      const hits = findLostMembers(
        peers,
        { distanceM: app.lostAlertDistanceM, silentMin: app.lostAlertSilentMin },
        Date.now(),
        alerted.current,
        sessionStart.current,
        selfId,
      );
      if (hits.length === 0) return;
      // v11.5.0 Settings → Alerts → Nearby-person alerts OFF (or quiet hours) → no lost-member alert.
      const policy = alertPolicy(app);
      if (!policy.presence) return;
      const s = t(app.language);
      // v11.5.0: the first notification vibrates once (if Vibration is on); the others are posted without vibration.
      hits.slice(0, 3).forEach((h, i) => {
        const body =
          h.reason === 'distance'
            ? s.lostAlertFar.replace('{name}', h.name).replace('{m}', String(h.value))
            : s.lostAlertSilent.replace('{name}', h.name).replace('{min}', String(h.value));
        void Notifications.scheduleNotificationAsync({
          identifier: `lost-${h.memberId}`,
          content: { title: s.lostAlertTitle, body, sound: app.quietMode || !policy.sound || i > 0 ? false : 'default', data: { memberId: h.memberId } },
          trigger: Platform.OS === 'android' ? { channelId: channelFor('messages', i === 0 ? policy : { vibrate: false, sound: false }) } : null,
        }).catch(() => undefined);
      });
    };
    const id = setInterval(() => {
      if (AppState.currentState !== 'background' || Platform.OS === 'android') check();
    }, 30_000);
    return () => clearInterval(id);
  }, [groupId]);

  return null;
}
