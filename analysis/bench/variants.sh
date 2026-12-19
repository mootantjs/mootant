#!/usr/bin/env bash
set -eu
root=$PWD
analysis=$(cd "$(dirname "$0")/.." && pwd)
for variant in scale lazy hash; do
  (
    cd "$variant"
    bash "$analysis/architecture/verdicts.sh" "$root/variant-$variant"
    if [[ $variant != scale ]]; then
      for runner in node-test jest mocha vitest; do
        node "$analysis/tools/compare-verdicts.mjs" "$root/variant-scale/$runner.json" "$root/variant-$variant/$runner.json" --strict
      done
    fi
  )
done
