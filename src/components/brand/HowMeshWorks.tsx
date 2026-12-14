/**
 * 11.6.0 first-run "How the mesh works" demo (~28 s, four steps, auto-advancing; tap Next to skip ahead).
 * A → B → C hop over Bluetooth/Wi-Fi, then one phone with internet links a far-away group. Static when reduce-motion is on.
 * Shown BEFORE the permission step so the Bluetooth / Nearby / Location prompts make sense.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@/components/ui/Icon';
import { PlatinumTheme } from '@/theme/platinumTheme';
import { useReducedMotionPref } from '@/theme/motion';

const W = 300;
const H = 170;
export type DemoNode = { x: number; y: number };
export const HOW_NODES: Record<'A' | 'B' | 'C' | 'D' | 'E', DemoNode> = {
  A: { x: 28, y: 110 },
  B: { x: 96, y: 66 },
  C: { x: 164, y: 110 },
  D: { x: 232, y: 66 },
  E: { x: 272, y: 128 },
};
/** Per step: where the message dot starts and ends. */
export const HOW_STEPS: readonly { from: keyof typeof HOW_NODES; to: keyof typeof HOW_NODES }[] = [
  { from: 'A', to: 'A' },
  { from: 'A', to: 'B' },
  { from: 'B', to: 'C' },
  { from: 'C', to: 'E' },
] as const;
export const STEP_MS = 7000;
export const HOW_TOTAL_MS = STEP_MS * HOW_STEPS.length;

export function HowMeshWorks({
  steps,
  nextLabel,
  youLabel,
  friendLabel,
}: {
  steps: [string, string, string, string];
  nextLabel: string;
  youLabel: string;
  friendLabel: string;
}) {
  const C = PlatinumTheme.colors;
  const reduce = useReducedMotionPref();
  const [step, setStep] = useState(0);
  const x = useSharedValue(HOW_NODES.A.x);
  const y = useSharedValue(HOW_NODES.A.y);

  useEffect(() => {
    if (reduce) return;
    const id = setTimeout(() => setStep((s) => (s + 1) % HOW_STEPS.length), STEP_MS);
    return () => clearTimeout(id);
  }, [step, reduce]);

  useEffect(() => {
    const st = HOW_STEPS[step]!;
    const a = HOW_NODES[st.from];
    const b = HOW_NODES[st.to];
    cancelAnimation(x);
    cancelAnimation(y);
    x.value = a.x;
    y.value = a.y;
    if (reduce) {
      x.value = b.x;
      y.value = b.y;
      return;
    }
    const cfg = { duration: 2600, easing: Easing.inOut(Easing.quad) };
    x.value = withTiming(b.x, cfg);
    y.value = withTiming(b.y, cfg);
    return () => {
      cancelAnimation(x);
      cancelAnimation(y);
    };
  }, [step, reduce, x, y]);

  const dot = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - 8 }, { translateY: y.value - 8 }] }));
  const hop = (a: keyof typeof HOW_NODES, b: keyof typeof HOW_NODES) => {
    const p = HOW_NODES[a];
    const q = HOW_NODES[b];
    return <Line key={a + b} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={C.border} strokeWidth={2} strokeDasharray="4 5" />;
  };
  const phone = (k: keyof typeof HOW_NODES, active: boolean, online = false) => {
    const n = HOW_NODES[k];
    return (
      <React.Fragment key={k}>
        <Rect x={n.x - 8} y={n.y - 13} width={16} height={26} rx={4} fill={C.surfaceElevated} stroke={active ? C.gold : online ? C.emerald : C.cyan} strokeWidth={2} />
        <Circle cx={n.x} cy={n.y + 8} r={1.5} fill={C.textMuted} />
      </React.Fragment>
    );
  };
  const online = step === 3;
  return (
    <View style={styles.wrap} accessible accessibilityRole="image" accessibilityLabel={steps[step]} testID="how-mesh-demo">
      <View style={{ width: W, height: H }}>
        <Svg width={W} height={H}>
          {hop('A', 'B')}
          {hop('B', 'C')}
          {hop('C', 'D')}
          <Line x1={HOW_NODES.D.x} y1={HOW_NODES.D.y} x2={HOW_NODES.E.x} y2={HOW_NODES.E.y} stroke={C.emerald} strokeWidth={2} strokeDasharray="2 6" opacity={online ? 1 : 0.35} />
          {phone('A', step === 0)}
          {phone('B', step === 1)}
          {phone('C', step === 2)}
          {phone('D', online, true)}
          {phone('E', false, true)}
        </Svg>
        <View style={[styles.cloud, { left: HOW_NODES.D.x - 11, top: HOW_NODES.D.y - 42 }]} pointerEvents="none">
          <Ionicons name="cloud-outline" size={22} color={online ? C.emerald : C.textMuted} />
        </View>
        <Animated.View style={[styles.dot, { backgroundColor: C.gold }, dot]} />
        <Text style={[styles.tag, { left: HOW_NODES.A.x - 30, top: HOW_NODES.A.y + 18, color: C.textSecondary }]} numberOfLines={1}>{youLabel}</Text>
        <Text style={[styles.tag, { left: HOW_NODES.E.x - 30, top: HOW_NODES.E.y + 18, color: C.textSecondary }]} numberOfLines={1}>{friendLabel}</Text>
      </View>
      <View style={styles.dots}>
        {HOW_STEPS.map((_, i) => (
          <View key={i} style={[styles.pip, { backgroundColor: i === step ? C.gold : C.border }]} />
        ))}
      </View>
      <Text style={[styles.caption, { color: C.textPrimary }]} maxFontSizeMultiplier={1.7}>{steps[step]}</Text>
      <Pressable
        onPress={() => setStep((s) => (s + 1) % HOW_STEPS.length)}
        style={styles.next}
        accessibilityRole="button"
        accessibilityLabel={nextLabel}
        testID="how-mesh-next"
      >
        <Text style={[styles.nextTxt, { color: C.gold }]} maxFontSizeMultiplier={1.5}>{nextLabel}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 8, marginVertical: 8 },
  dot: { position: 'absolute', left: 0, top: 0, width: 16, height: 16, borderRadius: 8 },
  tag: { position: 'absolute', width: 60, textAlign: 'center', fontSize: 12, fontWeight: '600' },
  cloud: { position: 'absolute', width: 22, height: 22 },
  dots: { flexDirection: 'row', gap: 6 },
  pip: { width: 8, height: 8, borderRadius: 4 },
  caption: { fontSize: 16, lineHeight: 23, textAlign: 'center', minHeight: 70, paddingHorizontal: 8 },
  next: { minHeight: 48, minWidth: 96, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  nextTxt: { fontSize: 15, fontWeight: '700' },
});
