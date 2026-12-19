#!/usr/bin/env bash
# Run in the clean baseline build, with an absolute output path outside the checkout.
set -euo pipefail
mkdir -p "$1"
date -u
for sample in 1 2 3; do
  node --cpu-prof --cpu-prof-dir="$1" --cpu-prof-name="core-$sample.cpuprofile" \
    bin/mootant.js list core --json > "$1/list.json"
done
date -u
python3 "$(dirname "$0")/profile.py" "$1"/core-{1,2,3}.cpuprofile > "$1/profile.tsv"
