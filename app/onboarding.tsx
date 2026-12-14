import {QrEntry} from '@/features/qrConnect/QrEntry';
import { profileIdentity } from '@/engines/ProfileIdentity';
import { privateProfileText } from '@/features/profile/privateProfileText';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { Ionicons } from '@/components/ui/Icon';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { LanguagePicker } from '@/components/LanguagePicker';
import { HowMeshWorks } from '@/components/brand/HowMeshWorks';
import { v116T } from '@/i18n/v116';
import { KaabaMark } from '@/components/KaabaMark';
import { Avatar } from '@/components/chat/Avatar';
import { KeyboardSafeView, PrimaryButton, Screen, SecondaryButton } from '@/components/ui';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { MotionDuration, timedValue, useReducedMotionPref } from '@/theme/motion';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { ensureMeshRadio } from '@/engines/MeshSession';
import { detectLanguage, isRtlLanguage, t } from '@/i18n/translations';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import {
  buildOnboardingProfile,
  DEFAULT_ONBOARDING_PROFILE,
  NAME_MAX,
  type OnboardingProfileInput,
} from '@/features/profile/onboardingProfile';

type Step = 'welcome' | 'safety' | 'how' | 'perms' | 'profile' | 'ready';
const ORDER: Step[] = ['welcome', 'safety', 'how', 'perms', 'profile', 'ready'];
const C = PlatinumTheme.colors;

