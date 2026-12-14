/**
 * Proximity radar (Skia). v11.2.0: pinch / +/- / preset zoom (10–250 m), auto-fit, double-tap to fit,
 * remembered zoom, "me" always centred, rings relabel to the current range, members beyond range sit on
 * the edge (hollow). Pinch uses PanResponder (no worklets) so it behaves the same on Android and iOS.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Dimensions, PanResponder, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { Canvas, Circle, Group, Line, Path, RadialGradient, Skia, vec } from '@shopify/react-native-skia';
import { Ionicons } from '@/components/ui/Icon';
import * as Haptics from '@/utils/haptics';
import { useNameResolver } from '@/features/profile/useNameResolver';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { PlatinumExtras as X } from '@/theme/platinumTokens';
import { useCompassHeading } from '@/hooks/useCompassHeading';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import type { AppMode, RadarPeer } from '@/types';
import {
  ZOOM_PRESETS_M,
  autoFitRange,
  formatRange,
  metersToPx,
  rangeFromPinch,
  ringStepsFor,
  stepZoom,
  tweenRange,
} from '@/features/radarZoom/radarZoom';
import { useRadarZoomStore } from '@/features/radarZoom/useRadarZoomStore';
import { openMemberProfile } from '@/features/profile/useMemberSheetStore';
import { FADED_OPACITY, RADAR_TOUCH_PX, presenceOf, radarHitTest, visibleRadarPeers } from '@/mesh/radarPresence';

interface Props {
  peers: RadarPeer[];
  appMode?: AppMode;
}

const SIZE = Math.min(Dimensions.get('window').width - 32, 320);
const CENTER = SIZE / 2;
const RADIUS = SIZE / 2 - 16;
const C = PlatinumTheme.colors;

/** First name only, but keep a same-name tag ("Qadeer ·4821"). */
function shortTagged(n: string): string {
  const m = /^(.*?)( ·\d{4})$/.exec(n);
  return m ? `${m[1]!.split(' ')[0]}${m[2]}` : n.split(' ')[0]!;
}

function touchDistance(e: GestureResponderEvent): number | null {
  const ts = e.nativeEvent.touches;
  if (!ts || ts.length < 2) return null;
  const a = ts[0]!;
  const b = ts[1]!;
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
}

