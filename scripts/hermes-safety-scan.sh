#!/usr/bin/env bash
# Hermes-safety static scan (v11.2.0). Fails on APIs that crash or misbehave on Hermes / React Native:
# Web Crypto subtle, Node crypto, noble randomPrivateKey (no CSPRNG), structuredClone, Intl.Segmenter,
# Math.random near keys/nonces, unguarded Buffer, and polyfills not loaded first in index.js.
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0
chk() { local name="$1"; shift; local hits; hits=$("$@" 2>/dev/null || true); if [[ -n "$hits" ]]; then echo "[FAIL] $name"; echo "$hits" | head -20; fail=$((fail+1)); else echo "[PASS] $name"; fi; }
SRC=(src app)
EXC='--glob=!**/i18n/locales/** --glob=!**/polyfills*'
chk "no crypto.subtle"            rg -n $EXC 'crypto\.subtle' "${SRC[@]}"
chk "no Node crypto"              rg -n $EXC "require\(['\"]crypto['\"]\)|from ['\"]crypto['\"]" "${SRC[@]}"
chk "no noble randomPrivateKey"   rg -n $EXC 'randomPrivateKey\(' "${SRC[@]}"
chk "no structuredClone"          rg -n $EXC 'structuredClone\(' "${SRC[@]}"
chk "no Intl.Segmenter"           rg -n $EXC 'Intl\.Segmenter' "${SRC[@]}"
chk "no Math.random for secrets"  rg -n -i $EXC 'Math\.random\(\).*(key|nonce|secret|salt|iv\b)' "${SRC[@]}"
chk "Buffer guarded" bash -c 'for f in $(rg -l --glob "!**/i18n/locales/**" "\bBuffer\.from\(" src app); do grep -qE "typeof Buffer !== .undefined.|typeof btoa === .function.|typeof atob === .function." "$f" || echo "$f"; done'
chk "polyfills load before expo-router" bash -c 'p=$(grep -n "./src/polyfills" index.js | cut -d: -f1 | head -1); r=$(grep -n "expo-router/entry" index.js | cut -d: -f1 | head -1); [[ -n "$p" && -n "$r" && "$p" -lt "$r" ]] || echo "index.js order wrong"'
echo "=== $fail failure(s) ==="
exit $fail