export default function OnboardingScreen() {
  const { language, setLanguage, acceptDisclaimer, setOnboardingComplete, updateProfile, profile, elderlyMode, toggleElderlyMode } =
    useAppStore();
  // An invite opened before setup is already waiting — the last step then just confirms it.
  const pendingGroup = useMeshStore((st) => st.group);

  useEffect(() => {
    if (language !== 'en') return;
    try {
      const guess = detectLanguage(getLocales().map((l) => l.languageTag));
      if (guess !== 'en') setLanguage(guess);
    } catch {
      /* keep English */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const s = t(language);
  const roam = v116T(language);
  const rtl = isRtlLanguage(language);
  const reduceMotion = useReducedMotionPref();
  const [step, setStep] = useState<Step>('welcome');
  const [form, setForm] = useState<OnboardingProfileInput>({
    ...DEFAULT_ONBOARDING_PROFILE,
    name: profile.displayName,
    phone: profile.phone ?? '',
    room: profile.place?.room ?? '',
  });
  const idx = ORDER.indexOf(step);

  const opacity = useSharedValue(1);
  const offsetY = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) {
      opacity.value = 1;
      offsetY.value = 0;
      return;
    }
    opacity.value = 0.25;
    offsetY.value = 10;
    opacity.value = timedValue(1, false, MotionDuration.normal);
    offsetY.value = timedValue(0, false, MotionDuration.normal);
  }, [step, reduceMotion, opacity, offsetY]);
  const animStyle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateY: offsetY.value }] }));

  const [creatingProfile,setCreatingProfile] = useState(false);
  const detailsText = privateProfileText(language);

  const createOfflineProfile = async () => {
    if (creatingProfile) return;
    setCreatingProfile(true);
    try {
      const identity = await profileIdentity.ensure();
      const initial = buildOnboardingProfile({name:form.name},profile,s.obDefaultName);
      updateProfile({displayName:initial.displayName,userId:identity.userId,ed25519PublicKeyHex:identity.publicKeyHex});
      setStep('ready');
    } catch {
      Alert.alert(detailsText.details,detailsText.failure);
    } finally {
      setCreatingProfile(false);
    }
  };

  const finish = (then?: '/(modals)/group-create' | '/(modals)/qr-pairing') => {
    setOnboardingComplete(true);
    // v11.4.2 (t296u): start the radio by default so this phone extends the mesh — on a saved invite group, or
    // relay-only with no group. Creating/joining a group (then) starts its own radio, so don't race it here.
    if (!then) void ensureMeshRadio();
    router.replace('/(tabs)/chat');
    if (then) router.push(then);
  };

  const next = () => {
    if (step === 'safety') acceptDisclaimer();
    if (step === 'profile') { void createOfflineProfile(); return; }
    if (step === 'ready') {
      finish();
      return;
    }
    setStep(ORDER[idx + 1]!);
  };





  const textAlign = rtl ? ('right' as const) : ('left' as const); // root is direction:ltr; JS mirrors
  const row = rtl ? styles.rowRtl : styles.row;
  const cta = step === 'profile' ? detailsText.create : step === 'safety' ? s.obAccept : step === 'ready' ? s.obFinish : step === 'how' ? roam.demoStart : s.obContinue;


  return (
    <Screen edges={['top', 'bottom']}>
      <View style={[styles.topBar, row]}>
        {idx > 0 ? (
          <Pressable onPress={() => setStep(ORDER[idx - 1]!)} style={styles.backBtn} accessibilityRole="button" accessibilityLabel={s.commonBack}>
            <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={C.textPrimary} />
          </Pressable>
        ) : (
          <View style={styles.backBtn} />
        )}
        <View style={[styles.progress, row]} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: ORDER.length, now: idx + 1 }}>
          {ORDER.map((st, i) => (
            <View key={st} style={[styles.seg, i <= idx && styles.segOn]} />
          ))}
        </View>
      </View>
      <KeyboardSafeView style={styles.flex} bottomInsetApplied>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <QrEntry/>
          <Animated.View style={[styles.stepWrap, animStyle]}>
            {step === 'welcome' ? (
              <>
                <KaabaMark size={40} />
                <Text style={[styles.display, { textAlign }]} maxFontSizeMultiplier={1.6}>{s.obWelcomeTitle}</Text>
                <Text style={[styles.lead, { textAlign }]} maxFontSizeMultiplier={1.7}>{s.obWelcomeBody}</Text>
                <Text style={[styles.label, { textAlign }]}>{s.settingsLanguage}</Text>
                <LanguagePicker value={language} onChange={setLanguage} />
              </>
            ) : null}

            {step === 'safety' ? (
              <>
                <Text style={[styles.display, { textAlign }]} maxFontSizeMultiplier={1.6}>{s.obSafetyTitle}</Text>
                <View style={[styles.note, rtl && styles.noteRtl]}>
                  <Text style={[styles.lead, { textAlign }]} maxFontSizeMultiplier={1.7}>{s.obSafetyBody}</Text>
                </View>
                <View style={[styles.disclosure, rtl && styles.noteRtl]}>
                  <Ionicons name="git-network-outline" size={18} color={C.emerald} />
                  <Text style={[styles.disclosureTxt, { textAlign }]} maxFontSizeMultiplier={1.6}>{s.obLinkedDisclosure}</Text>
                </View>
              </>
            ) : null}

            {step === 'how' ? (
              <>
                <Text style={[styles.display, { textAlign }]} maxFontSizeMultiplier={1.6}>{roam.demoTitle}</Text>
                <HowMeshWorks
                  steps={[roam.demoStep1, roam.demoStep2, roam.demoStep3, roam.demoStep4]}
                  nextLabel={roam.demoNext}
                  youLabel={roam.demoYou}
                  friendLabel={roam.demoFriend}
                />
                <Text style={[styles.hint, { textAlign }]} maxFontSizeMultiplier={1.6}>{roam.demoWhyPerms}</Text>
              </>
            ) : null}

            {step === 'perms' ? (
              <>
                <Text style={[styles.display, { textAlign }]} maxFontSizeMultiplier={1.6}>{s.obPermsTitle}</Text>
                <Text style={[styles.lead, { textAlign }]} maxFontSizeMultiplier={1.7}>{s.obPermsBody}</Text>
              </>
            ) : null}

            {step === 'profile' ? (
              <View>
                <Text style={{color:C.textPrimary,fontSize:22,fontWeight:'700'}}>{detailsText.create}</Text>
                <TextInput value={form.name} onChangeText={name=>setForm(current=>({...current,name}))}
                  accessibilityLabel={s.obNameTitle} placeholder={s.obNamePlaceholder} maxLength={NAME_MAX}
                  placeholderTextColor={C.textMuted} testID="offline-profile-name"
                  style={{color:C.textPrimary,padding:14,borderWidth:1,borderColor:C.border,borderRadius:10,
                    marginVertical:14,textAlign:rtl ? 'right' : 'left'}} />
              </View>
            ) : null}

            {step === 'ready' && pendingGroup ? (
              <>
                <Avatar memberId={profile.memberId} name={profile.displayName || s.obDefaultName} size={64} />
                <Text style={[styles.display, { textAlign }]} maxFontSizeMultiplier={1.6}>{s.obGroupTipTitle}</Text>
                <Text style={[styles.lead, { textAlign }]} maxFontSizeMultiplier={1.7}>
                  {s.inviteSavedBody.replace('{groupName}', pendingGroup.groupName)}
                </Text>
              </>
            ) : null}

            {step === 'ready' && !pendingGroup ? (
              <>
                <Text style={[styles.display, { textAlign }]} maxFontSizeMultiplier={1.6}>{s.obSetupGroupTitle}</Text>
                <Text style={[styles.lead, { textAlign }]} maxFontSizeMultiplier={1.7}>{s.obSetupGroupBody}</Text>
                <Text style={[styles.hint, { textAlign }]} maxFontSizeMultiplier={1.6}>{s.obSkipNote}</Text>
                {(
                  [
                    { key: 'create', icon: 'people-outline', title: s.createGroup, sub: s.obCreateGroupSub, to: '/(modals)/group-create' },
                    { key: 'join', icon: 'qr-code-outline', title: s.obJoinGroupCta, sub: s.obJoinGroupSub, to: '/(modals)/qr-pairing' },
                  ] as const
                ).map((o) => (
                  <Pressable
                    key={o.key}
                    style={({ pressed }) => [styles.choice, row, pressed && styles.choicePressed]}
                    onPress={() => finish(o.to)}
                    accessibilityRole="button"
                    accessibilityLabel={`${o.title}. ${o.sub}`}
                  >
                    <View style={styles.choiceIcon}>
                      <Ionicons name={o.icon} size={22} color={C.gold} />
                    </View>
                    <View style={styles.flex}>
                      <Text style={[styles.choiceTitle, { textAlign }]} maxFontSizeMultiplier={1.6}>{o.title}</Text>
                      <Text style={[styles.hint, { textAlign }]} maxFontSizeMultiplier={1.6}>{o.sub}</Text>
                    </View>
                    <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={C.textMuted} />
                  </Pressable>
                ))}
              </>
            ) : null}
          </Animated.View>
        </ScrollView>

        <View style={styles.footer}>
          {step === 'ready' && !pendingGroup ? (
            <SecondaryButton label={s.obSkipGroup} onPress={() => finish()} />
          ) : (
            <PrimaryButton label={cta} onPress={next} />
          )}
        </View>
      </KeyboardSafeView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row' },
  rowRtl: { flexDirection: 'row-reverse' },
  topBar: { alignItems: 'center', paddingHorizontal: 8, paddingTop: 4, gap: 8 },
  backBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  progress: { flex: 1, gap: 6, paddingEnd: 16 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: C.border },
  segOn: { backgroundColor: C.gold },
  body: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 16, flexGrow: 1 },
  stepWrap: { gap: 14 },
  display: { ...PlatinumTheme.typography.display, color: C.textPrimary, marginTop: 8 },
  lead: { ...PlatinumTheme.typography.bodyLarge, fontWeight: '400', color: C.textSecondary },
  body2: { ...PlatinumTheme.typography.body, color: C.textSecondary },
  label: { ...PlatinumTheme.typography.caption, color: C.textMuted, marginTop: 10, textTransform: 'none' },
  hint: { ...PlatinumTheme.typography.caption, color: C.textMuted },
  disclosure: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 14, padding: 12, borderRadius: 14, backgroundColor: C.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  disclosureTxt: { flex: 1, color: C.textSecondary, fontSize: 13, lineHeight: 19 },
  note: { borderStartWidth: 3, borderStartColor: C.amber, paddingStart: 14, paddingVertical: 4 },
  noteRtl: {},
  photoRow: { alignItems: 'center', gap: 16, marginTop: 4 },
  largeTextCard: { alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, backgroundColor: C.surface, marginTop: 4, borderWidth: 1, borderColor: C.border, },
  largeTextAa: { color: C.gold, fontSize: 22, fontWeight: '700', width: 32, textAlign: 'center' },
  choice: { alignItems: 'center', gap: 14, minHeight: 72, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, },
  choicePressed: { opacity: 0.85 },
  choiceIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: X.primarySoft },
  choiceTitle: { color: C.textPrimary, fontSize: 17, fontWeight: '600', lineHeight: 22 },
  photoBtns: { flex: 1, gap: 6 },
  chipRow: { flexWrap: 'wrap', gap: 8 },
  ghostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: C.border,
  },
  ghostTxt: { color: C.textPrimary, fontSize: 15, fontWeight: '500' },
  input: {
    backgroundColor: C.surface,
    color: C.textPrimary,
    borderRadius: PlatinumTheme.radius.md,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 14,
    minHeight: 52,
    ...PlatinumTheme.typography.body,
  },
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
  },
  roleChipOn: { backgroundColor: C.gold, borderColor: C.gold },
  roleTxt: { color: C.textSecondary, fontSize: 15, fontWeight: '500' },
  roleTxtOn: { color: C.inkOnGold, fontWeight: '600' },
  switchRow: { alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48, marginTop: 6 },
  switchTxt: { flex: 1, color: C.textPrimary, fontSize: 16 },
  footer: { paddingHorizontal: 24, paddingBottom: 16, paddingTop: 8, gap: 8 },
});
