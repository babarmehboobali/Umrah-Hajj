import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button, Text, View } from 'react-native';
import { isFriendVerified, useFriendsStore } from '@/store/useFriendsStore';
import { consentMeshRelayEnabled } from './flags';
import { activateRelayConsent, currentRelayConsent, RELAY_BATTERY_FLOOR, RELAY_DAILY_BYTES,
  revokeRelayConsent, subscribeRelayConsent } from './relayConsent';

export function RelayConsentPanel() {
  const friends = useFriendsStore(state => state.friends);
  const grant = useSyncExternalStore(subscribeRelayConsent, currentRelayConsent);
  const [selected, select] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!grant) return;
    const handle = setTimeout(() => {
      void revokeRelayConsent().catch(() => {});
      setStatus('Permission expired. Forwarding stopped.');
    }, Math.max(0, grant.expiresAt - Date.now()));
    return () => clearTimeout(handle);
  }, [grant]);

  if (!consentMeshRelayEnabled) return null;

  const eligible = friends.filter(friend => isFriendVerified(friend));
  return <View style={{ gap: 8 }}>
    <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: '600' }}>Volunteer relay permission</Text>
    <Text>Choose two verified friends to allow one-hop Nearby forwarding of sealed private text and receipts between them for one hour. This permission does not turn on your existing relay switches.</Text>
    <Text>{RELAY_DAILY_BYTES / 1024} KiB of application data per day. Stops below {RELAY_BATTERY_FLOOR}% battery. No stored relays, internet, media or SOS under this permission.</Text>
    {grant ? <>
      <Text>Permission for {grant.peer.slice(-8).toUpperCase()} and {grant.partner.slice(-8).toUpperCase()} until {new Date(grant.expiresAt).toLocaleTimeString()}. Existing relay and battery settings still apply.</Text>
      <Button title="Stop and revoke permission" onPress={() => {
        setStatus('Forwarding stopped on this device.');
        void revokeRelayConsent().catch(() => setStatus('Forwarding stopped on this device. The local revocation record could not be saved.'));
      }} />
    </> : <>
      {eligible.length < 2 && <Text>Verify both friends with the existing safety-number check before granting permission.</Text>}
      {eligible.map(friend => {
        const key = friend.ed25519PublicKeyHex;
        const chosen = selected.includes(key);
        return <Button key={key} disabled={saving || (!chosen && selected.length === 2)}
          title={(chosen ? 'Remove ' : 'Select ') + friend.displayName + ' · ' + key.slice(-8).toUpperCase()}
          onPress={() => select(list => chosen ? list.filter(item => item !== key) : [...list, key])} />;
      })}
      <Button title="Allow relay between selected friends" disabled={selected.length !== 2 || saving} onPress={() => {
        const [first, second] = selected;
        if (!first || !second || saving) return;
        setSaving(true);
        void activateRelayConsent(first, second).then(() => setStatus('Permission recorded on this device.'),
          error => setStatus(error instanceof Error ? error.message : 'Permission could not be saved.')).finally(() => setSaving(false));
      }} />
      {saving && <Button title="Cancel relay activation" onPress={() => {
        void revokeRelayConsent().catch(() => {});
      }} />}
    </>}
    {!!status && <Text accessibilityLiveRegion="polite">{status}</Text>}
  </View>;
}
