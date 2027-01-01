#!/usr/bin/env bash
# Assemble the site into _site/: the frontend from this repo plus data files
# from the two model repos. Their own HTML pages are not copied.
#
#   scripts/build.sh [NFL_DATA] [MADNESS_DATA]
#
# With no arguments, uses the sibling checkouts in this folder (local preview).
# CI passes the sparse-checkout paths instead. Preview with:
#   scripts/build.sh && python3 -m http.server -d _site 8000
set -euo pipefail
cd "$(dirname "$0")/.."

nfl="${1:-nfl/nfl-player-projections/docs/data}"
madness="${2:-madness/march-madness-forecaster/docs/data}"

for d in "$nfl" "$madness"; do
  [ -d "$d" ] || { echo "missing: $d" >&2; exit 1; }
done

rm -rf _site
mkdir -p _site/data/nfl _site/data/madness
cp index.html app.css app.js 404.html .nojekyll _site/
cp "$nfl"/weekly_*.json _site/data/nfl/
# Optional: weekly-retrained results (see docs/walkforward.md).
for f in "$nfl"/walkforward_*.json; do
  [ -e "$f" ] && cp "$f" _site/data/nfl/
done
cp "$madness"/ml_backtest.json _site/data/madness/
echo "built _site/ ($(du -sh _site | cut -f1))"
