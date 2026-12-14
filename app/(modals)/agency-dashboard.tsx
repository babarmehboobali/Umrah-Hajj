import { ld } from '@/theme/lightAware';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  ListRenderItem,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardSafeView } from '@/components/ui';
import { Ionicons } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { openThread } from '@/navigation/openThread';
import { useSacredScreen } from '@/hooks/useSacredScreen';
import { useMeshStore } from '@/store/useMeshStore';
import type { ProximityZone, RadarPeer } from '@/types';

type MemberRole = RadarPeer['role'];
import { useAppStore } from '@/store/useAppStore';
import { useRitualStore } from '@/store/useRitualStore';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { Avatar } from '@/components/chat/Avatar';
import { groupDmThreadId } from '@/mesh/ChatModel';
import { accessibleLineHeight, minTap } from '@/theme/scale';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { isRtlLanguage, t } from '@/i18n/translations';
import {
  buildRosterSummary,
  countRoster,
  filterRosterPeers,
  formatHurId,
  sortRosterPeers,
} from '@/engines/AgencyRoster';

type ZoneFilter = 'all' | ProximityZone;
type RoleFilter = 'all' | MemberRole;

export default function AgencyDashboardModal(): React.JSX.Element {
  useSacredScreen();

  const language = useAppStore((s) => s.language);
  const tr = t(language);
  const rtl = isRtlLanguage(language);

  const peers = useMeshStore((s) => s.peers);
  const group = useMeshStore((s) => s.group);
  const renamePeer = useMeshStore((s) => s.renamePeer);
  const removePeer = useMeshStore((s) => s.removePeer);

  const phase = useRitualStore((s) => s.phase);
  const tawafLap = useRitualStore((s) => s.tawafLap);
  const saiLap = useRitualStore((s) => s.saiLap);

  const [searchQuery, setSearchQuery] = useState('');
  const [zoneFilter, setZoneFilter] = useState<ZoneFilter>('all');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [lastRollCallAt, setLastRollCallAt] = useState<number | null>(null);
  const [isBroadcastingRollCall, setIsBroadcastingRollCall] = useState(false);

  const allPeers = useMemo(() => sortRosterPeers(Object.values(peers)), [peers]);

  const zoneCounts = useMemo(() => countRoster(allPeers, lastRollCallAt, Date.now()), [allPeers, lastRollCallAt]);

  const filteredPeers = useMemo(
    () => filterRosterPeers(allPeers, searchQuery, zoneFilter, roleFilter),
    [allPeers, searchQuery, zoneFilter, roleFilter]
  );

  const completionPct = zoneCounts.completionPct;

  const handleBroadcastRollCall = useCallback(async () => {
    setIsBroadcastingRollCall(true);
    try {
      const label = phase === 'sai' ? `Sa'i ${saiLap}/7` : `Tawaf ${tawafLap}/7`;
      await p2pMeshController.requestRollCallCheckIn(label);
      setLastRollCallAt(Date.now());
      Alert.alert(
        tr.agencyRollCallSentTitle,
        tr.agencyRollCallSentBody
      );
    } catch {
      Alert.alert(
        tr.agencyRollCallErrorTitle,
        tr.agencyRollCallErrorBody
      );
    } finally {
      setIsBroadcastingRollCall(false);
    }
  }, [phase, saiLap, tawafLap, tr]);

  const handleExportRosterSummary = useCallback(async () => {
    const title = group?.groupName || 'Hajj & Umrah Group';
    const message = buildRosterSummary({
      groupName: group?.groupName,
      hotelName: group?.hotel?.name,
      meetingPoint: group?.hotel?.busMeetingPoint,
      peers: allPeers,
      counts: zoneCounts,
      generatedAtIso: new Date().toISOString(),
    });

    try {
      await Share.share({
        title: `${title} Roster Summary`,
        message,
      });
    } catch {
      // User dismissed share sheet
    }
  }, [allPeers, group, zoneCounts]);

  const zoneBadgeColor = (zone: ProximityZone): string => {
    switch (zone) {
      case 'with_you':
        return PlatinumTheme.colors.emerald;
      case 'nearby':
        return PlatinumTheme.colors.cyan;
      case 'drifting':
        return '#D9A55B';
      case 'signal_lost':
      default:
        return '#C93C3C';
    }
  };

  const zoneLabel = (zone: ProximityZone): string => {
    switch (zone) {
      case 'with_you':
        return tr.zoneWithYou;
      case 'nearby':
        return tr.zoneNearby;
      case 'drifting':
        return tr.zoneDrifting;
      case 'signal_lost':
      default:
        return tr.zoneSignalLost;
    }
  };

  const roleLabel = (role: MemberRole): string => {
    switch (role) {
      case 'elderly':
        return tr.roleElderly;
      case 'leader':
        return tr.roleLeader;
      case 'member':
      default:
        return tr.roleMember;
    }
  };

  const renderPeerItem: ListRenderItem<RadarPeer> = useCallback(
    ({ item }) => {
      const hurId = formatHurId(item.memberId);
      const badgeColor = zoneBadgeColor(item.proximityZone);
      const isElderly = item.role === 'elderly';

      return (
        <View style={[styles.memberCard, isElderly && styles.elderlyCard]}>
          <View style={[styles.memberTopRow, rtl && styles.rtlRow]}>
            <Avatar memberId={item.memberId} name={item.displayName} size={40} />
            <View style={styles.memberIdentity}>
              <Text allowFontScaling style={[styles.memberName, rtl && styles.rtlText]}>
                {item.displayName}
              </Text>
              <Text allowFontScaling style={[styles.memberHurId, rtl && styles.rtlText]}>
                {hurId} • {roleLabel(item.role)}
              </Text>
            </View>
            <View style={[styles.zonePill, { borderColor: badgeColor }]}>
              <View style={[styles.zoneDot, { backgroundColor: badgeColor }]} />
              <Text allowFontScaling style={[styles.zonePillText, { color: badgeColor }]}>
                {zoneLabel(item.proximityZone)}
              </Text>
            </View>
          </View>

          <Text allowFontScaling style={[styles.memberMeta, rtl && styles.rtlText]}>
            {`${item.distanceMeters}m • ${tr.batteryLabel}: ${item.batteryPct}% • ${tr.gateLabel} ${item.lastGateId || '-'}`}
          </Text>

          <View style={[styles.memberActionsRow, rtl && styles.rtlRow]}>
            <Pressable
              style={styles.actionChip}
              onPress={() =>
                renamePeer(
                  item.memberId,
                  item.displayName,
                  item.role === 'elderly' ? 'member' : 'elderly'
                )
              }
              accessibilityRole="button"
            >
              <Text allowFontScaling style={styles.actionChipText}>
                {isElderly
                  ? tr.unflagElderlyBtn
                  : tr.flagElderlyBtn}
              </Text>
            </Pressable>

            <Pressable
              style={styles.actionChip}
              onPress={() =>
                openThread({
                  pathname: '/(modals)/thread',
                  params: {
                    id: group ? groupDmThreadId(group.groupId, item.memberId) : `dm:${item.memberId}`,
                    groupId: group?.groupId,
                  },
                })
              }
              accessibilityRole="button"
            >
              <Text allowFontScaling style={styles.actionChipText}>
                {tr.messageMemberBtn}
              </Text>
            </Pressable>

            <Pressable
              style={styles.removeChip}
              onPress={() => removePeer(item.memberId)}
              accessibilityRole="button"
            >
              <Text allowFontScaling style={styles.removeChipText}>
                {tr.removeMemberBtn}
              </Text>
            </Pressable>
          </View>
        </View>
      );
    },
    [group, renamePeer, removePeer, rtl, tr]
  );

  const listHeader = useMemo(
    () => (
      <View style={styles.headerBlock}>
        <View style={[styles.topBar, rtl && styles.rtlRow]}>
          <Pressable
            onPress={() => router.back()}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={tr.closeLabel}
          >
            <Ionicons name="close" size={24} color={PlatinumTheme.colors.textPrimary} />
          </Pressable>
          <View style={styles.titleBlock}>
            <Text allowFontScaling style={[styles.title, rtl && styles.rtlText]}>
              {tr.agencyDashboardTitle}
            </Text>
            <Text allowFontScaling style={[styles.subtitle, rtl && styles.rtlText]}>
              {group
                ? `${group.groupName} (${zoneCounts.total})`
                : `${tr.agencyRosterCountLabel}: ${zoneCounts.total}`}
            </Text>
          </View>
        </View>

        <View style={styles.summaryCard}>
          <View style={[styles.rollCallHeaderRow, rtl && styles.rtlRow]}>
            <Text allowFontScaling style={[styles.sectionTitle, rtl && styles.rtlText]}>
              {tr.agencyRollCallTitle}
            </Text>
            <Text allowFontScaling style={styles.rollCallStat}>
              {`${zoneCounts.checkedIn}/${zoneCounts.total} (${completionPct}%)`}
            </Text>
          </View>

          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${completionPct}%` }]} />
          </View>

          <View style={[styles.zoneSummaryGrid, rtl && styles.rtlRow]}>
            <View style={styles.statBadge}>
              <Text allowFontScaling style={[styles.statValue, { color: PlatinumTheme.colors.emerald }]}>
                {zoneCounts.with_you}
              </Text>
              <Text allowFontScaling style={styles.statLabel}>
                {tr.zoneWithYou}
              </Text>
            </View>
            <View style={styles.statBadge}>
              <Text allowFontScaling style={[styles.statValue, { color: PlatinumTheme.colors.cyan }]}>
                {zoneCounts.nearby}
              </Text>
              <Text allowFontScaling style={styles.statLabel}>
                {tr.zoneNearby}
              </Text>
            </View>
            <View style={styles.statBadge}>
              <Text allowFontScaling style={[styles.statValue, { color: PlatinumTheme.colors.amber }]}>
                {zoneCounts.drifting}
              </Text>
              <Text allowFontScaling style={styles.statLabel}>
                {tr.zoneDrifting}
              </Text>
            </View>
            <View style={styles.statBadge}>
              <Text allowFontScaling style={[styles.statValue, { color: PlatinumTheme.colors.danger }]}>
                {zoneCounts.signal_lost}
              </Text>
              <Text allowFontScaling style={styles.statLabel}>
                {tr.zoneSignalLost}
              </Text>
            </View>
          </View>

          <View style={[styles.primaryActionsRow, rtl && styles.rtlRow]}>
            <Pressable
              onPress={() => void handleBroadcastRollCall()}
              disabled={isBroadcastingRollCall}
              style={[styles.primaryActionBtn, rtl && styles.rtlRow]}
              accessibilityRole="button"
              accessibilityLabel={
                tr.agencyBroadcastRollCallBtn
              }
            >
              <Ionicons name="megaphone-outline" size={20} color="#052E16" />
              <Text allowFontScaling style={styles.primaryActionText}>
                {tr.agencyBroadcastRollCallBtn}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => void handleExportRosterSummary()}
              style={[styles.secondaryActionBtn, rtl && styles.rtlRow]}
              accessibilityRole="button"
              accessibilityLabel={tr.agencyExportRosterBtn}
            >
              <Ionicons name="share-social-outline" size={20} color="#FFFFFF" />
              <Text allowFontScaling style={styles.secondaryActionText}>
                {tr.agencyExportRosterBtn}
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.radioNoticeCard}>
          <Ionicons
            name="information-circle-outline"
            size={20}
            color={PlatinumTheme.colors.gold}
          />
          <Text allowFontScaling style={[styles.radioNoticeText, rtl && styles.rtlText]}>
            {tr.agencyHardwareLimitNote}
          </Text>
        </View>

        <View style={styles.filterSection}>
          <View style={[styles.searchBox, rtl && styles.rtlRow]}>
            <Ionicons name="search-outline" size={20} color={PlatinumTheme.colors.textMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              allowFontScaling
              placeholder={tr.agencySearchPlaceholder}
              placeholderTextColor={PlatinumTheme.colors.textMuted}
              style={[styles.searchInput, rtl && styles.rtlText]}
              accessibilityLabel={tr.agencySearchPlaceholder}
            />
            {searchQuery.length > 0 && (
              <Pressable
                onPress={() => setSearchQuery('')}
                style={styles.clearSearchBtn}
                accessibilityRole="button"
                accessibilityLabel={tr.clearSearchLabel}
              >
                <Ionicons name="close-circle" size={20} color={PlatinumTheme.colors.textMuted} />
              </Pressable>
            )}
          </View>

          <Text allowFontScaling style={[styles.filterLabel, rtl && styles.rtlText]}>
            {tr.agencyFilterZoneLabel}
          </Text>
          <View style={[styles.chipsWrap, rtl && styles.rtlRow]}>
            {(
              [
                ['all', tr.filterAll],
                ['with_you', tr.zoneWithYou],
                ['nearby', tr.zoneNearby],
                ['drifting', tr.zoneDrifting],
                ['signal_lost', tr.zoneSignalLost],
              ] as [ZoneFilter, string][]
            ).map(([key, label]) => {
              const active = zoneFilter === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setZoneFilter(key)}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  accessibilityRole="button"
                >
                  <Text
                    allowFontScaling
                    style={[styles.filterChipText, active && styles.filterChipTextActive]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text allowFontScaling style={[styles.filterLabel, rtl && styles.rtlText]}>
            {tr.agencyFilterRoleLabel}
          </Text>
          <View style={[styles.chipsWrap, rtl && styles.rtlRow]}>
            {(
              [
                ['all', tr.filterAll],
                ['elderly', tr.roleElderly],
                ['member', tr.roleMember],
                ['leader', tr.roleLeader],
              ] as [RoleFilter, string][]
            ).map(([key, label]) => {
              const active = roleFilter === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setRoleFilter(key)}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  accessibilityRole="button"
                >
                  <Text
                    allowFontScaling
                    style={[styles.filterChipText, active && styles.filterChipTextActive]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text allowFontScaling style={[styles.resultsCount, rtl && styles.rtlText]}>
            {`${tr.agencyShowingCount} ${filteredPeers.length} / ${zoneCounts.total}`}
          </Text>
        </View>
      </View>
    ),
    [
      completionPct,
      filteredPeers.length,
      group,
      handleBroadcastRollCall,
      handleExportRosterSummary,
      isBroadcastingRollCall,
      roleFilter,
      rtl,
      searchQuery,
      tr,
      zoneCounts,
      zoneFilter,
    ]
  );

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardSafeView bottomInsetApplied>
      <FlatList
        data={filteredPeers}
        keyExtractor={(item) => String(item.memberId)}
        renderItem={renderPeerItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Text allowFontScaling style={[styles.emptyText, rtl && styles.rtlText]}>
              {zoneCounts.total === 0
                ? tr.agencyEmptyRoster
                : tr.agencyNoFilterMatches}
            </Text>
          </View>
        }
        contentContainerStyle={styles.listContent}
        initialNumToRender={16}
        maxToRenderPerBatch={20}
        windowSize={9}
        removeClippedSubviews={Platform.OS === 'android'}
        keyboardShouldPersistTaps="handled"
      />
      </KeyboardSafeView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: PlatinumTheme.colors.background,
  },
  listContent: {
    padding: 16,
    paddingBottom: 40,
    gap: PlatinumTheme.space[16],
  },
  headerBlock: {
    gap: 14,
    marginBottom: 4,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rtlRow: {
    flexDirection: 'row-reverse',
  },
  rtlText: {
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  closeBtn: {
    minWidth: minTap(48),
    minHeight: minTap(48),
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  titleBlock: {
    flex: 1,
  },
  title: {
    fontSize: 20,
    lineHeight: accessibleLineHeight(20),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
    flexWrap: 'wrap',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    fontWeight: '600',
    color: PlatinumTheme.colors.textSecondary,
    marginTop: 2,
  },
  summaryCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 12,
  },
  rollCallHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
  },
  rollCallStat: {
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    fontWeight: '700',
    color: PlatinumTheme.colors.emerald,
  },
  progressTrack: {
    height: 10,
    borderRadius: 999,
    backgroundColor: PlatinumTheme.colors.background,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: PlatinumTheme.colors.emerald,
    borderRadius: 999,
  },
  zoneSummaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statBadge: {
    flex: 1,
    minWidth: 72,
    backgroundColor: PlatinumTheme.colors.background,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
  },
  statValue: {
    fontSize: 18,
    lineHeight: accessibleLineHeight(18),
    fontWeight: '700',
  },
  statLabel: {
    fontSize: 12,
    lineHeight: accessibleLineHeight(12),
    fontWeight: '600',
    color: PlatinumTheme.colors.textSecondary,
    marginTop: 2,
  },
  primaryActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  primaryActionBtn: {
    flex: 1,
    minWidth: 150,
    minHeight: minTap(50, true),
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.emerald,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  primaryActionText: {
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    fontWeight: '700',
    color: '#052E16',
    flexShrink: 1,
  },
  secondaryActionBtn: {
    flex: 1,
    minWidth: 150,
    minHeight: minTap(50),
    borderRadius: 12,
    backgroundColor: PlatinumTheme.colors.border,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  secondaryActionText: {
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    fontWeight: '700',
    color: '#FFFFFF',
    flexShrink: 1,
  },
  radioNoticeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.goldDim,
  },
  radioNoticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    color: PlatinumTheme.colors.textSecondary,
  },
  filterSection: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    gap: 10,
  },
  searchBox: {
    minHeight: minTap(50),
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.background,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    minHeight: minTap(48),
    fontSize: 15,
    color: PlatinumTheme.colors.textPrimary,
  },
  clearSearchBtn: {
    minWidth: minTap(48),
    minHeight: minTap(48),
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterLabel: {
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    fontWeight: '700',
    color: PlatinumTheme.colors.textSecondary,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    minHeight: minTap(48),
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: PlatinumTheme.colors.border,
    backgroundColor: PlatinumTheme.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: PlatinumTheme.colors.accent,
    borderColor: PlatinumTheme.colors.accent,
  },
  filterChipText: {
    fontSize: 14,
    lineHeight: accessibleLineHeight(14),
    fontWeight: '600',
    color: PlatinumTheme.colors.textSecondary,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  resultsCount: {
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    fontWeight: '600',
    color: PlatinumTheme.colors.textMuted,
  },
  memberCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
    gap: 8,
  },
  elderlyCard: {
    borderColor: PlatinumTheme.colors.gold,
  },
  memberTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  memberIdentity: {
    flex: 1,
    gap: 2,
  },
  memberName: {
    fontSize: 16,
    lineHeight: accessibleLineHeight(16),
    fontWeight: '700',
    color: PlatinumTheme.colors.textPrimary,
  },
  memberHurId: {
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    fontWeight: '600',
    color: PlatinumTheme.colors.cyan,
  },
  zonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: PlatinumTheme.colors.background,
  },
  zoneDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  zonePillText: {
    fontSize: 12,
    lineHeight: accessibleLineHeight(12),
    fontWeight: '700',
  },
  memberMeta: {
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    color: PlatinumTheme.colors.textSecondary,
  },
  memberActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  actionChip: {
    flex: 1,
    minWidth: 96,
    minHeight: minTap(48),
    borderRadius: 10,
    backgroundColor: PlatinumTheme.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  actionChipText: {
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    fontWeight: '700',
    color: PlatinumTheme.colors.textStrong,
    textAlign: 'center',
  },
  removeChip: {
    minHeight: minTap(48),
    borderRadius: 10,
    backgroundColor: ld('#3F1419', '#F6E4E6'),
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  removeChipText: {
    fontSize: 13,
    lineHeight: accessibleLineHeight(13),
    fontWeight: '700',
    color: ld('#FCA5A5', '#800404'),
  },
  emptyCard: {
    backgroundColor: PlatinumTheme.colors.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: PlatinumTheme.shape.cardBorder,
    borderColor: PlatinumTheme.colors.border,
  },
  emptyText: {
    fontSize: 15,
    lineHeight: accessibleLineHeight(15),
    color: PlatinumTheme.colors.textSecondary,
    textAlign: 'center',
  },
});
