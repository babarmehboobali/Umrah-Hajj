import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Switch, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { radioLinkLabel } from '@/i18n/radioLinks';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import { useInteropStore } from '@/interop/useInteropStore';
import { LINK_KIND, VISIBLE_LINKED_NETWORKS, type LinkedNetwork, type LinkKind } from '@/interop/flags';
import { foreignBleLink } from '@/interop/nativeLink';
import { bitchatService, useBitchatLinkStore } from '@/interop/bitchatService';
import { MAX_PUBLIC_TEXT_CHARS } from '@/interop/bitchat/adapter';
import { internetLinks, useInternetLinkStore, WORKER_NETS, type WorkerNet } from '@/interop/internetLinks';
import { RelayConsentSheet } from '@/components/mesh/RelayConsentSheet';
import { linkedSwitchAction, type LinkedSwitchTarget } from '@/features/connectivity/linkedConsent';
import type { ConsentToggleKey } from '@/i18n/connectivityStrings';

/**
 * "Linked networks": one switch per open network. Names are shown as plain text only ("works with"), never logos.
 * v11.5.0: BitChat (native foreign BLE profile), Nostr relays (phone-direct) and any Worker-bridged network that our
 * own Worker reports live (GET /v1/links/status) are available. Everything else stays under "Not available in this
 * version" with a non-interactive label, no toggle. Only explicit public posts from this screen leave the phone.
 */
const NETWORK_NAME: Record<LinkedNetwork, string> = {
  bitchat: 'BitChat / Zemzeme',
  nipbe: 'Nostr (Bluetooth, NIP-BE)',
  meshtastic: 'Meshtastic',
  meshcore: 'MeshCore',
  telegram: 'Telegram',
  nostr: 'Nostr (relays)',
  matrix: 'Element / Matrix',
  deltachat: 'Delta Chat / e-mail',
  briar: 'Briar (gateway)',
  reticulum: 'Reticulum / Sideband',
  berty: 'Berty',
  serval: 'Serval Mesh',
};

/** t238u: one list ranked by Play installs, top to least (same order as the failover router after our own mesh). */

