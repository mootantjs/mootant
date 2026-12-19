#!/usr/bin/env bash
# Check the regular cache path. Picking an id would disable the snapshot.
set -euo pipefail
out=$PWD/repeat-cache
mkdir -p "$out"
measure=$PWD/bench/harness/lib/measure.ts
for i in 0 1 2 3 4 5; do
  order=(control hash)
  if (( i % 2 == 0 ));then order=(hash control);fi
  for v in "${order[@]}"; do
    (
      cd "replay-$v"
      node "$measure" "$out/run-$v-$i" node bin/mootant.js run core/identity/assert-unique-ids.ts --config mootant.git.config.ts --concurrency 1 --json --verbose --all
    )
  done
done
