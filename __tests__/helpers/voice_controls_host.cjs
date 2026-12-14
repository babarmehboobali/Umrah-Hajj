#!/usr/bin/env node
'use strict';

// Host-only behavior checks for the actual VoiceBubble source and its rendered onPress handlers.
// React hooks, native elements, stores, haptics and the audio engine are explicit boundaries.
// This does not render React Native, play audio, prove device layout, or test native audio routing.
// Run: node __tests__/helpers/voice_controls_host.cjs
// Negative control: ASTRA_VOICE_SOURCE=/absolute/pre-guard.tsx node __tests__/helpers/voice_controls_host.cjs
// Optional ASTRA_VOICE_RESULTS writes the complete JSON result to the specified path.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '../..');
const sourcePath = path.resolve(process.env.ASTRA_VOICE_SOURCE || path.join(root, 'src/components/chat/VoiceBubble.tsx'));
const source = fs.readFileSync(sourcePath, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  reportDiagnostics: true,
  fileName: sourcePath,
});
const syntaxErrors = (compiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
assert.equal(syntaxErrors.length, 0, 'VoiceBubble source must transpile without syntax errors');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const sameDeps = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const plain = value => JSON.parse(JSON.stringify(value));

// A deliberately small hook host: state/ref identity survives explicit render commits;
// effects run after commit and clean up on unmount. Event handlers retain render closures.
// Calling an old handler twice before flush is intentional: disabled UI alone cannot close that interval.
function createHookHost() {
  const slots = [];
  let cursor = 0, pendingEffects = [], dirty = true, component, props, tree, mounted = true;
  const afterUnmountStateWrites = [];
  const slot = kind => {
    const index = cursor++;
    if (!slots[index]) slots[index] = { kind };
    assert.equal(slots[index].kind, kind, 'hook order changed between renders');
    return [slots[index], index];
  };
  const hooks = {
    useState(initial) {
      const [state, index] = slot('state');
      if (!state.initialized) {
        state.initialized = true;
        state.value = typeof initial === 'function' ? initial() : initial;
        state.set = value => {
          if (!mounted) { afterUnmountStateWrites.push(index); return; }
          const next = typeof value === 'function' ? value(state.value) : value;
          if (!Object.is(next, state.value)) { state.value = next; dirty = true; }
        };
      }
      return [state.value, state.set];
    },
    useRef(initial) {
      const [state] = slot('ref');
      if (!state.value) state.value = { current: initial };
      return state.value;
    },
    useMemo(make, deps) {
      const [state] = slot('memo');
      if (!state.initialized || !sameDeps(state.deps, deps)) {
        state.value = make(); state.deps = deps; state.initialized = true;
      }
      return state.value;
    },
    useEffect(effect, deps) {
      const [state] = slot('effect');
      if (!state.initialized || !sameDeps(state.deps, deps)) {
        state.deps = deps; state.initialized = true;
        pendingEffects.push(() => { state.cleanup?.(); state.cleanup = effect(); });
      }
    },
  };
  const host = {
    hooks, afterUnmountStateWrites,
    mount(fn, input) { component = fn; props = input; host.flush(); },
    invalidate() { if (mounted) dirty = true; },
    flush() {
      let renders = 0;
      while (mounted && dirty) {
        assert.ok(++renders <= 20, 'hook host detected an unexpected render loop');
        dirty = false; cursor = 0; pendingEffects = [];
        tree = component(props);
        for (const effect of pendingEffects) effect();
      }
      return tree;
    },
    get tree() { return tree; },
    unmount() {
      if (!mounted) return;
      mounted = false;
      for (const state of slots) if (state.kind === 'effect') state.cleanup?.();
    },
  };
  return host;
}

function descendants(node, predicate, out = []) {
  if (Array.isArray(node)) { for (const child of node) descendants(child, predicate, out); return out; }
  if (!node || typeof node !== 'object') return out;
  if (predicate(node)) out.push(node);
  descendants(node.props?.children, predicate, out);
  return out;
}

function fixture(options = {}) {
  const host = createHookHost();
  const msg = { id: 'voice-host-check', voiceUri: 'file:///voice.wav', opusUri: 'file:///voice.opus', opusBase64: 'host-payload', voiceDurationSec: 42 };
  const calls = { toggle: [], rate: [], markPlayed: [], alert: [], selection: 0, impact: 0, unsubscribed: 0 };
  const listeners = new Set();
  const deferredWork = [];
  const toggleQueue = [], rateQueue = [];
  let playback = { id: options.active ? msg.id : null, playing: !!options.active, positionSec: 0, durationSec: 42 };
  const engine = {
    lastIssue: undefined,
    getPlayback: () => playback,
    subscribePlayback(cb) {
      listeners.add(cb); cb(playback);
      return () => { listeners.delete(cb); calls.unsubscribed++; };
    },
    toggleMessage(...args) { calls.toggle.push(args); return toggleQueue.length ? toggleQueue.shift()() : Promise.resolve(true); },
    setPlaybackRate(rate) { calls.rate.push(rate); return rateQueue.length ? rateQueue.shift()() : Promise.resolve(); },
  };
  if (options.noRateApi) delete engine.setPlaybackRate;
  const colors = { gold: '#D0A857', inkOnGold: '#111111', surface: '#FFFFFF', border: '#777777', emerald: '#08734B', textMuted: '#555555', textPrimary: '#111111', cyan: '#09757D' };
  const extras = { platinum: '#DDDDDD', bubbleInText: '#111111', bubbleOutText: '#FFFFFF', surfaceGlass: '#EEEEEE', primarySoft: '#EEEEEE' };
  const strings = {
    voiceTitle: 'Voice message', voicePlaybackFailed: 'Playback failed', voicePlayA11y: 'Play', voicePauseA11y: 'Pause',
    voiceDurationProgress: '{current}/{total}', voiceDurationTotal: '{total}',
    voiceDurationProgressA11y: '{current} of {total}', voiceDurationTotalA11y: '{total} seconds',
    voiceOutputEarpiece: 'Earpiece', voiceOutputSpeaker: 'Speaker', voiceUnplayedA11y: 'Unplayed',
  };
  const chat = {
    played: {},
    markPlayed(id) { calls.markPlayed.push(id); chat.played[id] = true; host.invalidate(); },
  };
  const jsx = (type, props, key) => ({ type, props: props || {}, key });
  const dependencies = {
    react: host.hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity', ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: value => value }, Alert: { alert: (...args) => calls.alert.push(args) } },
    '@/components/ui/Icon': { Ionicons: 'Ionicons' },
    '@/utils/haptics': { selectionAsync: async () => { calls.selection++; }, impactAsync: async () => { calls.impact++; }, ImpactFeedbackStyle: { Light: 'Light' } },
    '@/engines/AudioVoiceEngine': { audioVoiceEngine: engine, VOICE_ISSUE_TEXT: { decode_failed: 'Cannot decode this voice message' } },
    '@/store/useAppStore': { useAppStore: select => select({ language: 'en', voiceEarpiece: false }) },
    '@/store/useChatStore': { useChatStore: select => select(chat) },
    '@/mesh/ChatModel': { formatDuration: seconds => String(seconds) },
    '@/i18n/translations': { t: () => strings, isRtlLanguage: () => false },
    '@/theme/platinumTheme': { PlatinumTheme: { colors } },
    '@/theme/platinumTokens': { PlatinumExtras: extras },
    '@/theme/usePlatinum': { usePlatinum: () => ({ c: colors, x: extras, minTap: 48 }) },
    '@/i18n/communicationUi': { communicationUi: () => ({ speed: 'Speed' }) },
  };
  const loaded = { exports: {} };
  vm.runInNewContext(compiled.outputText, {
    module: loaded, exports: loaded.exports,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `unexpected dependency: ${name}`);
      return dependencies[name];
    },
  }, { filename: sourcePath, timeout: 2000 });
  host.mount(loaded.exports.VoiceBubble, { msg, mine: false });
  const api = {
    host, msg, calls, engine, strings, listeners,
    controls() {
      const buttons = descendants(host.tree, node => node.type === 'TouchableOpacity');
      assert.equal(buttons.length, 2, 'actual voice UI must expose play and speed controls');
      return { play: buttons[0], speed: buttons[1] };
    },
    press(kind) { return api.controls()[kind].props.onPress(); },
    speed() { return api.controls().speed.props.accessibilityLabel; },
    pending(kind) {
      const item = deferred(); deferredWork.push(item);
      (kind === 'toggle' ? toggleQueue : rateQueue).push(() => item.promise);
      return item;
    },
    answer(kind, value) { (kind === 'toggle' ? toggleQueue : rateQueue).push(() => Promise.resolve(value)); },
    emit(next) { playback = { ...playback, ...next }; for (const listener of listeners) listener(playback); host.flush(); },
    ready() {
      for (const node of Object.values(api.controls())) {
        assert.notEqual(node.props.disabled, true, 'control remains disabled');
        assert.notEqual(node.props.accessibilityState?.busy, true, 'control remains busy');
      }
      assert.equal(descendants(host.tree, node => node.type === 'ActivityIndicator').length, 0, 'spinner remains after work finishes');
    },
    busy() {
      host.flush();
      for (const node of Object.values(api.controls())) {
        assert.equal(node.props.disabled, true, 'both controls must disable during work');
        assert.equal(node.props.accessibilityState?.disabled, true, 'disabled state must be accessible');
        assert.equal(node.props.accessibilityState?.busy, true, 'pending state must be accessible');
      }
      assert.equal(descendants(host.tree, node => node.type === 'ActivityIndicator').length, 1, 'one loading indicator is shown');
    },
    async tick() { await new Promise(resolve => setImmediate(resolve)); host.flush(); },
    async dispose() {
      host.unmount();
      for (const item of deferredWork) item.resolve(false);
      await api.tick();
    },
  };
  return api;
}

