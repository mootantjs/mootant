#!/usr/bin/env bash
# Run from the disposable checkout with PERF-23 applied and built.
# Compare an unmodified build and three combinations on the complete suite.
set -euo pipefail
root=$PWD
bench=$(cd "${1:?pass the benchmark directory}" && pwd)
cache=$(cd "${2:?pass the checkout with PERF-23 + 21}" && pwd)
late=$(cd "${3:?pass the checkout with PERF-23 + 21 + late circus location}" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
export BENCH_HOME="$bench/harness" BENCH_PROJECTS="$bench/projects"
. "$BENCH_HOME/lib/env.sh"
bench_project ms
dest="$root/lane-results"
test ! -e "$dest"
mkdir -p "$dest"
cp -a --reflink=auto "$PROJECT_DIR" "$dest/project"
cd "$dest/project"
mv node_modules/mootant/dist "$dest/base"
echo "Start $(date -u +%FT%TZ)"
for round in 1 2 3 4; do
  # Williams design. Each variant occurs once in each position.
  case "$round" in
    1) order=(base lanes late cache);;
    2) order=(lanes cache base late);;
    3) order=(cache late lanes base);;
    4) order=(late base cache lanes);;
  esac
  for variant in "${order[@]}"; do
    extra=(--parallel-units)
    case "$variant" in
      base) dist="$dest/base"; extra=();;
      lanes) dist="$root/dist";;
      cache) dist="$cache/dist";;
      late) dist="$late/dist";;
    esac
    trial="$dest/$variant-$round"
    cp -a "$dist" node_modules/mootant/dist
    if test -d node_modules/.cache; then
      mv node_modules/.cache "$trial.prior"
    fi
    mkdir "$trial.tmp"
    export TMPDIR="$trial.tmp"
    node "$BENCH_HOME/lib/measure.ts" "$trial" node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose "${extra[@]}"
    mv "$trial.partial" "$trial.time"
    mv "$trial.out" "$trial.json"
    mv node_modules/mootant/dist "$trial.build"
  done
done
echo "End $(date -u +%FT%TZ)"
for file in "$dest"/{base,lanes,cache,late}-?.json; do
  node "$here/../../tools/compare-verdicts.mjs" "$dest/base-1.json" "$file" --strict --json > "${file%.json}.strict" || test "$?" = 1
done
bash "$here/perf-jest-control.sh" "$dest" base lanes cache late
(cd "$root" && bash "$here/perf-matrix.sh" "$dest" base lanes cache late)
