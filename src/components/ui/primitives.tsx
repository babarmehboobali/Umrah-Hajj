import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/ui/Icon';
import { type IoniconName } from '@/theme/icons';
import { PType, usePlatinum } from '@/theme/usePlatinum';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';

export interface ScreenProps {
  children: React.ReactNode;
  scroll?: boolean;
  edges?: Edge[];
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
}
export function Screen({ children, scroll = false, edges = ['top', 'bottom'], style, contentContainerStyle }: ScreenProps) {
  const { c } = usePlatinum();
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.bg }, style]} edges={edges}>
      {scroll ? (
        <ScrollView style={styles.flex} contentContainerStyle={[styles.scrollContent, contentContainerStyle]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : <View style={[styles.flex, contentContainerStyle]}>{children}</View>}
    </SafeAreaView>
  );
}

export interface AppHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  rightSlot?: React.ReactNode;
}
export function AppHeader({ title, subtitle, onBack, backLabel, rightSlot }: AppHeaderProps) {
  const { c, row, align, rtl, minTap } = usePlatinum();
  const language = useAppStore((s) => s.language);
  return (
    <View style={[styles.header, { flexDirection: row, backgroundColor: c.surface, borderBottomColor: c.border }]}>
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={[styles.iconButton, { minWidth: minTap, minHeight: minTap }]} accessibilityRole="button" accessibilityLabel={backLabel ?? t(language).commonBack}>
          <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={c.textPrimary} />
        </TouchableOpacity>
      ) : null}
      <View style={styles.headerTitles}>
        <Text style={[onBack ? PType.h2 : PType.h1, { color: c.textPrimary, textAlign: align }]} accessibilityRole="header" allowFontScaling>{title}</Text>
        {subtitle ? <Text style={[PType.caption, { color: c.textSecondary, textAlign: align }]} allowFontScaling>{subtitle}</Text> : null}
      </View>
      {rightSlot ? <View style={styles.headerRight}>{rightSlot}</View> : null}
    </View>
  );
}

export interface SectionTitleProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}
export function SectionTitle({ title, actionLabel, onAction, style }: SectionTitleProps) {
  const { c, row, align, minTap } = usePlatinum();
  return (
    <View style={[styles.section, { flexDirection: row, minHeight: minTap }, style]}>
      <Text style={[PType.title, styles.shrink, { color: c.textPrimary, textAlign: align }]} accessibilityRole="header" allowFontScaling>{title}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity onPress={onAction} style={[styles.sectionAction, { minHeight: minTap }]} accessibilityRole="button" accessibilityLabel={actionLabel}>
          <Text style={[PType.caption, { color: c.gold, textAlign: 'center' }]} allowFontScaling>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export interface ButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: IoniconName;
  elderlyLarge?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}
function ActionButton({ label, onPress, disabled = false, loading = false, icon, elderlyLarge = false, accessibilityLabel, style, textStyle, secondary = false }: ButtonProps & { secondary?: boolean }) {
  const { c, x, row, minTap } = usePlatinum();
  const off = disabled || loading;
  const ink = off ? c.textMuted : secondary ? c.textPrimary : c.inkOnGold;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy: loading }}
      style={[styles.button, { flexDirection: row, minHeight: Math.max(minTap, elderlyLarge ? 60 : 52), backgroundColor: off || secondary ? c.surfaceElevated : c.gold, borderColor: secondary ? x.borderStrong : 'transparent' }, style]}
    >
      {loading ? <ActivityIndicator color={ink} /> : <>
        {icon ? <Ionicons name={icon} size={20} color={ink} /> : null}
        <Text style={[PType.title, styles.buttonText, { color: ink }, textStyle]} allowFontScaling>{label}</Text>
      </>}
    </TouchableOpacity>
  );
}
export function PrimaryButton(props: ButtonProps) { return <ActionButton {...props} />; }
export function SecondaryButton(props: ButtonProps) { return <ActionButton {...props} secondary />; }

export interface IconButtonProps {
  icon: IoniconName;
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
  color?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}
export function IconButton({ icon, accessibilityLabel, onPress, disabled = false, color, size = 22, style }: IconButtonProps) {
  const { c, x, minTap } = usePlatinum();
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled }} style={[styles.iconButton, { minWidth: minTap, minHeight: minTap, backgroundColor: x.primarySoft, opacity: disabled ? 0.5 : 1 }, style]}>
      <Ionicons name={icon} size={size} color={color ?? c.textPrimary} />
    </TouchableOpacity>
  );
}

