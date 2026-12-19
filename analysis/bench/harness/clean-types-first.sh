#!/usr/bin/env bash
# Run after clean-types.sh, in the same experimental tree.
set -euo pipefail
root=$PWD
analysis=$(cd "$(dirname "$0")/../.." && pwd)
export BENCH_HOME=$analysis/bench/harness BENCH_PROJECTS=$root/projects
. "$BENCH_HOME/lib/env.sh"
bench_project ms
out=$root/clean-runs
test -s "$out/original.snapshot"
test -d "$out/old-core"
mkdir -m 700 "$out/initial"
cd "$PROJECT_DIR"
git diff --quiet
core=node_modules/mootant/dist/core
# Guard against editing any of the original hard-linked dependency files.
test ! "$core/run-mutants.js" -ef "$out/old-core/run-mutants.js"
cmd=(node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose)
date -u
for round in 1 2 3; do
  order=(base probe)
  if [[ $round == 2 ]]; then order=(probe base); fi
  for mode in "${order[@]}"; do
    result=$out/initial/$mode.$round
    export MOOTANT_REVIEW_PRIVATE_MANIFEST=$result.snapshot
    for dir in node_modules/.cache/mootant node_modules/.vite node_modules/.vitest reports/bench; do
      if [[ -d "$dir" ]]; then mv "$dir" "$(mktemp -d "$out/initial/prior-XXXXXX")/previous"; fi
    done
    source_dir=$root/dist/core
    if [[ $mode == base ]]; then source_dir=$out/old-core; fi
    cp "$source_dir/run-mutants.js" "$core/"
    cp "$source_dir/typecheck/"{check-survivor-types,create-type-checker}.js "$core/typecheck/"
    node "$BENCH_HOME/lib/measure.ts" "$result" "${cmd[@]}"
    mv "$result.partial" "$result.time"
    mv "$result.out" "$result.json"
    code=0
    node "$analysis/tools/compare-verdicts.mjs" "$out/seed.json" "$result.json" --strict --json > "$result.strict.json" || code=$?
    echo "$mode $round compare=$code"
    [[ $code -le 1 ]]
    test ! -e "$result.snapshot.hit"
    if [[ $mode == probe ]]; then test -s "$result.snapshot"; fi
  done
done
date -u
