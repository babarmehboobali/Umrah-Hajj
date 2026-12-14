#!/usr/bin/env bash
# Rebuilds the two offline city maps bundled in the app (build-time only; the app never downloads tiles).
#
# Output names and parameters match the shipped files read by src/engines/OfflineMapBootstrap.ts:
#   assets/maps/makkah_haram_z15.pmtiles    zoom 0-15, bbox 39.78,21.36,39.90,21.46
#   assets/maps/madinah_nabawi_z15.pmtiles  zoom 0-15, bbox 39.55,24.42,39.67,24.52
# (read from the PMTiles v3 headers of the shipped files; §99 step 3, A29 / U011 fixed the old z16 names).
#
# --with-corridor additionally writes hijaz_corridor_z12.pmtiles (Makkah-Madinah corridor, zoom 6-12). It is NOT
# bundled; it is a candidate for the planned downloadable map pack (packCatalog 'maps-hijaz-z16').
#
# Data: Protomaps basemap build of OpenStreetMap data, ODbL 1.0 (attribution "© OpenStreetMap contributors" is shown on
# the map). See OPEN_SOURCE_NOTICES.md.
set -euo pipefail
BUILD_DATE="${1:-20261119}"
WITH_CORRIDOR="${2:-}"
SOURCE_URL="https://build.protomaps.com/${BUILD_DATE}.pmtiles"
OUT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/assets/maps"
mkdir -p "${OUT_DIR}"
if ! command -v pmtiles >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then brew install protomaps/tap/pmtiles || brew install pmtiles
  else echo "Install go-pmtiles from https://github.com/protomaps/go-pmtiles/releases"; exit 1; fi
fi
pmtiles extract "${SOURCE_URL}" "${OUT_DIR}/makkah_haram_z15.pmtiles" --bbox=39.78,21.36,39.90,21.46 --minzoom=0 --maxzoom=15
pmtiles extract "${SOURCE_URL}" "${OUT_DIR}/madinah_nabawi_z15.pmtiles" --bbox=39.55,24.42,39.67,24.52 --minzoom=0 --maxzoom=15
if [ "${WITH_CORRIDOR}" = "--with-corridor" ]; then
  pmtiles extract "${SOURCE_URL}" "${OUT_DIR}/hijaz_corridor_z12.pmtiles" --bbox=39.00,21.15,40.10,24.75 --minzoom=6 --maxzoom=12
  echo "hijaz_corridor_z12.pmtiles is not bundled; do not commit it into assets/maps without a size review."
fi
ls -lh "${OUT_DIR}"/*.pmtiles
