import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking, Alert } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { extractOfflineUrls } from '@/mesh/ChatControl';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { t } from '@/i18n/translations';
import { useAppStore } from '@/store/useAppStore';
import { PlatinumExtras as X } from '@/theme/platinumTokens';

export interface LinkPreviewCardProps {
  text: string;
  mine: boolean;
}

function parseHost(rawUrl: string): string {
  const withoutProto = rawUrl.replace(/^https?:\/\//i, '');
  const slashIdx = withoutProto.indexOf('/');
  const host = slashIdx >= 0 ? withoutProto.slice(0, slashIdx) : withoutProto;
  return host.replace(/^www\./i, '') || rawUrl;
}

/**
 * Pure offline URL preview card: zero network requests, zero metadata scraping.
 * Parses URL locally via extractOfflineUrls and prompts user before external browser launch.
 */
export const LinkPreviewCard: React.FC<LinkPreviewCardProps> = ({ text, mine }) => {
  const firstUrl = useMemo(() => extractOfflineUrls(text)[0] ?? null, [text]);

  if (!firstUrl) return null;

  const host = firstUrl.host || parseHost(firstUrl.url);
  const normalizedUrl = firstUrl.url;

  const handleOpen = () => {
    const strings = t(useAppStore.getState().language);
    Alert.alert(
      strings.i18nOpenLinkTitle,
      `${normalizedUrl}\n\n${strings.i18nLinkNeedsNet}`,
      [
        { text: strings.cancel, style: 'cancel' },
        {
          text: strings.i18nOpen,
          onPress: () => {
            void Linking.openURL(normalizedUrl).catch(() => {
              Alert.alert(strings.i18nLinkFailTitle, strings.i18nLinkFailBody);
            });
          },
        },
      ]
    );
  };

  return (
    <TouchableOpacity
      onPress={handleOpen}
      style={[styles.card, mine ? styles.cardMine : styles.cardPeer]}
      accessibilityRole="link"
      accessibilityLabel={`Link to ${host}. Tap to open, requires internet.`}
    >
      <View style={styles.iconBox}>
        <Ionicons name="globe-outline" size={20} color={PlatinumTheme.colors.cyan} />
      </View>
      <View style={styles.body}>
        <Text style={styles.host} numberOfLines={1} allowFontScaling>
          {host}
        </Text>
        <Text style={styles.url} numberOfLines={1} allowFontScaling>
          {firstUrl.raw}
        </Text>
        <View style={styles.hintRow}>
          <Ionicons name="wifi-outline" size={11} color={PlatinumTheme.colors.gold} />
          <Text style={styles.hint} allowFontScaling>
            Tap to open (requires internet)
          </Text>
        </View>
      </View>
      <Ionicons name="open-outline" size={16} color={PlatinumTheme.colors.textMuted} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
    padding: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  cardMine: {
    backgroundColor: X.surfaceInput,
    borderColor: X.borderStrong,
  },
  cardPeer: {
    backgroundColor: PlatinumTheme.colors.bg,
    borderColor: PlatinumTheme.colors.border,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: X.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    gap: 2,
  },
  host: {
    color: PlatinumTheme.colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  url: {
    color: PlatinumTheme.colors.textMuted,
    fontSize: 11,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  hint: {
    color: PlatinumTheme.colors.gold,
    fontSize: 11,
    fontWeight: '700',
  },
});
