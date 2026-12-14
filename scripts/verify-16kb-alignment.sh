#!/usr/bin/env bash
set -euo pipefail
ARTIFACT="${1:-android/app/build/outputs/bundle/release/app-release.aab}"
[ -f "${ARTIFACT}" ] || { echo "Artifact not found: ${ARTIFACT}"; exit 1; }
OBJDUMP="$(command -v llvm-objdump || true)"
[ -z "${OBJDUMP}" ] && [ -n "${ANDROID_HOME:-}" ] && OBJDUMP="$(find "${ANDROID_HOME}/ndk" -name llvm-objdump 2>/dev/null | sort -V | tail -n 1 || true)"
[ -n "${OBJDUMP}" ] || { echo "llvm-objdump not found"; exit 1; }
TMP_DIR="$(mktemp -d)"; trap 'rm -rf "${TMP_DIR}"' EXIT
unzip -q -o "${ARTIFACT}" '*.so' -d "${TMP_DIR}" || true
FAILURES=0; CHECKED=0
while IFS= read -r -d '' SO_FILE; do
  CHECKED=$((CHECKED + 1))
  if "${OBJDUMP}" -p "${SO_FILE}" | grep -E 'LOAD' | grep -qE 'align 2\*\*(14|15|16)'; then
    echo "  [PASS 16KB] ${SO_FILE#${TMP_DIR}/}"
  else
    echo "  [FAIL  4KB] ${SO_FILE#${TMP_DIR}/}"; FAILURES=$((FAILURES + 1))
  fi
done < <(find "${TMP_DIR}" -type f -name '*.so' -print0)
echo "Checked ${CHECKED} .so libraries. Failures: ${FAILURES}."
[ "${FAILURES}" -eq 0 ]
