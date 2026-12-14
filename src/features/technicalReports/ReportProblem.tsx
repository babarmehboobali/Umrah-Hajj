import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Image, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Network from 'expo-network';
import { readPersistedProfilePublicKey } from '@/engines/ProfileIdentity';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { readReport, reportCategories, reportConnectivity, reportWire, submissionDigest, type ReportCategory, type ReportDiagnostics, type ReportScreenshot } from './contract';
import { connectSpinQaAccount, manualReportsEnabled, sendTechnicalReportNow, spinQaEnabled, spinQaRegistrationStage, subscribeSupport, support, wakeTechnicalReports } from './runtime';
import { reportApp } from './app';
import { pickReportScreenshot } from './pickScreenshot';
import { maxReportAttempts, reportForEditor } from './service';

type Snapshot = Awaited<ReturnType<typeof support.view>>;
const categories: Record<ReportCategory,string> = {
  registration:'Registration', connections:'Connection', messaging:'Messaging',
  attachments:'Media', calls:'Calls', other:'Other', nearby:'Bluetooth / Nearby',
  relay:'Relay', voice:'Voice', sos:'SOS', battery:'Battery', crash:'Crash',
};
const names = { offline:'Offline profile', pending:'Registration pending', registered:spinQaEnabled ? 'Registered with test server' : 'Registered' };
const newId = () => Crypto.randomUUID().replace(/-/g,'').toLowerCase();

export function AccountStatusLabel() {
  const [status,setStatus] = useState('Checking account status');
  useFocusEffect(useCallback(() => {
    let live = true;
    const refresh = () => void (async () => {
      const key = await readPersistedProfilePublicKey();
      const next = key ? names[await support.accountStatus(key)] : 'No local profile';
      if (live) setStatus(next);
    })().catch(() => { if (live) setStatus('Account status unavailable'); });
    refresh();
    const stop = subscribeSupport(refresh);
    return () => { live = false; stop(); };
  },[]));
  return <Text accessibilityLiveRegion="polite" style={styles.account}>Account status · {status}</Text>;
}

function Button({ label, disabled = false, onPress }: {label:string; disabled?:boolean; onPress:() => void}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={[styles.button,disabled && styles.disabled]}><Text style={styles.buttonLabel}>{label}</Text></Pressable>;
}

