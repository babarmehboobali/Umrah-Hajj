import { linkSummary, voiceClipsFor, smoothLevel, pttGestureStep, LOCK_SLIDE_DP } from '../src/features/walkie/walkieModel';
import type { MemberInfo } from '../src/mesh/MeshProtocol';
import type { MeshMessage } from '../src/types';

const now = 1_000_000;
const m = (id: number, hops: number, transport?: string, ago = 1000): MemberInfo => ({ memberId: id, name: `M${id}`, lastHeardMs: now - ago, hops, transport });

describe('v11.3 walkie model', () => {
  it('link summary prefers direct, then mesh, then bridge', () => {
    expect(linkSummary([], 1, now).kind).toBe('none');
    expect(linkSummary([m(2, 3), m(3, 2)], 1, now)).toEqual({ kind: 'mesh', count: 2, hops: 2 });
    expect(linkSummary([m(2, 3), m(4, 1)], 1, now)).toEqual({ kind: 'direct', count: 1, hops: 1 });
    expect(linkSummary([m(5, 1, 'internet')], 1, now).kind).toBe('bridge');
    expect(linkSummary([m(2, 1, 'ble', 200_000)], 1, now).kind).toBe('none');
    expect(linkSummary([m(1, 1)], 1, now).kind).toBe('none');
    expect(linkSummary([m(2, 1), m(3, 4)], 1, now, 3)).toEqual({ kind: 'mesh', count: 1, hops: 4 });
  });
  it('filters clips per channel, newest first', () => {
    const v = (id: string, from: number, to: number | undefined, ts: number) =>
      ({ id, senderId: from, senderName: 'x', type: 'voice', toId: to, timestampMs: ts }) as MeshMessage;
    const msgs = [v('a', 2, undefined, 1), v('b', 2, 1, 2), v('c', 1, 2, 3), v('d', 3, 1, 4), v('e', 1, undefined, 5),
      { id: 't', senderId: 2, senderName: 'x', type: 'text', timestampMs: 9 } as MeshMessage];
    expect(voiceClipsFor(msgs, 1).map((x) => x.id)).toEqual(['e', 'a']);
    expect(voiceClipsFor(msgs, 1, 2).map((x) => x.id)).toEqual(['c', 'b']);
    expect(voiceClipsFor(msgs, 1, 3).map((x) => x.id)).toEqual(['d']);
  });
  it('level smoothing is bounded and decays', () => {
    let l = 0;
    l = smoothLevel(l, 0.5);
    expect(l).toBeGreaterThan(0.3);
    const up = l;
    l = smoothLevel(l, 0);
    expect(l).toBeLessThan(up);
    expect(l).toBeGreaterThan(0);
    expect(smoothLevel(0, NaN)).toBe(0);
    expect(smoothLevel(0, 5)).toBeLessThanOrEqual(1);
  });
  it('hold, slide to lock, tap to send, cancel', () => {
    let s = pttGestureStep('idle', { type: 'down' });
    expect(s).toEqual({ next: 'holding', action: 'start' });
    expect(pttGestureStep('holding', { type: 'up' })).toEqual({ next: 'idle', action: 'stop' });
    expect(pttGestureStep('holding', { type: 'move', dy: -10 }).action).toBeNull();
    s = pttGestureStep('holding', { type: 'move', dy: -LOCK_SLIDE_DP });
    expect(s).toEqual({ next: 'locked', action: 'lock' });
    expect(pttGestureStep('locked', { type: 'up' })).toEqual({ next: 'locked', action: null });
    expect(pttGestureStep('locked', { type: 'down' })).toEqual({ next: 'idle', action: 'stop' });
    expect(pttGestureStep('locked', { type: 'cancel' })).toEqual({ next: 'idle', action: 'cancel' });
    expect(pttGestureStep('idle', { type: 'cancel' })).toEqual({ next: 'idle', action: null });
  });
});
