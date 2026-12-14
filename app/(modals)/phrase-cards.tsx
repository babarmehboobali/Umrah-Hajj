import { ld } from '@/theme/lightAware';
import React, { useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { t, isRtlLanguage } from '@/i18n/translations';
import {
  PHRASE_CARDS,
  PHRASE_CATEGORIES,
  PhraseCategory,
  InterpolatedPhraseCard,
  filterPhraseCards,
} from '@/data/phraseCards';
import {
  speakPhraseText,
  stopPhraseSpeech,
  isTtsAvailable,
  PhraseSpeechLang,
} from '@/utils/phraseSpeech';

const CATEGORY_LABEL_KEYS: Record<PhraseCategory, string> = {
  emergency: 'phraseCatEmergency',
  police: 'phraseCatPolice',
  hospital: 'phraseCatHospital',
  taxi: 'phraseCatTaxi',
  hotel: 'phraseCatHotel',
  haram: 'phraseCatHaram',
  shopping: 'phraseCatShopping',
  courtesy: 'phraseCatCourtesy',
};

export default function PhraseCardsModal() {
  const language = useAppStore((s) => s.language);
  const profile = useAppStore((s) => s.profile);
  const quietMode = useAppStore((s) => s.quietMode);
  const group = useMeshStore((s) => s.group);
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const [selectedCategory, setSelectedCategory] = useState<PhraseCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [gateNumber, setGateNumber] = useState('79');
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [speechStatus, setSpeechStatus] = useState<string | null>(null);
  const [fullscreenCard, setFullscreenCard] = useState<InterpolatedPhraseCard | null>(null);

  const ttsReady = useMemo(() => isTtsAvailable(), []);

  useEffect(() => {
    return () => {
      void stopPhraseSpeech();
    };
  }, []);

  const profileContext = useMemo(
    () => ({
      displayName: profile.displayName,
      hotelName: group?.hotel.name,
      hotelAddressArabic: group?.hotel.addressArabic,
      roomNumber: group?.hotel.roomNumber,
      leaderPhone: group?.hotel.leaderPhone,
      emergencyPhone: profile.emergencyPhone,
      bloodType: profile.bloodType,
      medicalNotes: profile.medicalNotes,
      gateNumber,
    }),
    [profile, group, gateNumber],
  );

  const cards = useMemo(
    () =>
      filterPhraseCards(PHRASE_CARDS, {
        category: selectedCategory,
        query: searchQuery,
        profile: profileContext,
        missingHotelLabel: strings.phraseAddHotelPrompt,
        missingPhoneLabel: strings.phraseAddPhonePrompt,
      }),
    [selectedCategory, searchQuery, profileContext, strings.phraseAddHotelPrompt, strings.phraseAddPhonePrompt],
  );

  const handlePlay = async (card: InterpolatedPhraseCard, lang: PhraseSpeechLang, text: string) => {
    const token = `${card.id}:${lang}`;
    if (speakingId === token) {
      await stopPhraseSpeech();
      setSpeakingId(null);
      return;
    }

    const res = await speakPhraseText({
      text,
      language: lang,
      quietMode,
      onEnd: () => setSpeakingId((curr) => (curr === token ? null : curr)),
    });

    if (res.started) {
      setSpeechStatus(null);
      setSpeakingId(token);
      return;
    }

    setSpeakingId(null);
    if (res.reason === 'quiet_mode') {
      setSpeechStatus(strings.phraseQuietModeOn);
    } else {
      setSpeechStatus(strings.phraseTtsFallback);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <View style={[styles.headerBar, rtl && styles.rowReverse]}>
        <View style={styles.headerTextWrap}>
          <Text style={styles.title}>{strings.phraseTitle}</Text>
          <Text style={styles.subtitle}>{strings.phraseSubtitle}</Text>
        </View>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel={strings.done}
        >
          <Text style={styles.closeTxt}>{strings.done}</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.quickRow, rtl && styles.rowReverse]}>
        <TouchableOpacity
          style={styles.policeBannerBtn}
          onPress={() => router.push('/(modals)/show-to-police')}
          accessibilityRole="button"
          accessibilityLabel={strings.phraseShowPoliceBtn}
        >
          <Ionicons name="shield-checkmark" size={22} color="#FFFFFF" />
          <Text style={styles.policeBannerTxt}>{strings.phraseShowPoliceBtn}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.signGlossaryBtn}
          onPress={() => router.push('/(modals)/sign-ocr')}
          accessibilityRole="button"
          accessibilityLabel={strings.phraseSignGlossaryBtn}
        >
          <Ionicons name="book-outline" size={20} color={PlatinumTheme.colors.gold} />
          <Text style={styles.signGlossaryTxt}>{strings.phraseSignGlossaryBtn}</Text>
        </TouchableOpacity>
      </View>

      {quietMode ? (
        <View style={styles.noticeBanner} accessibilityLiveRegion="polite">
          <Ionicons name="volume-mute" size={18} color={PlatinumTheme.colors.elderlyYellow} />
          <Text style={styles.noticeTxt}>{strings.phraseQuietModeOn}</Text>
        </View>
      ) : !ttsReady || speechStatus ? (
        <View style={styles.noticeBanner} accessibilityLiveRegion="polite">
          <Ionicons name="information-circle" size={18} color={PlatinumTheme.colors.cyan} />
          <Text style={styles.noticeTxt}>{speechStatus ?? strings.phraseTtsFallback}</Text>
        </View>
      ) : null}

      <View style={styles.searchWrap}>
        <Ionicons name="search" size={20} color={PlatinumTheme.colors.textMuted} />
        <TextInput
          style={[styles.searchInput, rtl && styles.textRight]}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={strings.phraseSearchPlaceholder}
          placeholderTextColor={PlatinumTheme.colors.textMuted}
          accessibilityLabel={strings.phraseSearchPlaceholder}
        />
        {searchQuery.length > 0 ? (
          <TouchableOpacity
            onPress={() => setSearchQuery('')}
            style={styles.clearIconBtn}
            accessibilityRole="button"
            accessibilityLabel={strings.clearSearch}
          >
            <Ionicons name="close-circle" size={20} color={PlatinumTheme.colors.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
        style={styles.chipsScroll}
      >
        <TouchableOpacity
          style={[styles.chip, selectedCategory === 'all' && styles.chipActive]}
          onPress={() => setSelectedCategory('all')}
          accessibilityRole="button"
          accessibilityState={{ selected: selectedCategory === 'all' }}
        >
          <Text style={[styles.chipTxt, selectedCategory === 'all' && styles.chipTxtActive]}>
            {strings.phraseCatAll}
          </Text>
        </TouchableOpacity>

        {PHRASE_CATEGORIES.map((cat) => {
          const active = selectedCategory === cat;
          const label = (strings as unknown as Record<string, string>)[CATEGORY_LABEL_KEYS[cat]] ?? cat;
          return (
            <TouchableOpacity
              key={cat}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setSelectedCategory(cat)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.chipTxt, active && styles.chipTxtActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {(selectedCategory === 'haram' || selectedCategory === 'all') && (
        <View style={[styles.gateRow, rtl && styles.rowReverse]}>
          <Text style={styles.gateLabel}>{strings.phraseGateNumberLabel}</Text>
          <TextInput
            style={styles.gateInput}
            value={gateNumber}
            onChangeText={setGateNumber}
            keyboardType="number-pad"
            maxLength={4}
            accessibilityLabel={strings.phraseGateNumberLabel}
          />
        </View>
      )}

      <ScrollView contentContainerStyle={styles.listBody} keyboardShouldPersistTaps="handled">
        {cards.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTxt}>{strings.phraseNoResults}</Text>
          </View>
        ) : (
          cards.map((card) => {
            const arPlaying = speakingId === `${card.id}:ar-SA`;
            const enPlaying = speakingId === `${card.id}:en-US`;
            const urPlaying = speakingId === `${card.id}:ur-PK`;

            return (
              <View key={card.id} style={styles.card}>
                <Text style={styles.arText} selectable>
                  {card.resolvedAr}
                </Text>

                {card.transliteration ? (
                  <Text style={styles.translitText}>{card.transliteration}</Text>
                ) : null}

                <Text style={styles.enText} selectable>
                  {card.resolvedEn}
                </Text>

                <Text style={styles.urText} selectable>
                  {card.resolvedUr}
                </Text>

                {card.missingHotelPrompt || card.missingPhonePrompt ? (
                  <TouchableOpacity
                    style={styles.profilePromptBtn}
                    onPress={() => router.push('/(modals)/profile-setup')}
                    accessibilityRole="button"
                    accessibilityLabel={
                      card.missingHotelPrompt
                        ? strings.phraseAddHotelPrompt
                        : strings.phraseAddPhonePrompt
                    }
                  >
                    <Ionicons name="person-add-outline" size={18} color={PlatinumTheme.colors.inkOnGold} />
                    <Text style={styles.profilePromptTxt}>
                      {card.missingHotelPrompt
                        ? strings.phraseAddHotelPrompt
                        : strings.phraseAddPhonePrompt}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                <View style={styles.actionsWrap}>
                  <TouchableOpacity
                    style={[styles.playBtn, arPlaying && styles.playBtnActive]}
                    onPress={() => void handlePlay(card, 'ar-SA', card.resolvedAr)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: arPlaying }}
                    accessibilityLabel={strings.phrasePlayArabic}
                  >
                    <Ionicons
                      name={arPlaying ? 'stop-circle' : 'volume-high'}
                      size={20}
                      color={arPlaying ? '#0F1A16' : PlatinumTheme.colors.gold}
                    />
                    <Text style={[styles.playBtnTxt, arPlaying && styles.playBtnTxtActive]}>
                      {strings.phrasePlayArabic}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.playBtn, enPlaying && styles.playBtnActive]}
                    onPress={() => void handlePlay(card, 'en-US', card.resolvedEn)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: enPlaying }}
                    accessibilityLabel={strings.phrasePlayEnglish}
                  >
                    <Ionicons
                      name={enPlaying ? 'stop-circle' : 'volume-high'}
                      size={20}
                      color={enPlaying ? '#0F1A16' : '#FFFFFF'}
                    />
                    <Text style={[styles.playBtnTxt, enPlaying && styles.playBtnTxtActive]}>
                      {strings.phrasePlayEnglish}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.playBtn, urPlaying && styles.playBtnActive]}
                    onPress={() => void handlePlay(card, 'ur-PK', card.resolvedUr)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: urPlaying }}
                    accessibilityLabel={strings.phrasePlayUrdu}
                  >
                    <Ionicons
                      name={urPlaying ? 'stop-circle' : 'volume-high'}
                      size={20}
                      color={urPlaying ? '#0F1A16' : PlatinumTheme.colors.cyan}
                    />
                    <Text style={[styles.playBtnTxt, urPlaying && styles.playBtnTxtActive]}>
                      {strings.phrasePlayUrdu}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.showLargeBtn}
                    onPress={() => setFullscreenCard(card)}
                    accessibilityRole="button"
                    accessibilityLabel={strings.phraseShowLarge}
                  >
                    <Ionicons name="expand-outline" size={20} color={PlatinumTheme.colors.inkOnGold} />
                    <Text style={styles.showLargeTxt}>{strings.phraseShowLarge}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
      </KeyboardSafeView>

      <Modal
        visible={fullscreenCard !== null}
        animationType="fade"
        onRequestClose={() => setFullscreenCard(null)}
      >
        <SafeAreaView style={styles.fullSafe}>
          <View style={styles.fullTopBar}>
            <TouchableOpacity
              style={styles.fullCloseBtn}
              onPress={() => setFullscreenCard(null)}
              accessibilityRole="button"
              accessibilityLabel={strings.close}
            >
              <Ionicons name="close" size={28} color={PlatinumTheme.colors.surface} />
              <Text style={styles.fullCloseTxt}>{strings.close}</Text>
            </TouchableOpacity>
          </View>

          {fullscreenCard ? (
            <ScrollView contentContainerStyle={styles.fullContent}>
              <Text style={styles.fullAr} selectable>
                {fullscreenCard.resolvedAr}
              </Text>
              <View style={styles.fullDivider} />
              <Text style={styles.fullEn} selectable>
                {fullscreenCard.resolvedEn}
              </Text>
              <Text style={styles.fullUr} selectable>
                {fullscreenCard.resolvedUr}
              </Text>

              <TouchableOpacity
                style={styles.fullPlayBtn}
                onPress={() =>
                  void handlePlay(fullscreenCard, 'ar-SA', fullscreenCard.resolvedAr)
                }
                accessibilityRole="button"
                accessibilityLabel={strings.phrasePlayArabic}
              >
                <Ionicons name="volume-high" size={26} color="#FFFFFF" />
                <Text style={styles.fullPlayTxt}>{strings.phrasePlayArabic}</Text>
              </TouchableOpacity>
            </ScrollView>
          ) : null}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PlatinumTheme.colors.bg },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    gap: 12,
  },
  rowReverse: { flexDirection: 'row-reverse' },
  headerTextWrap: { flex: 1 },
  title: { color: PlatinumTheme.colors.textStrong, fontSize: 20, fontWeight: '700' },
  subtitle: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, marginTop: 2 },
  closeBtn: {
    minWidth: 56,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  closeTxt: { color: PlatinumTheme.colors.gold, fontSize: 15, fontWeight: '700' },
  quickRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 8,
  },
  policeBannerBtn: {
    flex: 1.3,
    minHeight: 52,
    backgroundColor: '#B91C1C',
    borderRadius: 14,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  policeBannerTxt: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', flexShrink: 1 },
  signGlossaryBtn: {
    flex: 1,
    minHeight: 52,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  signGlossaryTxt: { color: PlatinumTheme.colors.gold, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: ld('#13242E', '#E6EFF5'),
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  noticeTxt: { color: PlatinumTheme.colors.textPrimary, fontSize: 13, fontWeight: '600', flex: 1 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    gap: 8,
  },
  searchInput: { flex: 1, color: PlatinumTheme.colors.textStrong, fontSize: 16, paddingVertical: 8 },
  textRight: { textAlign: 'right' },
  clearIconBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  chipsScroll: { maxHeight: 56, marginBottom: 8 },
  chipsRow: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  chip: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  chipTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  chipTxtActive: { color: PlatinumTheme.colors.inkOnGold },
  gateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 10,
  },
  gateLabel: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700', flex: 1 },
  gateInput: {
    minWidth: 72,
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: ld('#0B1920', '#E4F0F6'),
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.gold,
    color: PlatinumTheme.colors.gold,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    paddingHorizontal: 10,
  },
  listBody: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  emptyBox: {
    padding: 24,
    borderRadius: 16,
    backgroundColor: PlatinumTheme.colors.surface,
    alignItems: 'center',
  },
  emptyTxt: { color: PlatinumTheme.colors.textSecondary, fontSize: 15, textAlign: 'center' },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 10,
  },
  arText: {
    color: PlatinumTheme.colors.textStrong,
    fontSize: 24,
    lineHeight: 36,
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  translitText: {
    color: PlatinumTheme.colors.gold,
    fontSize: 14,
    fontStyle: 'italic',
  },
  enText: {
    color: ld('#F1F5F9', '#28425D'),
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
  },
  urText: {
    color: PlatinumTheme.colors.elderlyYellow,
    fontSize: 19,
    lineHeight: 30,
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  profilePromptBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.elderlyYellow,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  profilePromptTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  actionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  playBtn: {
    minHeight: 48,
    minWidth: 112,
    flexGrow: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: ld('#0E2029', '#E4F0F6'),
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  playBtnActive: {
    backgroundColor: PlatinumTheme.colors.gold,
    borderColor: PlatinumTheme.colors.gold,
  },
  playBtnTxt: { color: PlatinumTheme.colors.textStrong, fontSize: 14, fontWeight: '700' },
  playBtnTxtActive: { color: PlatinumTheme.colors.inkOnGold },
  showLargeBtn: {
    minHeight: 48,
    minWidth: 120,
    flexGrow: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: PlatinumTheme.colors.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  showLargeTxt: { color: PlatinumTheme.colors.inkOnGold, fontSize: 14, fontWeight: '700' },
  fullSafe: { flex: 1, backgroundColor: '#FFFFFF' },
  fullTopBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  fullCloseBtn: {
    minHeight: 52,
    minWidth: 96,
    borderRadius: 14,
    backgroundColor: ld(PlatinumTheme.colors.textPrimary, '#F3F6F8'),
    borderWidth: 2,
    borderColor: PlatinumTheme.colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    gap: 6,
  },
  fullCloseTxt: { color: ld(PlatinumTheme.colors.surface, '#0B1920'), fontSize: 16, fontWeight: '700' },
  fullContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 20,
    gap: 20,
  },
  fullAr: {
    color: '#000000',
    fontSize: 38,
    lineHeight: 56,
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  fullDivider: { height: 2, backgroundColor: PlatinumTheme.colors.surface },
  fullEn: { color: ld(PlatinumTheme.colors.surface, '#0B1920'), fontSize: 24, lineHeight: 34, fontWeight: '700' },
  fullUr: {
    color: ld(PlatinumTheme.colors.surfaceElevated, '#1F2933'),
    fontSize: 26,
    lineHeight: 40,
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  fullPlayBtn: {
    minHeight: 56,
    borderRadius: 16,
    backgroundColor: '#065F46',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 8,
  },
  fullPlayTxt: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
});
