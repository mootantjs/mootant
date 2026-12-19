#!/usr/bin/env bash
# Linux. Fresh experiment worktree with the dynamic test patch already built.
set -euo pipefail
bench=$(realpath "$1")
root=$PWD
analysis=$(cd "$(dirname "$0")/../.." && pwd)
export BENCH_HOME=$analysis/bench/harness BENCH_PROJECTS=$root/projects
. "$BENCH_HOME/lib/env.sh"
bench_project sprintf
out=$root/dynamic-runs
test ! -e "$out"
mkdir -m 700 "$out"
mkdir -p "$root/projects"
git clone --no-hardlinks --quiet --single-branch --branch bench/base "$bench/projects/sprintf" "$PROJECT_DIR"
cd "$PROJECT_DIR"
if [[ ${BENCH_HARDLINK:-0} == 1 ]]; then
  cp -al "$bench/projects/sprintf/node_modules" .
else
  cp -a "$bench/projects/sprintf/node_modules" .
fi
cache=node_modules/.cache/mootant
core=node_modules/mootant/dist/core
mv "$core" "$out/old-core"
cp -a "$out/old-core" "$core"
cmd=(node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose)
function measure_point() {
  local mode=$1 n=$2 result=$out/$1.$2 code=0
  for dir in "$cache" node_modules/.vite node_modules/.vitest reports/bench; do
    if [[ -d "$dir" ]]; then mv "$dir" "$(mktemp -d "$out/prior-XXXXXX")/previous"; fi
  done
  source_dir=$root/dist/core
  if [[ $mode == base ]]; then source_dir=$out/old-core; fi
  for file in run-mutants.js cache/create-run-cache.js cache/prepare-run-cache.js run/apply-isolated-result.js; do
    cp "$source_dir/$file" "$core/$file"
  done
  if [[ $n != seed ]]; then
    mkdir -p node_modules/.cache
    cp -a "$out/$mode.cache" "$cache"
  fi
  if [[ $n == mismatched ]]; then
    node --input-type=module - "$cache/dry-v9.json" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
let path = process.argv[2]
let data = JSON.parse(readFileSync(path, 'utf8'))
data.generation = randomUUID()
writeFileSync(path, JSON.stringify(data))
JS
  fi
  node "$BENCH_HOME/lib/measure.ts" "$result" "${cmd[@]}"
  mv "$result.partial" "$result.time"
  mv "$result.out" "$result.json"
  if [[ $n == seed ]]; then
    cp -a "$cache" "$out/$mode.cache"
  fi
  node "$analysis/tools/compare-verdicts.mjs" "$out/base.seed.json" "$result.json" --strict --json > "$result.strict.json" || code=$?
  echo "$mode $n compare=$code"
  [[ $code -le 1 ]]
}
date -u
measure_point base seed
measure_point probe seed
for round in 1 2 3 4; do
  order=(base probe)
  if [[ $round == 2 || $round == 4 ]]; then order=(probe base); fi
  for mode in "${order[@]}"; do measure_point "$mode" "$round"; done
done
measure_point probe mismatched
date -u
cd "$root"
bash "$analysis/bench/harness/dynamic-test-fixture.sh" "$out/fixture"
date -u
