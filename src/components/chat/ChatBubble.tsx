import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { PType, usePlatinum } from '@/theme/usePlatinum';

export interface ChatBubbleProps {
  mine: boolean;
  text: string;
  time?: string;
  sender?: string;
  senderColor?: string;
  /** First bubble of a run gets the small corner tail. */
  tail?: boolean;
  /** Delivery ticks etc. rendered after the time. */
  footer?: React.ReactNode;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Platinum bubble: own messages sit on the accent-tinted surface, others on the elevated surface, both with a hairline.
 * The tail corner is a smaller radius on the sender's side; sides mirror in RTL (the layout is forced LTR at the root).
 */
export function ChatBubble({ mine, text, time, sender, senderColor, tail, footer, children, style }: ChatBubbleProps) {
  const { x, rtl, align } = usePlatinum();
  const s = bubbleStyle(mine, !!tail, rtl);
  return (
    <View style={[s, { backgroundColor: mine ? x.bubbleOutBg : x.bubbleInBg, borderColor: mine ? x.bubbleOutBorder : x.bubbleInBorder }, style]}>
      {sender ? (
        <Text numberOfLines={1} style={[PType.label, { color: senderColor ?? x.presenceHop, textAlign: align, marginBottom: 2 }]}>
          {sender}
        </Text>
      ) : null}
      {children}
      {text ? (
        <Text allowFontScaling style={[PType.body, { color: mine ? x.bubbleOutText : x.bubbleInText, textAlign: align }]}>
          {text}
        </Text>
      ) : null}
      {time || footer ? (
        <View style={[styles.meta, { flexDirection: rtl ? 'row-reverse' : 'row' }]}>
          {time ? <Text numberOfLines={1} style={[PType.mono, { flexShrink: 0, color: mine ? x.bubbleOutText : x.bubbleInText, opacity: 0.85, fontSize: 12 }]}>{time}</Text> : null}
          {footer}
        </View>
      ) : null}
    </View>
  );
}

/** Shared by ChatBubble and the thread screen's inline bubbles. */
export function bubbleStyle(mine: boolean, tail: boolean, rtl: boolean, groupIncoming = false): ViewStyle {
  const sendsRight = rtl ? !mine : mine;
  const small = 6;
  const big = 18;
  return {
    // UX spec §5: 82% max (78% for incoming group bubbles, leaving room for the avatar), 64 dp min, 12/9 dp padding, 16 dp radius.
    maxWidth: groupIncoming ? '78%' : '82%',
    minWidth: 64,
    flexShrink: 1,
    borderWidth: StyleSheet.hairlineWidth * 2,
    paddingHorizontal: 12,
    paddingTop: 11,
    paddingBottom: 10,
    borderTopLeftRadius: big,
    borderTopRightRadius: big,
    borderBottomLeftRadius: tail && !sendsRight ? small : big,
    borderBottomRightRadius: tail && sendsRight ? small : big,
  };
}

const styles = StyleSheet.create({
  meta: { alignItems: 'center', justifyContent: 'flex-end', gap: 6, marginTop: 2 },
});