export default function LinkedNetworksModal() {
  const language = useAppStore((s) => s.language);
  const strings = t(language);
  const rtl = isRtlLanguage(language);
  const flags = useInteropStore((s) => s.flags);
  const setMaster = useInteropStore((s) => s.setMaster);
  const setNetwork = useInteropStore((s) => s.setNetwork);
  const nativeReady = foreignBleLink.available;
  // B3.3 item 12: with connectivity consent withdrawn (or never given) a switch turned ON opens the consent screen.
  const consentAt = useAppStore((s) => s.connectivityConsentAt);
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentRequest, setConsentRequest] = useState<ConsentToggleKey | undefined>(undefined);
  const onSwitch = (target: LinkedSwitchTarget, v: boolean, apply: () => void) => {
    const action = linkedSwitchAction(target, v, consentAt, { bitchat: flags.bitchat.enabled, nostr: flags.nostr.enabled });
    if (action.kind === 'apply') return apply();
    setConsentRequest(action.request);
    setConsentOpen(true);
  };
  const il = useInternetLinkStore();
  const isWorkerNet = (n: LinkedNetwork): n is WorkerNet => (WORKER_NETS as readonly string[]).includes(n);
  const isAvailable = (n: LinkedNetwork) => (n === 'bitchat' && nativeReady) || n === 'nostr' || (isWorkerNet(n) && il.workerLive[n]);
  const availableNets = VISIBLE_LINKED_NETWORKS.filter(isAvailable);
  const unavailableNets = VISIBLE_LINKED_NETWORKS.filter((n) => !isAvailable(n));
  const bc = useBitchatLinkStore();
  const [draft, setDraft] = useState('');
  const showBitchat = nativeReady && flags.enabled && flags.bitchat.enabled;
  const nostrOn = flags.enabled && flags.nostr.enabled;
  const workerOn = flags.enabled && WORKER_NETS.some((n) => il.workerLive[n] && flags[n].enabled);
  const internetOn = nostrOn || workerOn;
  const showComposer = showBitchat || internetOn;
  const internetReady = (nostrOn && il.nostrRelaysOpen > 0) || workerOn;
  const canPost = (showBitchat && bc.running) || internetReady;
  const [posting, setPosting] = useState(false);
  const post = async () => {
    const text = draft.trim();
    if (!text || posting) return;
    setPosting(true);
    try {
      const [viaBle, viaNet] = await Promise.all([
        showBitchat ? bitchatService()?.postPublic(text).catch(() => false) ?? false : false,
        internetOn ? internetLinks()?.postPublic(text).catch(() => 0) ?? 0 : 0,
      ]);
      if (viaBle || viaNet > 0) setDraft('');
    } finally {
      setPosting(false);
    }
  };
  const feed = [
    ...bc.messages.map((m) => ({ id: `bc:${m.foreignId}`, nick: m.senderNick, label: `${m.label}${m.via === 'tunnel' ? ' ⇄' : ''}${m.verified ? '' : ' ?'}`, text: m.text, ts: m.timestampMs })),
    ...il.messages.map((m) => ({ id: m.id, nick: m.senderNick, label: m.mine ? 'you → internet' : `via ${NETWORK_NAME[m.net]}`, text: m.text, ts: m.timestampMs })),
  ]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 20);

  const kindTitle = (k: LinkKind) =>
    k === 'ble_mesh' ? strings.linkedNetSectionBle : k === 'lora_radio' ? strings.linkedNetSectionLora : strings.linkedNetSectionInternet;
  const subFor = (n: LinkedNetwork) => {
    if (LINK_KIND[n] !== 'internet_bridge' && !(n === 'bitchat' && nativeReady)) return strings.linkedNetNeedsUpdate;
    if (n === 'nostr') return `${strings.linkedNetInternetSub} · ${strings.linkedNetNostrStatus.replace('{n}', String(il.nostrRelaysOpen))}`;
    return LINK_KIND[n] === 'ble_mesh' ? strings.linkedNetBleSub : LINK_KIND[n] === 'lora_radio' ? strings.linkedNetRadioSub : strings.linkedNetInternetSub;
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={[styles.row, rtl && styles.rowReverse]}>
          <Text style={[styles.title, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetTitle}</Text>
          <TouchableOpacity onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={strings.radioDiagDone} style={styles.closeBtn}>
            <Text style={styles.close} allowFontScaling>{strings.radioDiagDone}</Text>
          </TouchableOpacity>
        </View>
        <Text style={[styles.sub, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetIntro}</Text>

        <TouchableOpacity
          style={[styles.requestsEntry, rtl && styles.rowReverse]}
          onPress={() => router.push('/(modals)/requests')}
          accessibilityRole="button"
          accessibilityLabel={strings.chatsRequestsRow}
        >
          <Ionicons name="people-circle-outline" size={22} color={PlatinumTheme.colors.emerald} />
          <Text style={[styles.requestsEntryTxt, rtl && styles.textRight]} allowFontScaling numberOfLines={1}>{strings.chatsRequestsRow}</Text>
          <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={PlatinumTheme.colors.textMuted} />
        </TouchableOpacity>

        <View style={[styles.item, rtl && styles.rowReverse]}>
          <View style={styles.itemText}>
            <Text style={[styles.itemTitle, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetTitle}</Text>
            <Text style={[styles.itemSub, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetMasterSub}</Text>
          </View>
          <Switch value={flags.enabled} onValueChange={(v) => onSwitch('master', v, () => setMaster(v))} accessibilityLabel={strings.linkedNetMasterSub} />
        </View>

        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetAvailable}</Text>
        <View style={styles.group}>
          {availableNets.length === 0 ? (
            <Text style={[styles.itemSub, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetNotAvailableYet}</Text>
          ) : availableNets.map((n) => (
            <View key={n} style={[styles.item, rtl && styles.rowReverse, !flags.enabled && styles.dim]}>
              <View style={styles.itemText}>
                <Text style={[styles.itemTitle, rtl && styles.textRight]} allowFontScaling>{NETWORK_NAME[n]}</Text>
                <Text style={[styles.itemSub, rtl && styles.textRight]} allowFontScaling>{`${kindTitle(LINK_KIND[n])} · ${subFor(n)}`}</Text>
              </View>
              <Switch value={flags[n].enabled} disabled={!flags.enabled} onValueChange={(v) => onSwitch(n, v, () => setNetwork(n, v))} accessibilityLabel={NETWORK_NAME[n]} />
            </View>
          ))}
        </View>

        <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetUnavailableSection}</Text>
        <View style={styles.group}>
          {unavailableNets.map((n) => (
            <View key={n} style={[styles.item, rtl && styles.rowReverse]}>
              <View style={styles.itemText}>
                <Text style={[styles.itemTitle, rtl && styles.textRight]} allowFontScaling>{NETWORK_NAME[n]}</Text>
                <Text style={[styles.itemSub, rtl && styles.textRight]} allowFontScaling>{kindTitle(LINK_KIND[n])}</Text>
              </View>
              <Text style={[styles.na, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetNotAvailableYet}</Text>
            </View>
          ))}
        </View>

        {showComposer && (
          <View style={styles.group}>
            <Text style={[styles.section, rtl && styles.textRight]} allowFontScaling>{showBitchat ? strings.linkedNetBitchatTitle : strings.linkedNetSectionInternet}</Text>
            {showBitchat && (
              <Text style={[styles.itemSub, rtl && styles.textRight]} allowFontScaling>
                {bc.error
                  ? bc.error
                  : strings.linkedNetBitchatStatus
                      // Incoming subscribers and outgoing clients can be links to the same device.
                      .replace(/^[^·]*\{n\}/, radioLinkLabel(language, (bc.status?.subscribers ?? 0) + (bc.status?.clients ?? 0)))
                      .replace('{rx}', String(bc.status?.rx ?? 0))
                      .replace('{tx}', String(bc.status?.tx ?? 0))}
                {bc.status?.lastError ? ` · ${bc.status.lastError}` : ''}
                {bc.nick ? `  (${bc.nick})` : ''}
              </Text>
            )}
            {nostrOn && (
              <Text style={[styles.itemSub, rtl && styles.textRight]} allowFontScaling>
                {strings.linkedNetNostrStatus.replace('{n}', String(il.nostrRelaysOpen))}
                {il.nick ? `  (${il.nick})` : ''}
              </Text>
            )}
            <Text style={[styles.note, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetBitchatNote}</Text>
            <View style={[styles.item, rtl && styles.rowReverse]}>
              <TextInput
                style={[styles.input, rtl && styles.textRight]}
                value={draft}
                onChangeText={setDraft}
                maxLength={MAX_PUBLIC_TEXT_CHARS}
                placeholder={internetOn ? strings.linkedNetPublicPlaceholder : strings.linkedNetBitchatPlaceholder}
                placeholderTextColor={PlatinumTheme.colors.textSecondary}
                accessibilityLabel={internetOn ? strings.linkedNetPublicPlaceholder : strings.linkedNetBitchatPlaceholder}
                editable={canPost && !posting}
              />
              <TouchableOpacity onPress={() => void post()} disabled={!canPost || posting || !draft.trim()} accessibilityRole="button" accessibilityLabel={strings.linkedNetBitchatPost} accessibilityState={{ disabled: !canPost || posting || !draft.trim(), busy: posting }} style={styles.closeBtn}>
                <Text style={[styles.close, (!canPost || posting || !draft.trim()) && styles.dim]} allowFontScaling>{strings.linkedNetBitchatPost}</Text>
              </TouchableOpacity>
            </View>
            {feed.length === 0 ? (
              <Text style={[styles.itemSub, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetBitchatEmpty}</Text>
            ) : (
              feed.map((m) => (
                <View key={m.id} style={styles.msg}>
                  <Text style={[styles.itemTitle, rtl && styles.textRight]} allowFontScaling>
                    {m.nick} <Text style={styles.itemSub}>· {m.label}</Text>
                  </Text>
                  <Text style={[styles.msgText, rtl && styles.textRight]} allowFontScaling>{m.text}</Text>
                </View>
              ))
            )}
          </View>
        )}

        <Text style={[styles.note, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetPublicOnlyNote}</Text>
        <Text style={[styles.note, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetPrivacyNote}</Text>
        <Text style={[styles.fine, rtl && styles.textRight]} allowFontScaling>{strings.linkedNetTrademarkNote}</Text>
      </ScrollView>
      <RelayConsentSheet visible={consentOpen} request={consentRequest} onClose={() => setConsentOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  requestsEntry: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: PlatinumTheme.colors.surface, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginTop: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: PlatinumTheme.colors.border },
  requestsEntryTxt: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 15, fontWeight: '600' },
  body: { padding: 20, gap: 16, paddingBottom: 40 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowReverse: { flexDirection: 'row-reverse' },
  textRight: { textAlign: 'right' },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700', lineHeight: 28, flexShrink: 1 },
  closeBtn: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  close: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700', lineHeight: 22 },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
  group: { gap: 8 },
  section: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', lineHeight: 20, marginTop: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: PlatinumTheme.colors.surface, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64, borderWidth: 1, borderColor: PlatinumTheme.colors.border, },
  itemText: { flex: 1, gap: 2 },
  itemTitle: { color: PlatinumTheme.colors.textStrong, fontSize: 15, fontWeight: '600', lineHeight: 21 },
  itemSub: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 17 },
  dim: { opacity: 0.5 },
  input: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 15, minHeight: 56, borderWidth: 1, borderColor: '#8FB8B0', borderRadius: 14, paddingHorizontal: 12 },
  msg: { backgroundColor: PlatinumTheme.colors.surface, borderRadius: 14, padding: 12, gap: 4, borderWidth: 1, borderColor: PlatinumTheme.colors.border, },
  msgText: { color: PlatinumTheme.colors.textStrong, fontSize: 14, lineHeight: 20 },
  note: { color: PlatinumTheme.colors.textSecondary, fontSize: 12, lineHeight: 18 },
  fine: { color: PlatinumTheme.colors.textSecondary, fontSize: 11, lineHeight: 16, opacity: 0.8 },
  na: { color: PlatinumTheme.colors.textMuted, fontSize: 13, fontWeight: '600', lineHeight: 18, maxWidth: 120 },
});
