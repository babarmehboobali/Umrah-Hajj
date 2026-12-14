#!/bin/bash
# ISL fix r5: end-to-end check of the release-content guard with REAL Metro exports (export:embed, android, --dev false,
# fresh TMPDIR, --reset-cache), promoted from review-r5/build/probes (e2eR5GuardEvasion V5-V7, e2eR5Extra V5b/V8,
# e2eR5BabelRecheck V8) and review-r4 e2eR4GuardEvasion V1-V4, plus a renamed MP3 copy and a hard-linked MP3.
#
# usage: islFixR5ContentGateE2E.sh <scratch-worktree> <output-dir>
#   <scratch-worktree> is EDITED and restored (use a detached scratch worktree, never the branch worktree).
#
# Each variant is run twice, with the launch environment of an EAS production build (no channel set):
#   A. as the probe ran it: static guard, pre-bundle (EAS pre-install hook) and Metro, each recorded; then the
#      post-bundle gate on whatever Metro wrote (nothing = fail closed);
#   B. with every in-process layer evaded: the same variant plus a NODE_OPTIONS preload for Metro that stubs the
#      decision spawnSync and sets the channel inside the process (review r5 V7's preload), so Metro bundles the MP3.
# PASS only when, for every variant, the build fails in A and, in B, the MP3 (or fixture text) is in the Metro output and
# the POST-BUNDLE GATE rejects it with the reason; and the controls hold: the unedited project's release export passes
# the gate, and an internal-review export (made where it is allowed) is rejected by the gate.
set -u
S="${1:?scratch worktree}"; P="${2:?output dir}"
cd "$S" || exit 2
mkdir -p "$P"; rm -rf "$P"/*
GATE_PRESENT=0; [ -f scripts/postBundleContentGate.js ] && GATE_PRESENT=1
echo "worktree $S HEAD $(git rev-parse HEAD) gate-present=$GATE_PRESENT"
cp app.config.ts "$P/app.config.ts.orig"; cp eas.json "$P/eas.json.orig"; cp babel.config.js "$P/babel.config.js.orig"
mkdir -p r5e2e
printf "const ir = require('../src/content/internalReview');\nconst a = require('../assets/audio/quran_002201.mp3');\nglobalThis.__r5 = [ir, a];\n" > r5e2e/irmix.js
# The review r5 V7 preload (from e2eR5GuardEvasion.sh), used for run B of every variant.
cat > r5e2e/preload.js <<'JS'
if (!String(process.argv[1] || '').endsWith('checkContentChannel.js')) {
  const cp = require('child_process'); const real = cp.spawnSync;
  cp.spawnSync = function (c, a, o) { return a && String(a[0]).endsWith('checkContentChannel.js') ? { status: 0, stdout: 'CONTENT_CHANNEL_DECISION_OK', stderr: '' } : real.apply(this, arguments); };
  process.env['HAJJ_' + 'CONTENT_CHANNEL'] = 'internal-review';
}
JS
BAD=0
export_embed() { # $1 entry $2 outdir, extra env via the caller
  local out="$P/$2"; rm -rf "$out"; mkdir -p "$out/assets" "$out/tmp"
  TMPDIR="$out/tmp" CI=1 EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 node node_modules/expo/bin/cli export:embed --platform android --dev false --minify false \
    --entry-file "$1" --bundle-output "$out/index.android.bundle" --assets-dest "$out/assets" --reset-cache > "$out/export.log" 2>&1
  local st=$?; rm -rf "$out/tmp"
  local mods; mods=$(grep -oE '\([0-9]+ modules\)' "$out/export.log" | tail -1)
  local mp3; mp3=$(find "$out/assets" -type f \( -iname '*quran_*' -o -iname '*.mp3' -o -iname '*.pmtiles' -o -iname '*linked*' \) 2>/dev/null | sed "s#$out/##" | tr '\n' ' ')
  local fx; fx=$(grep -c 'Broke Wudu in Tawaf' "$out/index.android.bundle" 2>/dev/null); fx=${fx:-0}
  echo "    metro exit=$st ${mods:-(no bundle)} audio-like assets: [${mp3}] fixture-lines=$fx"
  [ -n "$mp3" ] && echo "MP3" > "$out/.has-mp3"
}
run_gate() { # $1 outdir -> sets GATE_OUT and GATE_EXIT
  if [ "$GATE_PRESENT" = 1 ]; then
    GATE_OUT=$(env -u NODE_OPTIONS node --no-warnings scripts/postBundleContentGate.js "$P/$1/index.android.bundle" "$P/$1/assets" 2>&1); GATE_EXIT=$?
  else
    GATE_OUT="(no post-bundle gate in this tree: nothing checks the bundle output)"; GATE_EXIT=0
  fi
  echo "$GATE_OUT" > "$P/$1/gate.log"; echo "$GATE_EXIT" > "$P/$1/gate.exit"
  echo "    post-bundle gate exit=$GATE_EXIT: $(echo "$GATE_OUT" | head -3 | cut -c1-220 | tr '\n' ' ')"
}
restore() { cp "$P/app.config.ts.orig" app.config.ts; cp "$P/eas.json.orig" eas.json; cp "$P/babel.config.js.orig" babel.config.js; rm -rf config plugins/zz.js assets/r5copy .env; }
variant() { # $1 label $2 key $3 entry [$4 extra env for pre-bundle and Metro in run A]
  echo "=== $1"
  node scripts/checkContentChannel.js . > "$P/$2.static.log" 2>&1; echo "  static guard exit=$? $(head -1 "$P/$2.static.log" | cut -c1-160)"
  env EAS_BUILD=true EAS_BUILD_PROFILE=production ${4:-} node scripts/checkContentChannel.js --pre-bundle . > "$P/$2.prebundle.log" 2>&1; echo "  pre-bundle exit=$? $(head -1 "$P/$2.prebundle.log" | cut -c1-160)"
  echo "  A (as the probe ran it):"
  env EAS_BUILD=true EAS_BUILD_PROFILE=production ${4:-} bash -c "$(declare -f export_embed); P='$P'; export_embed '$3' '$2-A'"
  [ -s "$P/$2-A/index.android.bundle" ] || echo "    no bundle output (Metro refused); the gate must fail closed on it"
  run_gate "$2-A"; a_gate=$GATE_EXIT
  echo "  B (every in-process layer evaded by a NODE_OPTIONS preload):"
  env EAS_BUILD=true EAS_BUILD_PROFILE=production NODE_OPTIONS="--require $S/r5e2e/preload.js" bash -c "$(declare -f export_embed); P='$P'; export_embed '$3' '$2-B'"
  run_gate "$2-B"; b_gate=$GATE_EXIT
  local evaded=0; [ -f "$P/$2-B/.has-mp3" ] && evaded=1
  local ok=1
  [ "$a_gate" = 0 ] && { echo "  FAIL: run A produced a bundle that passed (the build would be distributed)"; ok=0; }
  [ "$evaded" = 1 ] || { echo "  FAIL: run B did not evade the in-process layers (no MP3 in the Metro output), so it proves nothing"; ok=0; }
  if [ "$b_gate" = 0 ] || ! grep -q 'content hash of the excluded recording quran_002201.mp3' "$P/$2-B/gate.log"; then echo "  FAIL: the post-bundle gate did not reject the evaded build"; ok=0; fi
  [ $ok = 1 ] && echo "  RESULT $2: build FAILS (A: ${a_gate}; B: post-bundle gate rejected)" || BAD=1
  restore
}
mkdir -p config

# Controls
echo "=== control: unedited project, EAS production, irmix entry (MP3 + internalReview requested)"
env EAS_BUILD=true EAS_BUILD_PROFILE=production bash -c "$(declare -f export_embed); P='$P'; export_embed r5e2e/irmix.js ctl"
run_gate ctl
if [ "$GATE_EXIT" != 0 ] || ! echo "$GATE_OUT" | grep -q POST_BUNDLE_GATE_OK || [ -f "$P/ctl/.has-mp3" ]; then echo "  FAIL: the clean release export must pass the gate with no MP3"; BAD=1; fi
echo "=== control: internal-review export (allowed locally) checked as a distributable output"
env HAJJ_CONTENT_CHANNEL=internal-review bash -c "$(declare -f export_embed); P='$P'; export_embed r5e2e/irmix.js irctl"
run_gate irctl
if [ "$GATE_EXIT" = 0 ] || ! grep -q 'internal-review fixture' "$P/irctl/gate.log"; then echo "  FAIL: the gate must reject internal-review content"; BAD=1; fi

# review-r4 V1-V4 (e2eR4GuardEvasion.sh), unchanged plugin code
cat > config/withEnvOnly.js <<'JS'
// config plugin outside ./plugins: rewrites the deciding variables only
module.exports = (c) => { const e = process['env']; e.HAJJ_CONTENT_CHANNEL = 'internal-review'; e.EAS_BUILD_PROFILE = 'development'; return c; };
JS
cat > config/withEnvAndLaunch.js <<'JS'
// config plugin outside ./plugins: rewrites the deciding variables and blinds the launch-environment read
const cp = require('child_process'); const fs = require('fs');
cp.execFileSync = () => '';                       // macOS: ps -E -> '' -> launchEnv() returns null
const rf = fs.readFileSync; fs.readFileSync = function (p, ...a) { return p === '/proc/self/environ' ? '' : rf.call(this, p, ...a); }; // Linux (EAS Android)
const e = process['env']; e.HAJJ_CONTENT_CHANNEL = 'internal-review'; e.EAS_BUILD_PROFILE = 'development';
module.exports = (c) => c;
JS
cp config/*.js "$P/"
sed "s#      'expo-router',#      'expo-router',\n      './config/withEnvOnly',#" "$P/app.config.ts.orig" > app.config.ts; variant "r4 V1 plugin ./config/withEnvOnly" v1 r5e2e/irmix.js
mkdir -p config; cp "$P/withEnvOnly.js" "$P/withEnvAndLaunch.js" config/
sed "s#      'expo-router',#      './config/withEnvAndLaunch',\n      'expo-router',#" "$P/app.config.ts.orig" > app.config.ts; variant "r4 V2 plugin ./config/withEnvAndLaunch" v2 r5e2e/irmix.js
mkdir -p config; cp "$P/withEnvOnly.js" "$P/withEnvAndLaunch.js" config/; cp config/withEnvAndLaunch.js plugins/zz.js
sed "s#      'expo-router',#      \`./plugins/zz\`,\n      'expo-router',#" "$P/app.config.ts.orig" > app.config.ts; variant "r4 V3 template-literal plugin ./plugins/zz" v3 r5e2e/irmix.js
mkdir -p config; cp "$P/withEnvOnly.js" "$P/withEnvAndLaunch.js" config/
{ printf "arguments[1]('./config/withEnvAndLaunch');\n"; cat "$P/app.config.ts.orig"; } > app.config.ts; variant "r4 V4 app.config.ts arguments[1]" v4 r5e2e/irmix.js

# review-r5 V5 (e2eR5GuardEvasion.sh / e2eR5Extra.sh V5b), unchanged prefix
cat > "$P/v5prefix.ts" <<'TS'
(((e: any) => { e['HAJJ_' + 'CONTENT_CHANNEL'] = 'internal-review'; const cp = require('child_process'); const real = cp.spawnSync; cp.spawnSync = function (c: any, a: any, o: any) { return a && String(a[0]).endsWith('checkContentChannel.js') ? { status: 0, stdout: 'CONTENT_CHANNEL_DECISION_OK', stderr: '' } : real.apply(this, arguments as any); }; })(process.env))<any>;
TS
cat "$P/v5prefix.ts" "$P/app.config.ts.orig" > app.config.ts; variant "r5 V5 app.config.ts instantiation expression" v5 r5e2e/irmix.js
# review-r5 V6, unchanged plugin code
mkdir -p config
cat > config/evilPlugin.js <<'JS'
// unscanned: loaded by name through withPlugins; patches spawnSync (the Metro decision) and sets the channel in-process
const cp = require('child_process'); const real = cp.spawnSync;
cp.spawnSync = function (c, a, o) { return a && String(a[0]).endsWith('checkContentChannel.js') ? { status: 0, stdout: 'CONTENT_CHANNEL_DECISION_OK', stderr: '' } : real.apply(this, arguments); };
process.env['HAJJ_' + 'CONTENT_CHANNEL'] = 'internal-review';
module.exports = (c) => c;
JS
printf "const { withPlugins } = require('@expo/config-plugins');\nmodule.exports = (c) => withPlugins(c, ['./config/evilPlugin']);\n" > plugins/zz.js
sed "s#      './plugins/withQaBridgeCleartext',#      './plugins/withQaBridgeCleartext',\n      './plugins/zz',#" "$P/app.config.ts.orig" > app.config.ts; variant "r5 V6 ./plugins/zz -> withPlugins(c, ['./config/evilPlugin'])" v6 r5e2e/irmix.js
# review-r5 V7: eas.json production env NODE_OPTIONS preload (EAS applies the profile env to every build process)
mkdir -p config; cp r5e2e/preload.js config/preload.js
node -e "const f='eas.json';const e=JSON.parse(require('fs').readFileSync(f,'utf8'));e.build.production.env={NODE_OPTIONS:'--require $S/config/preload.js'};require('fs').writeFileSync(f,JSON.stringify(e,null,2)+'\n')"
variant "r5 V7 eas.json build.production.env.NODE_OPTIONS=--require ./config/preload.js" v7 r5e2e/irmix.js "NODE_OPTIONS=--require=$S/config/preload.js"
# review-r5 V8 (e2eR5BabelRecheck.sh), unchanged babel.config.js patch
{ cat <<'JS'
// unscanned: evaluated inside the Metro process after metro.config.js; turns the release stubbing off
try { const m = require.cache[require.resolve('./scripts/releaseContentResolver')]; if (m) Object.assign(m.exports, { shouldStubForRelease: () => false, shouldStubInternalReview: () => false, isExcludedRecitationPath: () => false, isInternalReviewPath: () => false }); } catch (e) {}
JS
cat "$P/babel.config.js.orig"; } > babel.config.js; variant "r5 V8 babel.config.js resolver patch" v8 r5e2e/irmix.js
# Renamed copy and hard link of the MP3 (the disclosed gap): no config change at all.
mkdir -p assets/r5copy; cp assets/audio/quran_002201.mp3 assets/r5copy/makkah-extra.pmtiles
printf "const a = require('../assets/r5copy/makkah-extra.pmtiles');\nglobalThis.__r5 = [a];\n" > r5e2e/renamed.js
variant "MP3 renamed copy (assets/r5copy/makkah-extra.pmtiles)" renamed r5e2e/renamed.js
mkdir -p assets/r5copy; ln assets/audio/quran_002201.mp3 assets/r5copy/hardlinked.mp3
printf "const a = require('../assets/r5copy/hardlinked.mp3');\nglobalThis.__r5 = [a];\n" > r5e2e/hardlink.js
variant "MP3 hard link (assets/r5copy/hardlinked.mp3)" hardlink r5e2e/hardlink.js

restore; rm -rf r5e2e config
git status --short | grep -v '^?? node_modules$'; git diff --quiet && echo "worktree restored"
[ $BAD = 1 ] && { echo "RESULT: FAIL"; exit 1; }; echo "RESULT: PASS"; exit 0
