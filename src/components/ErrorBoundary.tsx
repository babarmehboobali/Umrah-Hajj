import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useAppStore } from '@/store/useAppStore';
import { t, isRtlLanguage } from '@/i18n/translations';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error?.message ?? '' };
  }

  componentDidCatch(_error: Error) {}

  render() {
    if (this.state.hasError) {
      const language = useAppStore.getState().language;
      const tr = t(language);
      const rtl = isRtlLanguage(language);
      const textAlignStyle = { textAlign: rtl ? ('right' as const) : ('left' as const) };
      const displayError = this.state.errorMessage || tr.unexpectedScreenError;

      return (
        <SafeAreaView style={styles.root}>
          <View style={styles.card}>
            <Text allowFontScaling style={[styles.title, textAlignStyle]}>
              {tr.errorBoundaryTitle}
            </Text>
            <Text allowFontScaling style={[styles.sub, textAlignStyle]}>
              {tr.errorBoundarySubtitle}
            </Text>
            <Text allowFontScaling style={[styles.err, textAlignStyle]}>
              {displayError}
            </Text>
            <TouchableOpacity
              style={styles.btn}
              onPress={() => this.setState({ hasError: false, errorMessage: '' })}
              accessibilityRole="button"
              accessibilityLabel={tr.reloadOfflineRadarBtn}
            >
              <Text allowFontScaling style={styles.btnTxt}>
                {tr.reloadOfflineRadarBtn}
              </Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: PlatinumTheme.colors.bg, justifyContent: 'center', padding: 20 },
  card: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
    gap: 12,
  },
  title: { color: PlatinumTheme.colors.gold, fontSize: 19, lineHeight: 25, fontWeight: '700' },
  sub: { color: PlatinumTheme.colors.textSecondary, fontSize: 13, lineHeight: 19 },
  err: { color: PlatinumTheme.colors.danger, fontSize: 11, lineHeight: 16, fontFamily: 'monospace' },
  btn: {
    minHeight: 48,
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTxt: { color: '#052E16', fontWeight: '700', fontSize: 14, lineHeight: 19, textAlign: 'center' },
});
