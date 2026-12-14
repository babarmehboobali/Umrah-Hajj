import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { rosterSyncBridge } from '@/engines/RosterSyncBridge';
import { GUARDIAN_MANUAL_EMERGENCY_ENABLED, GUARDIAN_STATUS_V1_ENABLED } from '@/mesh/featureFlags';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { GUARDIAN_ACTIONS, GUARDIAN_STATUSES, guardianAction, type GuardianKind, type GuardianRecord } from './GuardianProtocol';

const labels: Record<GuardianKind, string> = {
  confirmed_safe: 'I’m safe', assistance_requested: 'I need assistance', session_ended: 'End safety check',
  help: 'Request help', safe: 'Report safe', separated: 'I’m separated', medical: 'Request medical help',
  directions: 'Request directions', lost_contact: 'Report lost contact',
};

export function GuardianThreadPanel({ group, peer, textColor }: { group: string; peer: number; textColor: string }) {
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState('');
  const [rows, setRows] = useState<GuardianRecord[]>([]);
  const busy = useRef(false);
  const change = useMeshLinkStore(state => state.guardianRecords);
  const enabled = GUARDIAN_STATUS_V1_ENABLED || GUARDIAN_MANUAL_EMERGENCY_ENABLED;

  useEffect(() => {
    if (!enabled || !open) return;
    let cancelled = false;
    let revision = 0;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const request = ++revision;
      const records = await p2pMeshController.readGuardianThread(group, peer);
      if (cancelled || revision !== request) return;
      setRows(records);
      if (expiry !== undefined) clearTimeout(expiry);
      if (records.length) expiry = setTimeout(() => void refresh(),
        Math.max(1, Math.min(...records.map(row => row.packet.expires)) - Date.now() + 20));
    };
    const unsubscribe = rosterSyncBridge.subscribe(() => void refresh());
    void refresh();
    return () => {
      cancelled = true;
      unsubscribe();
      if (expiry !== undefined) clearTimeout(expiry);
    };
  }, [change, enabled, group, open, peer]);

  if (!enabled) return null;

  async function send(kind: GuardianKind) {
    if (busy.current) return;
    busy.current = true;
    try {
      const result = await p2pMeshController.queueGuardian(peer, kind);
      if (result === 'queued') setHint('Queued. Waiting for a verified recipient receipt.');
      else if (result === 'verify-member') setHint('Verify the member before sending.');
      else setHint('Could not verify that this action was queued. Check the safety status below.');
    } finally {
      busy.current = false;
    }
  }

  async function verifyMember() {
    if (busy.current) return;
    busy.current = true;
    try {
      const requested = await p2pMeshController.verifyGuardianMember(peer);
      setHint(requested ? 'Verification requested. Send once your peer responds.' : 'Verification could not be requested.');
    } finally {
      busy.current = false;
    }
  }

  const button = (label: string, onPress: () => void, id?: string) =>
    <Pressable key={label} testID={id} accessibilityRole="button" onPress={onPress} style={styles.button}>
      <Text style={{ color: textColor }}>{label}</Text>
    </Pressable>;

  return <View style={styles.panel}>
    {button(open ? 'Close safety options' : 'Safety options', () => setOpen(!open), 'guardian-options')}
    {open ? <>
      {button('Verify member', () => void verifyMember(), 'guardian-verify-member')}
      {[...(GUARDIAN_STATUS_V1_ENABLED ? GUARDIAN_STATUSES : []),
        ...(GUARDIAN_MANUAL_EMERGENCY_ENABLED ? GUARDIAN_ACTIONS : [])].map(kind =>
        button(labels[kind], () => Alert.alert(labels[kind],
          guardianAction(kind) ? 'Send to this group member. This does not contact emergency services.' : 'Share with this group member.',
          [{ text: 'Cancel', style: 'cancel' }, { text: 'Send', onPress: () => void send(kind) }]), 'guardian-' + kind))}
      {hint ? <Text style={{ color: textColor }} accessibilityLiveRegion="polite">{hint}</Text> : null}
      {rows.length === 0 ? <Text style={{ color: textColor }}>Safety status unknown</Text> : null}
      {rows.slice(0, 4).map(({ packet, mine, confirmed }) => <Text key={packet.id} style={{ color: textColor }}>
        {packet.kind ? labels[packet.kind] : ''}
        {mine ? confirmed ? ' · Recipient confirmed' : ' · Unconfirmed' : ' · Verified group member'}
      </Text>)}
    </> : null}
  </View>;
}

const styles = StyleSheet.create({
  panel: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingHorizontal: 12 },
  button: { paddingVertical: 12, paddingHorizontal: 6 },
});
