#!/usr/bin/env bash
# Run after mootant-edit-fresh.sh, in the same independent comparison tree.
# Keep a single environment between warm-up and all reuse attempts.
set -euo pipefail
root=$PWD
export BENCH_HOME=$(cd "$(dirname "$0")" && pwd) BENCH_PROJECTS=$root/projects
. "$BENCH_HOME/lib/env.sh"
bench_project "${1:?project name}"
[[ $NAME == ms || $NAME == sprintf ]]
out=$root/runs
test -s "$out/m-fresh.json"
cd "$PROJECT_DIR"
git diff --quiet
git apply --check "$PROJECT_CONF/edit.patch"
sha256sum --check "$out/checksums"
cache=node_modules/.cache/mootant
unset REVIEW_DRY_MEASURE
cmd=(node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose)
function measure_point() {
  local mode=$1 n=$2
  local result=$out/steady-$mode.$n reference=$out/steady-seed.1.json
  local args=("${cmd[@]}")
  for dir in "$cache" node_modules/.vite node_modules/.vitest reports/bench; do
    if [[ -d "$dir" ]]; then mv "$dir" "$(mktemp -d "$out/prior-XXXXXX")/previous"; fi
  done
  if [[ $mode != seed ]]; then
    mkdir -p node_modules/.cache
    cp -a "$out/steady.cache" "$cache"
  fi
  if [[ $mode == edit ]]; then
    args+=(--incremental)
    reference=$out/m-fresh.json
  fi
  if [[ $mode == env ]]; then
    REVIEW_DRY_MEASURE=changed node "$BENCH_HOME/lib/measure.ts" "$result" "${args[@]}"
  else
    node "$BENCH_HOME/lib/measure.ts" "$result" "${args[@]}"
  fi
  mv "$result.partial" "$result.time"
  mv "$result.out" "$result.json"
  if [[ $mode == seed ]]; then
    cp -a "$cache" "$out/steady.cache"
    return
  fi
  local code=0
  node "$BENCH_HOME/../../tools/compare-verdicts.mjs" "$reference" "$result.json" --strict --json \
    > "$result.strict.json" || code=$?
  echo "$NAME $mode.$n compare=$code"
  [[ $code -le 1 ]]
}
date -u
test ! -d "$out/steady.cache"
measure_point seed 1
for i in 1 2 3; do
  order=(warm env)
  if [[ $i == 2 ]]; then order=(env warm); fi
  for mode in "${order[@]}"; do
    measure_point "$mode" "$i"
  done
done
git apply "$PROJECT_CONF/edit.patch"
trap 'git apply -R "$PROJECT_CONF/edit.patch"' EXIT
for i in 1 2 3; do
  measure_point edit "$i"
done
date -u