const cases = [];
const check = (name, options, run) => cases.push({ name, options, run });

check('mount subscribes but never starts playback', {}, async f => {
  assert.equal(f.calls.toggle.length, 0); assert.equal(f.calls.rate.length, 0);
  assert.equal(f.calls.markPlayed.length, 0); assert.equal(f.listeners.size, 1);
  assert.equal(f.controls().play.props.accessibilityLabel, 'Play'); f.ready();
});

check('duplicate play taps before and after commit create only one engine operation', {}, async f => {
  const work = f.pending('toggle'); const staleHandler = f.controls().play.props.onPress;
  staleHandler(); staleHandler();
  assert.equal(f.calls.toggle.length, 1, 'same-frame taps must be coalesced');
  f.host.flush(); staleHandler(); f.press('speed');
  assert.equal(f.calls.toggle.length, 1); assert.equal(f.calls.rate.length, 0);
  assert.equal(f.calls.selection, 1); assert.equal(f.calls.impact, 0);
  assert.deepEqual(plain(f.calls.toggle[0]), [f.msg.id, { voiceUri: f.msg.voiceUri, opusUri: f.msg.opusUri, opusBase64: f.msg.opusBase64, durationSec: 42 }]);
  work.resolve(true); await f.tick();
  assert.deepEqual(f.calls.markPlayed, [f.msg.id]); f.ready();
});

