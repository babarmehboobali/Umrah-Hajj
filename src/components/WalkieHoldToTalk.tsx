import { ld } from '@/theme/lightAware';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { pttController, type PttStateSnapshot } from '@/engines/PttController';
import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';
import { t, isRtlLanguage } from '@/i18n/translations';
import { LiveTalkerBanner } from '@/components/LiveTalkerBanner';

export interface WalkieHoldToTalkProps {
  /** Optional DM peer ID; omit to broadcast to the active group channel. */
  targetPeerId?: string;
  /** Compact mode for Radar overlay vs full card for Group Walkie thread. */
  compact?: boolean;
}

export const WalkieHoldToTalk: React.FC<WalkieHoldToTalkProps> = ({
  targetPeerId,
  compact = false,
}) => {
  const { language, voiceEarpiece, setVoiceEarpiece, quietMode } = useAppStore();
  const strings = t(language);
  const rtl = isRtlLanguage(language);

  const [pttState, setPttState] = useState<PttStateSnapshot>(() => pttController.getState());

  useEffect(() => {
    return pttController.subscribe(setPttState);
  }, []);

  useEffect(() => {
    audioVoiceEngine.setEarpiece(Boolean(voiceEarpiece));
  }, [voiceEarpiece]);

  const handleToggleEarpiece = () => {
    const next = !voiceEarpiece;
    setVoiceEarpiece(next);
    audioVoiceEngine.setEarpiece(next);
    void Haptics.selectionAsync().catch(() => {});
  };

  const isTalking = pttState.isTalking;

  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      <View style={[styles.headerRow, rtl && styles.rowRtl]}>
        <View style={[styles.badgeRow, rtl && styles.rowRtl]}>
          <Ionicons
            name="radio"
            size={18}
            color={isTalking ? PlatinumTheme.colors.gold : PlatinumTheme.colors.cyan}
          />
          <Text style={styles.channelLabel}>
            {targetPeerId ? strings.walkieDirectChannel : strings.walkieGroupChannel}
          </Text>
        </View>

        <TouchableOpacity
          style={[
            styles.earpieceBtn,
            voiceEarpiece && styles.earpieceBtnActive,
            rtl && styles.rowRtl,
          ]}
          onPress={handleToggleEarpiece}
          accessibilityRole="switch"
          accessibilityState={{ checked: Boolean(voiceEarpiece) }}
          accessibilityLabel={
            voiceEarpiece ? strings.walkieEarpieceOn : strings.walkieLoudspeakerOn
          }
        >
          <Ionicons
            name={voiceEarpiece ? 'ear' : 'volume-high'}
            size={18}
            color={voiceEarpiece ? '#000' : PlatinumTheme.colors.textPrimary}
          />
          <Text style={[styles.earpieceTxt, voiceEarpiece && styles.earpieceTxtActive]}>
            {voiceEarpiece ? strings.walkieEarpieceOn : strings.walkieLoudspeakerOn}
          </Text>
        </TouchableOpacity>
      </View>

      {quietMode ? (
        <View style={[styles.quietBanner, rtl && styles.rowRtl]}>
          <Ionicons name="moon" size={16} color={PlatinumTheme.colors.gold} />
          <Text style={styles.quietTxt}>{strings.walkieQuietModeNotice}</Text>
        </View>
      ) : null}

      <LiveTalkerBanner talking={isTalking} />

      <Pressable
        style={({ pressed }) => [
          styles.pttButton,
          compact && styles.pttButtonCompact,
          (isTalking || pressed) && styles.pttButtonActive,
        ]}
        onPressIn={() => {
          void pttController.startPtt({ source: 'button', targetPeerId });
        }}
        onPressOut={() => {
          void pttController.stopPtt();
        }}
        accessibilityRole="button"
        accessibilityLabel={isTalking ? strings.speaking : strings.holdToTalk}
        accessibilityHint={strings.walkieHoldHint}
        accessibilityState={{ busy: isTalking }}
      >
        <View style={[styles.pttContent, rtl && styles.rowRtl]}>
          <View style={[styles.micCircle, isTalking && styles.micCircleActive]}>
            <Ionicons
              name={isTalking ? 'radio' : 'mic'}
              size={compact ? 28 : 34}
              color={isTalking ? '#000' : PlatinumTheme.colors.inkOnGold}
            />
          </View>
          <View style={styles.pttTextCol}>
            <Text style={[styles.pttTitle, isTalking && styles.pttTitleActive]}>
              {isTalking ? strings.walkieSpeakingGroup : strings.holdToTalk}
            </Text>
            <Text style={[styles.pttSubtitle, isTalking && styles.pttSubtitleActive]}>
              {isTalking ? strings.walkieReleaseToSend : strings.walkieOfflineReady}
            </Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderColor: PlatinumTheme.colors.border,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderRadius: 18,
    padding: 12,
    gap: 10,
  },
  containerCompact: {
    padding: 10,
    borderRadius: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  channelLabel: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  earpieceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: PlatinumTheme.colors.surfaceElevated ?? '#1D2E28',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  earpieceBtnActive: {
    backgroundColor: PlatinumTheme.colors.cyan,
    borderColor: PlatinumTheme.colors.cyan,
  },
  earpieceTxt: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  earpieceTxtActive: {
    color: '#000',
    fontWeight: '700',
  },
  quietBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(250, 204, 21, 0.12)',
    borderColor: 'rgba(250, 204, 21, 0.4)',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  quietTxt: {
    flex: 1,
    color: PlatinumTheme.colors.gold,
    fontSize: 12,
    fontWeight: '600',
  },
  pttButton: {
    minHeight: 74,
    borderRadius: 20,
    backgroundColor: PlatinumTheme.colors.emerald,
    borderWidth: 2,
    borderColor: PlatinumTheme.colors.emerald,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  pttButtonCompact: {
    minHeight: 66,
    paddingVertical: 10,
  },
  pttButtonActive: {
    backgroundColor: '#FACC15',
    borderColor: '#FEF08A',
  },
  pttContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  micCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micCircleActive: {
    backgroundColor: '#FFF',
  },
  pttTextCol: {
    flex: 1,
    gap: 2,
  },
  pttTitle: {
    color: PlatinumTheme.colors.inkOnGold,
    fontSize: 17,
    fontWeight: '700',
  },
  pttTitleActive: {
    color: '#000',
  },
  pttSubtitle: {
    color: PlatinumTheme.colors.inkOnGold,
    fontSize: 13,
    fontWeight: '700',
  },
  pttSubtitleActive: {
    color: ld(PlatinumTheme.colors.surfaceElevated, '#1F2933'),
  },
});
