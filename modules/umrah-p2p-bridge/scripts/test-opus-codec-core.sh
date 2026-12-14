#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILD="${ROAMMESH_OPUS_TEST_BUILD:-$ROOT/build/host-opus-test}"
mkdir -p "$BUILD"

CFLAGS=(-I"$ROOT/shared")
LIBS=()
if [[ -n "${OPUS_INCLUDE_DIR:-}" || -n "${OPUS_LIBRARY:-}" ]]; then
  [[ -n "${OPUS_INCLUDE_DIR:-}" && -n "${OPUS_LIBRARY:-}" ]] || { echo "Set both OPUS_INCLUDE_DIR and OPUS_LIBRARY" >&2; exit 2; }
  CFLAGS+=(-I"$OPUS_INCLUDE_DIR")
  LIBS+=("$OPUS_LIBRARY")
elif command -v pkg-config >/dev/null 2>&1 && pkg-config --exists opus; then
  read -r -a EXTRA_CFLAGS <<< "$(pkg-config --cflags opus)"
  read -r -a EXTRA_LIBS <<< "$(pkg-config --libs opus)"
  CFLAGS+=("${EXTRA_CFLAGS[@]}")
  LIBS+=("${EXTRA_LIBS[@]}")
elif [[ -f /opt/homebrew/include/opus/opus.h && -f /opt/homebrew/lib/libopus.dylib ]]; then
  CFLAGS+=(-I/opt/homebrew/include)
  LIBS+=(-Wl,-rpath,/opt/homebrew/lib /opt/homebrew/lib/libopus.dylib)
elif [[ -f /usr/local/include/opus/opus.h && -f /usr/local/lib/libopus.dylib ]]; then
  CFLAGS+=(-I/usr/local/include)
  LIBS+=(-Wl,-rpath,/usr/local/lib /usr/local/lib/libopus.dylib)
elif [[ -f /usr/include/opus/opus.h ]]; then
  LIBS+=(-lopus)
else
  echo "libopus not found; set OPUS_INCLUDE_DIR and OPUS_LIBRARY" >&2
  exit 2
fi

clang++ -std=c++17 -Wall -Wextra -Werror -pedantic -fsanitize=address,undefined -fno-omit-frame-pointer \
  "${CFLAGS[@]}" "$ROOT/tests/opus_codec_core_test.cpp" "${LIBS[@]}" -o "$BUILD/opus_codec_core_test"
"$BUILD/opus_codec_core_test"