check('pending play exposes disabled/busy states and spinner then clears them', {}, async f => {
  const work = f.pending('toggle'); f.press('play'); f.busy();
  assert.equal(f.calls.markPlayed.length, 0);
  work.resolve(true); await f.tick(); f.ready();
  assert.equal(f.calls.markPlayed.length, 1);
});

check('a rejected toggle reports one error, marks nothing, and allows retry', {}, async f => {
  const work = f.pending('toggle'); f.press('play'); work.reject(new Error('host toggle rejection'));
  await f.tick();
  assert.deepEqual(f.calls.alert, [['Voice message', 'Playback failed']]);
  assert.equal(f.calls.markPlayed.length, 0); f.ready();
  f.press('play'); await f.tick();
  assert.equal(f.calls.toggle.length, 2); assert.deepEqual(f.calls.markPlayed, [f.msg.id]); f.ready();
});

check('false toggle preserves the engine issue and permits a successful retry', {}, async f => {
  f.engine.lastIssue = 'decode_failed'; f.answer('toggle', false); f.press('play'); await f.tick();
  assert.deepEqual(f.calls.alert, [['Voice message', 'Cannot decode this voice message']]);
  assert.equal(f.calls.markPlayed.length, 0); f.ready();
  f.press('play'); await f.tick(); assert.deepEqual(f.calls.markPlayed, [f.msg.id]);
});