export default function ReportProblem() {
  const [profile,setProfile] = useState<string | null>(null);
  const [snapshot,setSnapshot] = useState<Snapshot | null>(null);
  const [category,setCategory] = useState<ReportCategory>('other');
  const [description,setDescription] = useState('');
  const [diagnostics,setDiagnostics] = useState<ReportDiagnostics | undefined>();
  const [screenshot,setScreenshot] = useState<ReportScreenshot | undefined>();
  const [id,setId] = useState(newId);
  const [preview,setPreview] = useState<string | null>(null);
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [storageFailed,setStorageFailed] = useState(false);

  const hydrate = useCallback((value: Snapshot | null) => {
    setSnapshot(value);
    const saved = value?.report;
    const payload = saved ? readReport(saved.wire) : null;
    if (saved && payload) {
      setCategory(payload.category);
      setDescription(payload.description ?? '');
      setDiagnostics(payload.diagnostics);
      setScreenshot(payload.screenshot);
      setId(payload.report_id);
      setPreview(saved.wire);
    } else {
      setCategory('other');
      setDescription('');
      setDiagnostics(undefined);
      setScreenshot(undefined);
      setId(newId());
      setPreview(null);
    }
  },[]);

  useEffect(() => {
    if (!manualReportsEnabled) return;
    let live = true;
    let loaded: string | null | undefined;
    let refreshId = 0;
    const refresh = () => {
      const refreshToken = ++refreshId;
      void (async () => {
        const key = await readPersistedProfilePublicKey();
        if (!live || refreshToken !== refreshId) return;
        if (key !== loaded) {
          loaded = key;
          setProfile(key);
          setStorageFailed(false);
          hydrate(null);
          setNotice('');
          const current = key ? await support.view(key) : null;
          if (live && refreshToken === refreshId) hydrate(current);
        } else if (key) {
          const current = await support.view(key);
          if (live && refreshToken === refreshId) setSnapshot(current);
        }
      })().catch(() => {
        if (live && refreshToken === refreshId) {
          setSnapshot(null);
          setStorageFailed(true);
          if (loaded === undefined) { setProfile(null); hydrate(null); }
        }
      });
    };
    refresh();
    const stop = subscribeSupport(refresh);
    const foreground = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { live = false; stop(); foreground.remove(); };
  },[hydrate]);

  const record = reportForEditor(snapshot?.report,id);
  const fixed = record?.phase === 'pending' || record?.phase === 'received' || record?.phase === 'cancelled' || record?.phase === 'deleted';
  const build = Constants.expoConfig?.version;
  const editable = !busy && !fixed;
  const actionsEnabled = !busy && !!preview;
  const localOnly = !snapshot?.available;
  const reportPreview = preview ? readReport(preview) : null;
  const previewScreenshot = reportPreview?.screenshot;
  const previewText = previewScreenshot ? JSON.stringify({ ...reportPreview,
    screenshot:{ mime:previewScreenshot.mime, base64Length:previewScreenshot.data.length },
  }) : preview;

  function prepare(): void {
    const note = description.trim();
    const wire = reportWire({
      schema_version:1, report_id:id, app:reportApp, build:build ?? 'unknown',
      platform:Platform.OS, category, ...(note ? {description:note} : {}), ...(diagnostics ? {diagnostics} : {}), ...(screenshot ? {screenshot} : {}),
    });
    setPreview(wire);
    setNotice(wire ? 'Review these exact fields before choosing an action.' : 'Use a short plain-text description under 600 bytes.');
  }

  async function act(action: 'save' | 'now' | 'connected' | 'cancel' | 'export'): Promise<void> {
    if (!preview || busy) return;
    setBusy(true);
    setNotice('');
    try {
      if (await readPersistedProfilePublicKey() !== profile) {
        setPreview(null);
        setNotice('The profile changed. Prepare a new report.');
        return;
      }
      if (action === 'export') {
        if (previewScreenshot) return;
        await Share.share({message:preview});
        setNotice('Export opened. SmartPath has no receipt for this report.');
        return;
      }
      if (!profile) return;
      if (action === 'save') {
        await support.saveDraft(profile,preview);
        setNotice('Draft saved on this device.');
      } else if (action === 'cancel') {
        await support.cancel(profile,preview);
        wakeTechnicalReports();
      } else {
        await support.authorize(profile,preview,action);
        if (action === 'now') sendTechnicalReportNow(profile);
        else wakeTechnicalReports();
      }
      if (await readPersistedProfilePublicKey() === profile) setSnapshot(await support.view(profile));
    } catch {
      setNotice('The report action could not be completed. Your preview is still available.');
    } finally {
      setBusy(false);
    }
  }

  function confirmDeletion(): void {
    if (!record || record.phase !== 'received' || !profile || localOnly || busy) return;
    Alert.alert('Delete report?', 'Support will remove this report and its screenshot from active storage. Retained backups may expire later.', [
      {text:'Keep report',style:'cancel'},
      {text:'Delete report',style:'destructive',onPress:() => void (async () => {
        setBusy(true);
        try {
          const deleted = await support.deleteReceived(profile,record.wire);
          if (await readPersistedProfilePublicKey() !== profile) return;
          if (deleted) {
            setPreview(null);
            setScreenshot(undefined);
            setDiagnostics(undefined);
            setDescription('');
            setSnapshot(await support.view(profile));
            setNotice('Support confirmed deletion from active storage.');
          } else {
            setNotice('Deletion was not confirmed. Retry on a permitted connection.');
          }
        } catch {
          setNotice('Deletion was not confirmed. You can retry.');
        } finally {
          setBusy(false);
        }
      })()},
    ]);
  }

  async function selectScreenshot(): Promise<void> {
    if (!editable) return;
    setBusy(true);
    try {
      const selected = await pickReportScreenshot();
      if (!selected || await readPersistedProfilePublicKey() !== profile) return;
      setScreenshot(selected);
      setPreview(null);
      setNotice('Review the screenshot before submitting. Remove it if anything private is visible.');
    } catch {
      setNotice('This screenshot could not be safely prepared. Choose a smaller still image or send without it.');
    } finally {
      setBusy(false);
    }
  }

  async function collectDiagnostics(): Promise<void> {
    if (!editable || diagnostics) return;
    setBusy(true);
    try {
      const state = await Network.getNetworkStateAsync();
      if (await readPersistedProfilePublicKey() !== profile) return;
      setDiagnostics(reportConnectivity(state.isConnected,state.isInternetReachable));
      setPreview(null);
      setNotice('Connectivity added. Preview the report to review it.');
    } catch {
      setNotice('Connectivity could not be checked. You can report without it.');
    } finally {
      setBusy(false);
    }
  }

  async function connect(): Promise<void> {
    if (!profile || busy || !spinQaEnabled) return;
    setBusy(true);
    setNotice('');
    try {
      await connectSpinQaAccount(profile);
      setNotice('Test account connected.');
    } catch {
      const stage = spinQaRegistrationStage();
      setNotice(stage ? 'Test registration paused · ' + stage : 'Test registration is waiting for confirmation.');
    } finally {
      setBusy(false);
    }
  }

  if (!manualReportsEnabled) return null;
  return <SafeAreaView style={styles.safe}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>Report a problem</Text>
        <Button label="Done" disabled={busy} onPress={() => router.back()} />
      </View>
      <Text style={styles.text}>Automatic diagnostics are off. This form sends only the preview you approve.</Text>
      <Text style={styles.text}>Leave out chats, personal documents, recovery codes, passwords, tokens and logs. Screenshots can show private information.</Text>
      {localOnly ? <Text style={styles.text}>Online submission is unavailable for this profile. You can save a local draft or export the preview yourself.</Text> :
        <Text style={styles.text}>Sending uses permitted Wi-Fi or Ethernet while SmartPath is open. Emergency traffic takes priority.</Text>}
      {spinQaEnabled && localOnly && <View style={styles.preview}>
        <Text style={styles.text}>Use a synthetic profile. Connecting sends its public key, a device public key and account sync and privacy consent to the isolated test server.</Text>
        <Button label="Connect test account" disabled={!profile || busy || storageFailed} onPress={() => void connect()} />
      </View>}
      <Text accessibilityLiveRegion="polite" style={styles.text}>{storageFailed ? 'Encrypted draft storage is unavailable. You can still export your preview.' : ''}</Text>
      <Text accessibilityRole="header" style={styles.label}>Category</Text>
      <View accessibilityRole="radiogroup" style={styles.categories}>
        {reportCategories.map(option => <Pressable key={option} accessibilityRole="radio" disabled={!editable}
          accessibilityState={{checked:category === option,disabled:!editable}}
          style={[styles.button,category === option && styles.selected]}
          onPress={() => { setCategory(option); setPreview(null); }}>
          <Text style={styles.buttonLabel}>{categories[option]}</Text>
        </Pressable>)}
      </View>
      <Text style={styles.label}>Description (optional)</Text>
      <TextInput accessibilityLabel="Description (optional)" style={styles.input} multiline editable={editable}
        maxLength={600} value={description} onChangeText={value => { setDescription(value); setPreview(null); }} />
      <Button label={diagnostics ? 'Remove connectivity diagnostic' : 'Add connectivity diagnostic'}
        disabled={!editable} onPress={() => {
          if (!diagnostics) { void collectDiagnostics(); return; }
          setDiagnostics(undefined);
          setPreview(null);
        }} />
      {!screenshot && <Button label="Choose screenshot" disabled={!editable} onPress={() => void selectScreenshot()} />}
      {screenshot && editable && <Button label="Remove screenshot" onPress={() => {
        setScreenshot(undefined);
        setPreview(null);
      }} />}
      {!preview && screenshot && <Image accessibilityLabel="Selected screenshot" resizeMode="contain"
        style={styles.screenshot} source={{uri:'data:image/png;base64,'+screenshot.data}} />}
      <Button label="Preview report" disabled={!editable} onPress={prepare} />
      {preview && <View style={styles.preview}>
        <Text accessibilityRole="header" style={styles.label}>Exact submission preview</Text>
        <Text selectable testID="technical-report-preview" style={styles.text}>{previewText}</Text>
        {previewScreenshot && <>
          <Image accessibilityLabel="Screenshot that will be submitted" resizeMode="contain"
            style={styles.screenshot} source={{uri:'data:image/png;base64,'+previewScreenshot.data}} />
          <Text selectable style={styles.text}>Submission SHA-256 · {submissionDigest(preview)}</Text>
          <Text style={styles.text}>The screenshot will be sent with this report if you choose Send now or Send when connected.</Text>
        </>}
      </View>}
      <Text accessibilityLiveRegion="polite" style={styles.text}>{notice}</Text>
      {record && <Text selectable style={styles.text}>Report reference · {id}</Text>}
      {record?.phase === 'draft' && <Text accessibilityLiveRegion="polite" style={styles.label}>Draft</Text>}
      {record?.phase === 'deleted' && <Text accessibilityLiveRegion="polite" style={styles.label}>Deleted by SmartPath support</Text>}
      {record?.phase === 'received' && <Text accessibilityLiveRegion="polite" style={styles.label}>Received by SmartPath support</Text>}
      {record?.phase === 'pending' && <Text accessibilityLiveRegion="polite" style={styles.text}>
        {record.mode === 'connected' ? (record.attempts >= maxReportAttempts
          ? 'Failed to confirm receipt. Use Send now to retry this exact report.'
          : 'Queued for a permitted connection. Waiting for a receipt.') : 'Waiting for a receipt. Use Send now to retry this exact report.'}
      </Text>}
      {record?.phase === 'cancelled' && <Text accessibilityLiveRegion="polite" style={styles.text}>
        {record.attempted ? 'Cancelled on this device. Support may already have received the request.' : 'Cancelled before sending.'}
      </Text>}
      <View style={styles.categories}>
        <Button label="Save draft" disabled={!actionsEnabled || fixed || !profile || storageFailed} onPress={() => void act('save')} />
        <Button label="Send now" disabled={!actionsEnabled || localOnly || record?.phase === 'received' || record?.phase === 'cancelled' || record?.phase === 'deleted'} onPress={() => void act('now')} />
        <Button label="Send when connected" disabled={!actionsEnabled || localOnly || fixed} onPress={() => void act('connected')} />
        {previewScreenshot && localOnly && <Text style={styles.text}>Remove the screenshot before exporting as text.</Text>}
        <Button label="Export preview" disabled={!actionsEnabled || !!previewScreenshot} onPress={() => void act('export')} />
        {record?.phase === 'pending' && <Button label="Cancel sending" disabled={!actionsEnabled} onPress={() => void act('cancel')} />}
        {record?.phase === 'received' && <Button label="Request report deletion" disabled={localOnly || busy} onPress={confirmDeletion} />}
        {(record?.phase === 'cancelled' || record?.phase === 'received' || record?.phase === 'deleted') && <Button label="New report" onPress={() => {
          setId(newId()); setDescription(''); setDiagnostics(undefined); setScreenshot(undefined); setCategory('other'); setPreview(null); setNotice('');
        }} />}
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const colors = PlatinumTheme.colors;
const styles = StyleSheet.create({
  safe:{flex:1,backgroundColor:colors.bg},
  content:{padding:20,gap:12},
  header:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:12},
  title:{fontSize:22,fontWeight:'700',color:colors.text,flexShrink:1},
  text:{fontSize:15,color:colors.text,lineHeight:21},
  label:{fontSize:16,fontWeight:'600',color:colors.text},
  account:{paddingHorizontal:16,paddingVertical:8,color:colors.textSecondary,fontSize:15},
  categories:{flexDirection:'row',flexWrap:'wrap',gap:8},
  button:{paddingHorizontal:12,paddingVertical:10,minHeight:44,justifyContent:'center',borderWidth:1,borderColor:colors.textSecondary,borderRadius:8,alignSelf:'flex-start'},
  buttonLabel:{color:colors.text,fontSize:15},
  selected:{borderColor:colors.cyan,borderWidth:2},
  disabled:{opacity:0.45},
  input:{minHeight:84,borderColor:colors.textSecondary,borderWidth:1,borderRadius:8,color:colors.text,padding:10,textAlignVertical:'top'},
  screenshot:{width:'100%', height:240},
  preview:{padding:12,borderColor:colors.textSecondary,borderWidth:1,borderRadius:8,gap:8},
});
