import {
  callReducer, callOptions, isCallSignalBody, isCallAudioBody, IDLE_CALL, CALL_RING_TIMEOUT_MS, CALL_LINK_DROP_MS,
  type CallState, type CallSignalBody, type CallEffect,
} from '../src/mesh/CallProtocol';
import { LiveJitterBuffer, LIVE_TRANSPORTS } from '../src/mesh/LivePtt';

const ME = 1001, PEER = 2002, OTHER = 3003;
const sig = (t: CallSignalBody['t'], cid = 'cabc1', to = ME, n?: string): CallSignalBody => ({ k: 'call', t, cid, to, at: 1, n });
const kinds = (e: CallEffect[]) => e.map((x) => (x.kind === 'send' ? `send:${x.t}` : x.kind === 'log' ? `log:${x.reason}` : x.kind));

function dialed(now = 0): CallState {
  return callReducer(IDLE_CALL, { type: 'dial', cid: 'cabc1', peerId: PEER, peerName: 'Ali', now }).state;
}
function ringing(now = 0): CallState {
  return callReducer(IDLE_CALL, { type: 'signal', from: PEER, body: sig('invite', 'cabc1', ME, 'Ali'), selfId: ME, now }).state;
}

describe('v11.3 call protocol', () => {
  it('validates frames', () => {
    expect(isCallSignalBody(sig('invite'))).toBe(true);
    expect(isCallSignalBody({ ...sig('invite'), t: 'hack' })).toBe(false);
    expect(isCallSignalBody({ ...sig('invite'), cid: 'a b' })).toBe(false);
    expect(isCallSignalBody({ ...sig('invite'), to: -1 })).toBe(false);
    expect(isCallAudioBody({ k: 'calla', cid: 'cabc1', to: ME, seq: 3, op: 'AAAA', at: 1 })).toBe(true);
    expect(isCallAudioBody({ k: 'calla', cid: 'cabc1', to: ME, seq: 3, op: 'x'.repeat(20000), at: 1 })).toBe(false);
  });

  it('outgoing: dial → accept → active → hang up logs duration', () => {
    let st = callReducer(IDLE_CALL, { type: 'dial', cid: 'cabc1', peerId: PEER, peerName: 'Ali', now: 0 });
    expect(st.state.phase).toBe('calling');
    expect(kinds(st.effects)).toEqual(['send:invite']);
    st = callReducer(st.state, { type: 'signal', from: PEER, body: sig('accept'), selfId: ME, now: 2000 });
    expect(st.state.phase).toBe('active');
    expect(kinds(st.effects)).toEqual(['startAudio']);
    st = callReducer(st.state, { type: 'hangup', now: 62_000 });
    expect(st.state.phase).toBe('ended');
    expect(kinds(st.effects)).toEqual(['send:end', 'stopAudio', 'log:hangup']);
    expect((st.effects.find((e) => e.kind === 'log') as { durationSec: number }).durationSec).toBe(60);
  });

  it('accept from someone else or another call is ignored', () => {
    const s = dialed();
    expect(callReducer(s, { type: 'signal', from: OTHER, body: sig('accept'), selfId: ME, now: 1 }).state.phase).toBe('calling');
    expect(callReducer(s, { type: 'signal', from: PEER, body: sig('accept', 'czzz9'), selfId: ME, now: 1 }).state.phase).toBe('calling');
    expect(callReducer(s, { type: 'signal', from: PEER, body: sig('accept', 'cabc1', OTHER), selfId: ME, now: 1 }).state.phase).toBe('calling');
  });

  it('lost accept: first audio or keep-alive connects the caller', () => {
    expect(callReducer(dialed(), { type: 'audio', from: PEER, cid: 'cabc1', now: 5 }).state.phase).toBe('active');
    expect(callReducer(dialed(), { type: 'signal', from: PEER, body: sig('alive'), selfId: ME, now: 5 }).state.phase).toBe('active');
  });

  it('ring timeout: caller gets no answer, callee gets a missed call', () => {
    let out = callReducer(dialed(0), { type: 'tick', now: CALL_RING_TIMEOUT_MS - 1 });
    expect(out.state.phase).toBe('calling');
    out = callReducer(out.state, { type: 'tick', now: CALL_RING_TIMEOUT_MS });
    expect(out.state.endReason).toBe('no_answer');
    expect(kinds(out.effects)).toEqual(['send:cancel', 'log:no_answer']);

    const inn = callReducer(ringing(0), { type: 'tick', now: CALL_RING_TIMEOUT_MS });
    expect(inn.state.endReason).toBe('missed');
    expect(kinds(inn.effects)).toEqual(['stopRing', 'log:missed']);
  });

  it('busy: a second invite while in a call is answered busy, the caller sees busy', () => {
    const r = ringing();
    const second = callReducer(r, { type: 'signal', from: OTHER, body: sig('invite', 'cnew2'), selfId: ME, now: 3 });
    expect(second.state).toBe(r);
    expect(second.effects).toEqual([{ kind: 'send', t: 'busy', cid: 'cnew2', to: OTHER }]);
    const callerSide = callReducer(dialed(), { type: 'signal', from: PEER, body: sig('busy'), selfId: ME, now: 4 });
    expect(callerSide.state.endReason).toBe('busy');
    // dialing while busy does nothing
    expect(callReducer(r, { type: 'dial', cid: 'cx123', peerId: OTHER, peerName: 'x', now: 5 }).state).toBe(r);
  });

  it('re-sent invite does not ring twice', () => {
    const r = ringing();
    const again = callReducer(r, { type: 'signal', from: PEER, body: sig('invite'), selfId: ME, now: 3000 });
    expect(again.effects).toEqual([]);
  });

  it('decline: local decline notifies the caller; caller ends as declined', () => {
    const d = callReducer(ringing(), { type: 'decline', now: 10 });
    expect(d.state.endReason).toBe('rejected_local');
    expect(kinds(d.effects)).toEqual(['send:decline', 'stopRing', 'log:rejected_local']);
    const c = callReducer(dialed(), { type: 'signal', from: PEER, body: sig('decline'), selfId: ME, now: 10 });
    expect(c.state.endReason).toBe('declined');
    expect(kinds(c.effects)).toEqual(['log:declined']);
  });

  it('caller cancels: callee logs a missed call', () => {
    const c = callReducer(ringing(), { type: 'signal', from: PEER, body: sig('cancel'), selfId: ME, now: 10 });
    expect(c.state.endReason).toBe('missed');
    expect(kinds(c.effects)).toEqual(['stopRing', 'log:missed']);
  });

  it('link drop ends an active call after silence, audio keeps it alive', () => {
    let s = callReducer(ringing(0), { type: 'accept', now: 1000 });
    expect(kinds(s.effects)).toEqual(['stopRing', 'send:accept', 'startAudio']);
    s = callReducer(s.state, { type: 'audio', from: PEER, cid: 'cabc1', now: 5000 });
    expect(callReducer(s.state, { type: 'tick', now: 5000 + CALL_LINK_DROP_MS - 1 }).state.phase).toBe('active');
    const dropped = callReducer(s.state, { type: 'tick', now: 5000 + CALL_LINK_DROP_MS });
    expect(dropped.state.endReason).toBe('link_lost');
    expect(kinds(dropped.effects)).toEqual(['send:end', 'stopAudio', 'log:link_lost']);
  });

  it('remote hang up', () => {
    const s = callReducer(ringing(0), { type: 'accept', now: 1000 }).state;
    const e = callReducer(s, { type: 'signal', from: PEER, body: sig('end'), selfId: ME, now: 4000 });
    expect(e.state.endReason).toBe('remote_hangup');
    expect(kinds(e.effects)).toEqual(['stopAudio', 'log:remote_hangup']);
  });

  it('call options: in-app needs a fast link; phone only when shared and there is signal', () => {
    const base = { now: 100_000, fastTransports: LIVE_TRANSPORTS, nativeAvailable: true, sharedPhone: '+923001234567', hasCellular: true };
    expect(callOptions({ ...base, peer: { transport: 'nearby', lastHeardMs: 99_000 } })).toEqual({ inApp: 'ok', phone: '+923001234567' });
    expect(callOptions({ ...base, peer: { transport: 'ble', lastHeardMs: 99_000 } }).inApp).toBe('ble_only');
    expect(callOptions({ ...base, peer: { transport: 'nearby', lastHeardMs: 1 } }).inApp).toBe('out_of_range');
    expect(callOptions({ ...base, peer: undefined, hasCellular: false })).toEqual({ inApp: 'out_of_range', phone: null });
    expect(callOptions({ ...base, nativeAvailable: false, peer: undefined, sharedPhone: null }).inApp).toBe('unavailable');
  });

  it('jitter backlog is trimmed so delay stays bounded', () => {
    const jb = new LiveJitterBuffer(2, 900, 1200);
    for (let i = 0; i < 10; i++) jb.accept(i, `s${i}`, false, 0);
    expect(jb.trimTo(3)).toBe(7);
    expect(jb.pull(1)).toEqual({ kind: 'play', seq: 7, data: 's7' });
  });
});