export interface CardProps { children: React.ReactNode; highlighted?: boolean; style?: StyleProp<ViewStyle>; }
export function Card({ children, highlighted = false, style }: CardProps) {
  const { c, x } = usePlatinum();
  return <View style={[styles.card, { backgroundColor: c.surface, borderColor: highlighted ? c.gold : x.borderSubtle }, style]}>{children}</View>;
}

export interface EmptyStateProps { icon: IoniconName; message: string; ctaLabel: string; onCtaPress: () => void; style?: StyleProp<ViewStyle>; }
export function EmptyState({ icon, message, ctaLabel, onCtaPress, style }: EmptyStateProps) {
  const { c, x } = usePlatinum();
  return (
    <Card style={[styles.empty, style]}>
      <View style={[styles.emptyIcon, { backgroundColor: x.primarySoft }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Ionicons name={icon} size={30} color={c.gold} /></View>
      <Text style={[PType.body, { color: c.textSecondary, textAlign: 'center' }]} allowFontScaling>{message}</Text>
      <PrimaryButton label={ctaLabel} onPress={onCtaPress} style={styles.emptyAction} />
    </Card>
  );
}

export interface ListRowProps {
  title: string;
  subtitle?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  danger?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}
export function ListRow({ title, subtitle, leading, trailing, onPress, onLongPress, danger = false, accessibilityLabel, style }: ListRowProps) {
  const { c, x, row, align, minTap } = usePlatinum();
  const rowStyle: ViewStyle = { flexDirection: row, minHeight: Math.max(64, minTap), backgroundColor: danger ? c.dangerSoft : c.surface, borderColor: danger ? c.danger : x.borderSubtle };
  const content = <>
    {leading ? <View style={styles.rowSide}>{leading}</View> : null}
    <View style={styles.rowBody}>
      <Text style={[PType.title, { color: danger ? x.dangerText : c.textPrimary, textAlign: align }]} allowFontScaling>{title}</Text>
      {subtitle ? <Text style={[PType.caption, { color: c.textSecondary, textAlign: align }]} allowFontScaling>{subtitle}</Text> : null}
    </View>
    {trailing ? <View style={styles.rowSide}>{trailing}</View> : null}
  </>;
  if (!onPress) return <View style={[styles.row, rowStyle, style]}>{content}</View>;
  return <TouchableOpacity onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? [title, subtitle].filter(Boolean).join('. ')} style={[styles.row, rowStyle, style]}>{content}</TouchableOpacity>;
}

export type BadgeTone = 'gold' | 'emerald' | 'cyan' | 'amber' | 'danger' | 'neutral';
export interface BadgeProps { label: string; tone?: BadgeTone; style?: StyleProp<ViewStyle>; }
export function Badge({ label, tone = 'neutral', style }: BadgeProps) {
  const { c, x } = usePlatinum();
  const color = tone === 'gold' ? c.gold : tone === 'emerald' ? c.emerald : tone === 'cyan' ? c.cyan : tone === 'amber' ? c.warning : tone === 'danger' ? x.dangerText : c.textSecondary;
  const bg = tone === 'danger' ? c.dangerSoft : tone === 'emerald' ? c.emeraldSoft : c.surfaceElevated;
  return <View style={[styles.badge, { backgroundColor: bg }, style]}><Text style={[PType.caption, { color }]} allowFontScaling>{label}</Text></View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flex: 1, minWidth: 0 },
  scrollContent: { padding: 20, gap: 16, paddingBottom: 32 },
  header: { alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, minHeight: 72, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  headerTitles: { flex: 1, minWidth: 0, gap: 3 },
  headerRight: { justifyContent: 'center', flexShrink: 1 },
  section: { alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sectionAction: { justifyContent: 'center', paddingHorizontal: 8, maxWidth: '45%' },
  button: { alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, borderWidth: 1, paddingHorizontal: 18, paddingVertical: 12 },
  buttonText: { flexShrink: 1, textAlign: 'center' },
  iconButton: { borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 20, padding: 18, borderWidth: 1, gap: 14, overflow: 'hidden' },
  empty: { alignItems: 'center', paddingVertical: 28, gap: 16 },
  emptyIcon: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  emptyAction: { alignSelf: 'stretch', marginTop: 4 },
  row: { alignItems: 'center', borderWidth: 1, borderRadius: 18, padding: 16, gap: 12 },
  rowSide: { justifyContent: 'center', flexShrink: 0 },
  rowBody: { flex: 1, minWidth: 0, gap: 4 },
  badge: { minHeight: 28, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