check('unmount during a pending toggle suppresses success side effects and unsubscribes', {}, async f => {
  const work = f.pending('toggle'); f.press('play'); f.host.unmount();
  work.resolve(true); await f.tick();
  assert.equal(f.calls.markPlayed.length, 0, 'an unmounted bubble must not mark playback');
  assert.equal(f.calls.rate.length, 0); assert.equal(f.calls.alert.length, 0);
  assert.equal(f.host.afterUnmountStateWrites.length, 0); assert.equal(f.listeners.size, 0); assert.equal(f.calls.unsubscribed, 1);
});

check('unmount during a rejected toggle suppresses stale alerts and state writes', {}, async f => {
  const work = f.pending('toggle'); f.press('play'); f.host.unmount();
  work.reject(new Error('host rejection after unmount')); await f.tick();
  assert.equal(f.calls.alert.length, 0, 'no playback alert after unmount');
  assert.equal(f.calls.markPlayed.length, 0); assert.equal(f.host.afterUnmountStateWrites.length, 0);
  assert.equal(f.listeners.size, 0);
});

check('idle speed cycles 1 to 1.5 to 2 to 1 without playing audio', {}, async f => {
  assert.equal(f.speed(), 'Speed: 1×');
  for (const speed of [1.5, 2, 1]) { f.press('speed'); await f.tick(); assert.equal(f.speed(), `Speed: ${speed}×`); f.ready(); }
  assert.equal(f.calls.toggle.length, 0); assert.equal(f.calls.rate.length, 0); assert.equal(f.calls.markPlayed.length, 0);
});

check('selected speed is applied after playback starts and remains guarded until rate settles', {}, async f => {
  f.press('speed'); await f.tick(); assert.equal(f.speed(), 'Speed: 1.5×');
  const toggle = f.pending('toggle'), rate = f.pending('rate'); f.press('play');
  assert.equal(f.calls.rate.length, 0, 'rate must wait for successful toggle');
  toggle.resolve(true); await f.tick(); assert.deepEqual(f.calls.rate, [1.5]); f.busy();
  f.press('play'); f.press('speed');
  assert.equal(f.calls.toggle.length, 1, 'rate application remains part of the pending operation');
  assert.deepEqual(f.calls.rate, [1.5]);
  rate.resolve(); await f.tick(); f.ready(); assert.equal(f.speed(), 'Speed: 1.5×');
});

check('active speed changes lock both handlers and commit the label after success', { active: true }, async f => {
  const work = f.pending('rate'); const speedHandler = f.controls().speed.props.onPress;
  speedHandler(); speedHandler(); f.press('play');
  assert.deepEqual(f.calls.rate, [1.5], 'duplicate speed taps must not race');
  assert.equal(f.calls.toggle.length, 0); f.busy();
  assert.equal(f.speed(), 'Speed: 1×', 'rate label must describe the last successful rate');
  work.resolve(); await f.tick(); assert.equal(f.speed(), 'Speed: 1.5×'); f.ready();
});

