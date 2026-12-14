/**
 * ISL-OD-1: the on-screen review label for religious content. `kind="awaiting"` is the AWAITING RELIGIOUS REVIEW
 * banner; `kind="fiqh-hidden"` explains, in a public build, why the rulings of the schools are not shown;
 * `kind="hidden-until-reviewed"` is the public-build state for any other religious text awaiting review.
 * Text, not colour, carries the meaning; it scales with the system font and follows the reading direction.
 */
import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { isRtlLanguage } from '@/i18n/translations';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

export type ReviewNoticeKind = 'awaiting' | 'fiqh-hidden' | 'meaning-fallback' | 'hidden-until-reviewed';

function ReviewNoticeImpl({ kind, language }: { kind: ReviewNoticeKind; language: string }) {
  const s = pilgrimToolsStrings(language);
  const rtl = isRtlLanguage(language);
  const text =
    kind === 'fiqh-hidden'
      ? s.fiqhHiddenInRelease
      : kind === 'meaning-fallback'
        ? s.duaMeaningFallbackNote
        : kind === 'hidden-until-reviewed'
          ? s.contentHiddenUntilReviewed
          : s.reviewAwaitingBanner;
  return (
    <View style={[styles.box, rtl && styles.rowReverse]} accessible accessibilityRole="text" accessibilityLabel={text}>
      <Ionicons name="information-circle" size={18} color={PlatinumTheme.colors.amber} />
      <Text style={[styles.txt, { textAlign: rtl ? 'right' : 'left', writingDirection: rtl ? 'rtl' : 'ltr' }]} allowFontScaling>
        {text}
      </Text>
    </View>
  );
}

export const ReviewNotice = memo(ReviewNoticeImpl);

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.amber,
    borderRadius: 12,
    padding: 10,
    backgroundColor: PlatinumTheme.colors.surface,
  },
  rowReverse: { flexDirection: 'row-reverse' },
  txt: { flex: 1, color: PlatinumTheme.colors.textPrimary, fontSize: 13, lineHeight: 20 },
});