export const RadarCanvas: React.FC<Props> = ({ peers: allPeers, appMode = 'pilgrimage' }) => {
  // v11.5.0 / v1.1.0: peers not heard for 3 min are no longer drawn; 60 s–3 min fade with "Seen n min ago".
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);
  const peers = useMemo(() => visibleRadarPeers(allPeers, now), [allPeers, now]);
  const [picker, setPicker] = useState<number[] | null>(null);
  const nameOf = useNameResolver();
  const language = useAppStore((s) => s.language);
  const tr = t(language);
  const [sweepAngle, setSweepAngle] = useState(0);
  const [headingUp, setHeadingUp] = useState(true);
  const [isForeground, setIsForeground] = useState(true);
  const compassHeading = useCompassHeading();

  const savedRange = useRadarZoomStore((s) => s.rangeM);
  const setSavedRange = useRadarZoomStore((s) => s.setRange);
  const fitRange = useMemo(() => autoFitRange(peers.map((p) => p.distanceMeters)), [peers]);
  const target = savedRange ?? fitRange;
  const [shown, setShown] = useState(target);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const animRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Smooth transition to a new target range (buttons, presets, auto-fit changes).
  const animateTo = useCallback((to: number) => {
    if (animRef.current) clearInterval(animRef.current);
    const from = shownRef.current;
    if (Math.abs(from - to) < 0.01) return;
    const t0 = Date.now();
    animRef.current = setInterval(() => {
      const k = (Date.now() - t0) / 220;
      setShown(tweenRange(from, to, k));
      if (k >= 1 && animRef.current) {
        clearInterval(animRef.current);
        animRef.current = null;
      }
    }, 16);
  }, []);
  useEffect(() => {
    if (!pinching.current) animateTo(target);
  }, [target, animateTo]);
  useEffect(() => () => {
    if (animRef.current) clearInterval(animRef.current);
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setIsForeground(s === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!isForeground) return;
    const id = setInterval(() => setSweepAngle((prev) => (prev + 12) % 360), 120);
    return () => clearInterval(id);
  }, [isForeground]);

  // ---------------------------------------------------------------- gestures
  const pinching = useRef(false);
  const pinchStart = useRef<{ dist: number; range: number } | null>(null);
  const lastTap = useRef(0);
  const fitRef = useRef(fitRange);
  fitRef.current = fitRange;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (e) => (e.nativeEvent.touches?.length ?? 0) >= 2,
        onPanResponderTerminationRequest: () => !pinching.current,
        onPanResponderGrant: (e) => {
          const now = Date.now();
          if ((e.nativeEvent.touches?.length ?? 1) < 2 && now - lastTap.current < 300) {
            lastTap.current = 0;
            setSavedRange(null); // double-tap → auto-fit
            void Haptics.selectionAsync().catch(() => {});
            return;
          }
          lastTap.current = now;
        },
        onPanResponderMove: (e) => {
          const d = touchDistance(e);
          if (d === null) return;
          if (!pinchStart.current) {
            pinchStart.current = { dist: d, range: shownRef.current };
            pinching.current = true;
            if (animRef.current) clearInterval(animRef.current);
            return;
          }
          setShown(rangeFromPinch(pinchStart.current.range, d / pinchStart.current.dist));
        },
        onPanResponderRelease: () => {
          if (pinchStart.current) setSavedRange(shownRef.current);
          pinchStart.current = null;
          pinching.current = false;
        },
        onPanResponderTerminate: () => {
          if (pinchStart.current) setSavedRange(shownRef.current);
          pinchStart.current = null;
          pinching.current = false;
        },
      }),
    [setSavedRange],
  );

  const zoom = (dir: 'in' | 'out') => {
    void Haptics.selectionAsync().catch(() => {});
    setSavedRange(stepZoom(shownRef.current, dir));
  };

  // ---------------------------------------------------------------- drawing
  const rotationOffset = headingUp ? compassHeading : 0;
  const accent = appMode === 'pilgrimage' ? C.gold : C.cyan;
  const rings = ringStepsFor(shown);
  const sweepRad = (sweepAngle * Math.PI) / 180;
  const sweepX = CENTER + RADIUS * Math.sin(sweepRad);
  const sweepY = CENTER - RADIUS * Math.cos(sweepRad);
  const prevRad = ((sweepAngle - 32) * Math.PI) / 180;
  const sectorPath = Skia.PathBuilder.Make()
    .moveTo(CENTER, CENTER)
    .lineTo(CENTER + RADIUS * Math.sin(prevRad), CENTER - RADIUS * Math.cos(prevRad))
    .lineTo(sweepX, sweepY)
    .close()
    .detach();

  const resolvePeerPos = (peer: RadarPeer) => {
    const { r, clipped } = metersToPx(peer.distanceMeters, shown, RADIUS);
    const rad = (((peer.bearingDeg - rotationOffset + 360) % 360) * Math.PI) / 180;
    return { px: CENTER + r * Math.sin(rad), py: CENTER - r * Math.cos(rad), clipped };
  };
  const rangeLabel = formatRange(shown);
  const isAuto = savedRange === null;

  return (
    <View style={styles.wrapper}>
      <View style={styles.modeBar}>
        <Text style={styles.compassText} accessibilityLabel={tr.radarRangeA11y.replace('{range}', rangeLabel)}>
          {compassHeading}° · {rangeLabel}
          {isAuto ? ` · ${tr.radarZoomFit}` : ''}
        </Text>
        <Pressable style={styles.modeBtn} onPress={() => setHeadingUp((v) => !v)} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.modeBtnTxt}>{headingUp ? tr.radarNorthUp : tr.radarHeadingUp}</Text>
        </Pressable>
      </View>

      <View style={{ width: SIZE, height: SIZE }} {...responder.panHandlers} accessible accessibilityHint={tr.radarZoomHint}>
        <Canvas style={{ width: SIZE, height: SIZE }}>
          {/* Platinum instrument face: dark glass disc with a soft centre glow, hairline rings, accent sweep. */}
          <Circle cx={CENTER} cy={CENTER} r={RADIUS}>
            <RadialGradient c={vec(CENTER, CENTER)} r={RADIUS} colors={[X.radarBgCenter, X.radarBgEdge]} />
          </Circle>
          {rings.map((d) => (
            <Circle key={d} cx={CENTER} cy={CENTER} r={(d / shown) * RADIUS} style="stroke" strokeWidth={1} color={X.radarRing} />
          ))}
          <Circle cx={CENTER} cy={CENTER} r={RADIUS} style="stroke" strokeWidth={1.5} color={X.radarRim} />
          <Line p1={{ x: CENTER, y: CENTER - RADIUS }} p2={{ x: CENTER, y: CENTER + RADIUS }} color={X.radarGrid} strokeWidth={1} />
          <Line p1={{ x: CENTER - RADIUS, y: CENTER }} p2={{ x: CENTER + RADIUS, y: CENTER }} color={X.radarGrid} strokeWidth={1} />
          <Path path={sectorPath} color={X.radarSweep} />
          <Line p1={{ x: CENTER, y: CENTER }} p2={{ x: sweepX, y: sweepY }} color={C.gold} strokeWidth={1.5} />
          <Circle cx={CENTER} cy={CENTER} r={13} color={X.primarySoft} />
          <Circle cx={CENTER} cy={CENTER} r={7} color={accent} />
          <Circle cx={CENTER} cy={CENTER} r={7} style="stroke" strokeWidth={1.5} color={C.bg} />
          {peers.map((peer) => {
            const { px, py, clipped } = resolvePeerPos(peer);
            const dotColor =
              peer.isSos || peer.isStillnessAlert || peer.alarmState === 'separated' || peer.alarmState === 'signal_lost'
                ? C.danger
                : peer.alarmState === 'floor_mismatch'
                  ? C.amber
                  : X.presenceDirect;
            return (
              <Group key={peer.memberId} opacity={presenceOf(peer.lastSeenMs, now) === 'fading' ? FADED_OPACITY : 1}>
                {(peer.isSos || peer.alarmState === 'separated') && <Circle cx={px} cy={py} r={14} color={C.dangerSoft} />}
                {clipped ? (
                  <Circle cx={px} cy={py} r={7} style="stroke" strokeWidth={2.5} color={dotColor} />
                ) : (
                  <>
                    <Circle cx={px} cy={py} r={7} color={dotColor} />
                    <Circle cx={px} cy={py} r={7} style="stroke" strokeWidth={1.5} color="#FFFFFF" />
                  </>
                )}
              </Group>
            );
          })}
        </Canvas>

        {rings.map((d) => (
          <Text key={`r${d}`} pointerEvents="none" style={[styles.ringLabel, { top: CENTER - (d / shown) * RADIUS + 2, left: CENTER + 6 }]}>
            {formatRange(d)}
          </Text>
        ))}
        <Text pointerEvents="none" style={[styles.ringLabel, { top: CENTER - RADIUS + 2, left: CENTER + 6 }]}>
          {rangeLabel}
        </Text>
        <Text pointerEvents="none" style={[styles.cardinal, { top: 0, left: CENTER - 6, color: accent }]}>{headingUp ? '↑' : 'N'}</Text>

        {peers.map((peer) => {
          const { px, py } = resolvePeerPos(peer);
          const floorTag = peer.floorDelta === 0 ? '' : peer.floorDelta > 0 ? ` ↑${peer.floorDelta}` : ` ↓${Math.abs(peer.floorDelta)}`;
          const fading = presenceOf(peer.lastSeenMs, now) === 'fading';
          const seen = fading ? ` · ${tr.profileLastSeenMin.replace('{n}', String(Math.max(1, Math.floor((now - peer.lastSeenMs) / 60_000))))}` : '';
          return (
            <View
              key={`lbl-${peer.memberId}`}
              pointerEvents="none"
              style={[styles.peerTag, fading && { opacity: FADED_OPACITY }, { left: Math.max(8, Math.min(SIZE - 108, px - 48)), top: Math.max(12, Math.min(SIZE - 28, py + 10)) }]}
            >
              <Text style={styles.peerTagText} numberOfLines={1}>
                {shortTagged(nameOf(peer.memberId, peer.displayName))} · {peer.distanceMeters} m{floorTag}{seen}
              </Text>
            </View>
          );
        })}

        {/* v11.5.0 / v1.1.0: tap a dot → that member's profile sheet. 48 dp targets; overlapping dots → picker. */}
        {peers.map((peer) => {
          const { px, py } = resolvePeerPos(peer);
          const name = nameOf(peer.memberId, peer.displayName);
          return (
            <Pressable
              key={`hit-${peer.memberId}`}
              testID={`radar-dot-${peer.memberId}`}
              style={[styles.hit, { left: px - RADAR_TOUCH_PX / 2, top: py - RADAR_TOUCH_PX / 2 }]}
              onPress={() => {
                const dots = peers.map((p) => ({ memberId: p.memberId, ...resolvePeerPos(p) }));
                const hits = radarHitTest(dots, px, py);
                if (hits.length > 1) setPicker(hits);
                else openMemberProfile(peer.memberId);
              }}
              accessibilityRole="button"
              accessibilityLabel={tr.profileOpenA11y.replace('{name}', name)}
            />
          );
        })}

        {picker ? (
          <View style={styles.picker} testID="radar-picker">
            <Text style={styles.pickerTitle} allowFontScaling>{tr.radarPickPerson}</Text>
            {picker.map((id) => {
              const p = peers.find((x) => x.memberId === id);
              if (!p) return null;
              return (
                <Pressable
                  key={`pick-${id}`}
                  testID={`radar-pick-${id}`}
                  style={styles.pickerRow}
                  onPress={() => {
                    setPicker(null);
                    openMemberProfile(id);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={tr.profileOpenA11y.replace('{name}', nameOf(id, p.displayName))}
                >
                  <Text style={styles.pickerTxt} numberOfLines={1} allowFontScaling>
                    {nameOf(id, p.displayName)} · {p.distanceMeters} m
                  </Text>
                </Pressable>
              );
            })}
            <Pressable style={styles.pickerClose} onPress={() => setPicker(null)} accessibilityRole="button" accessibilityLabel={tr.close} hitSlop={8}>
              <Ionicons name="close" size={22} color={C.textPrimary} />
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={styles.zoomRow}>
        <Pressable style={styles.zoomBtn} onPress={() => zoom('out')} accessibilityRole="button" accessibilityLabel={tr.radarZoomOut}>
          <Ionicons name="remove" size={22} color={C.textPrimary} />
        </Pressable>
        {ZOOM_PRESETS_M.map((p) => {
          const on = !isAuto && Math.abs(shown - p) < 0.5;
          return (
            <Pressable
              key={p}
              style={[styles.preset, on && styles.presetOn]}
              onPress={() => setSavedRange(p)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={tr.radarRangeA11y.replace('{range}', formatRange(p))}
            >
              <Text style={[styles.presetTxt, on && styles.presetTxtOn]}>{p}</Text>
            </Pressable>
          );
        })}
        <Pressable
          style={[styles.preset, isAuto && styles.presetOn]}
          onPress={() => setSavedRange(null)}
          accessibilityRole="button"
          accessibilityState={{ selected: isAuto }}
          accessibilityLabel={tr.radarZoomFit}
        >
          <Ionicons name="scan-outline" size={18} color={isAuto ? C.inkOnGold : C.textPrimary} />
        </Pressable>
        <Pressable style={styles.zoomBtn} onPress={() => zoom('in')} accessibilityRole="button" accessibilityLabel={tr.radarZoomIn}>
          <Ionicons name="add" size={22} color={C.textPrimary} />
        </Pressable>
      </View>
    </View>
  );
};

export const SkiaRadarHud = RadarCanvas;

const styles = StyleSheet.create({
  wrapper: { alignItems: 'center', justifyContent: 'center', paddingVertical: 8, gap: 8 },
  modeBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingHorizontal: 4 },
  compassText: { color: C.textSecondary, fontSize: 13, fontWeight: '600' },
  modeBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: C.border },
  modeBtnTxt: { color: C.textPrimary, fontSize: 13, fontWeight: '600' },
  ringLabel: { position: 'absolute', color: C.textSecondary, fontSize: 10, fontFamily: 'JetBrainsMono_500Medium' },
  cardinal: { position: 'absolute', fontSize: 12, fontWeight: '700' },
  hit: { position: 'absolute', width: RADAR_TOUCH_PX, height: RADAR_TOUCH_PX, borderRadius: RADAR_TOUCH_PX / 2 },
  picker: { position: 'absolute', left: 16, right: 16, top: 24, backgroundColor: C.surfaceElevated, borderWidth: 1, borderColor: X.borderStrong, borderRadius: 16, padding: 12, gap: 4 },
  pickerTitle: { color: C.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: 4, paddingEnd: 32 },
  pickerRow: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 8, backgroundColor: X.surfacePressed },
  pickerTxt: { color: C.textPrimary, fontSize: 15 },
  pickerClose: { position: 'absolute', top: 8, right: 8, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  peerTag: { position: 'absolute', backgroundColor: X.surfaceGlass, borderWidth: 1, borderColor: C.border, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, maxWidth: 112 },
  peerTagText: { color: C.textPrimary, fontSize: 11, fontWeight: '600' },
  zoomRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap', justifyContent: 'center' },
  zoomBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.border },
  preset: { minWidth: 48, height: 48, paddingHorizontal: 8, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  presetOn: { backgroundColor: C.gold },
  presetTxt: { color: C.textSecondary, fontSize: 14, fontWeight: '600' },
  presetTxtOn: { color: C.inkOnGold },
});