check('rejected active speed leaves the old label and retries the same next rate', { active: true }, async f => {
  const work = f.pending('rate'); f.press('speed'); work.reject(new Error('host rate rejection')); await f.tick();
  assert.equal(f.speed(), 'Speed: 1×', 'failed rate must not become the visible selected rate');
  assert.deepEqual(f.calls.alert, [['Voice message', 'Playback failed']]); f.ready();
  f.press('speed'); await f.tick();
  assert.deepEqual(f.calls.rate, [1.5, 1.5]); assert.equal(f.speed(), 'Speed: 1.5×'); f.ready();
});

check('successful active speed cycles are sent to the engine in order', { active: true }, async f => {
  for (const speed of [1.5, 2, 1]) { f.press('speed'); await f.tick(); assert.equal(f.speed(), `Speed: ${speed}×`); }
  assert.deepEqual(f.calls.rate, [1.5, 2, 1]); assert.equal(f.calls.toggle.length, 0); f.ready();
});

check('unmount during a successful speed change causes no later local state write', { active: true }, async f => {
  const work = f.pending('rate'); f.press('speed'); f.host.unmount(); work.resolve(); await f.tick();
  assert.equal(f.host.afterUnmountStateWrites.length, 0); assert.equal(f.calls.alert.length, 0); assert.equal(f.listeners.size, 0);
});

check('unmount during a rejected speed change suppresses the stale alert', { active: true }, async f => {
  const work = f.pending('rate'); f.press('speed'); f.host.unmount(); work.reject(new Error('host rate rejection after unmount')); await f.tick();
  assert.equal(f.calls.alert.length, 0, 'no rate alert after unmount'); assert.equal(f.host.afterUnmountStateWrites.length, 0);
});

check('a missing optional rate API does not break local speed selection', { active: true, noRateApi: true }, async f => {
  f.press('speed'); await f.tick(); assert.equal(f.speed(), 'Speed: 1.5×');
  assert.equal(f.calls.alert.length, 0); assert.equal(f.calls.toggle.length, 0); f.ready();
});

check('playback subscription controls Play/Pause without triggering another action', {}, async f => {
  f.emit({ id: f.msg.id, playing: true, positionSec: 3 });
  assert.equal(f.controls().play.props.accessibilityLabel, 'Pause');
  assert.equal(f.controls().play.props.accessibilityState.selected, true);
  f.emit({ playing: false });
  assert.equal(f.controls().play.props.accessibilityLabel, 'Play');
  assert.equal(f.controls().play.props.accessibilityState.selected, false);
  assert.equal(f.calls.toggle.length, 0); assert.equal(f.calls.rate.length, 0);
});

(async () => {
  const results = [];
  for (const test of cases) {
    let f;
    try {
      f = fixture(test.options); await test.run(f);
      results.push({ name: test.name, passed: true }); console.log(`PASS ${test.name}`);
    } catch (error) {
      results.push({ name: test.name, passed: false, error: error.message }); console.error(`FAIL ${test.name}: ${error.message}`);
    } finally {
      if (f) await f.dispose();
    }
  }
  const report = {
    scope: 'host-only actual component/handler behavior; not native rendering or audio-engine validation',
    source: sourcePath,
    sourceSha256: crypto.createHash('sha256').update(source).digest('hex'),
    runnerSha256: crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
    typescript: ts.version,
    passed: results.filter(test => test.passed).length,
    failed: results.filter(test => !test.passed).length,
    total: results.length,
    results,
  };
  if (process.env.ASTRA_VOICE_RESULTS) fs.writeFileSync(path.resolve(process.env.ASTRA_VOICE_RESULTS), JSON.stringify(report, null, 2) + '\n');
  console.log(`\n${report.passed}/${report.total} host behavior checks passed; ${report.failed} failed.`);
  console.log(`Source SHA-256: ${report.sourceSha256}`);
  if (report.failed) process.exitCode = 1;
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
