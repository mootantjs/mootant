#!/usr/bin/env bash
# Run once from the disposable checkout with PERF-23 + 28 built.
# All three builds must be complete. All copies stay in this checkout.
set -euo pipefail
root=$PWD
bench=$(cd "${1:?pass the benchmark root}" && pwd)
lanes=$(cd "${2:?pass the checkout with PERF-23}" && pwd)
both=$(cd "${3:?pass the checkout with PERF-23 + late circus location + 28}" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
export BENCH_HOME="$bench/harness" BENCH_PROJECTS="$bench/projects"
. "$BENCH_HOME/lib/env.sh"
bench_project ms
dest="$root/format-results"
test ! -e "$dest"
mkdir -p "$dest"
cp -a --reflink=auto "$PROJECT_DIR" "$dest/project"
cd "$dest/project"
mv node_modules/mootant/dist "$dest/base"
echo "Start $(date -u +%FT%TZ)"
for round in 1 2 3; do
  case "$round" in
    1) order=(base compact both);;
    2) order=(compact both base);;
    3) order=(both base compact);;
  esac
  for variant in "${order[@]}"; do
    case "$variant" in
      base) dist="$lanes/dist";;
      compact) dist="$root/dist";;
      both) dist="$both/dist";;
    esac
    trial="$dest/$variant-$round"
    cp -a "$dist" node_modules/mootant/dist
    if test -d node_modules/.cache; then
      mv node_modules/.cache "$trial.prior"
    fi
    mkdir "$trial.tmp"
    export TMPDIR="$trial.tmp"
    node "$BENCH_HOME/lib/measure.ts" "$trial" node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose --parallel-units
    mv "$trial.partial" "$trial.time"
    mv "$trial.out" "$trial.json"
    mv node_modules/mootant/dist "$trial.build"
  done
done
echo "End $(date -u +%FT%TZ)"
for file in "$dest"/{base,compact,both}-?.json; do
  node "$here/../../tools/compare-verdicts.mjs" "$dest/base-1.json" "$file" --strict --json > "${file%.json}.strict" || test "$?" = 1
done
(cd "$root" && bash "$here/perf-jest-control.sh" "$dest" base compact both)
(cd "$root" && bash "$here/perf-matrix.sh" "$dest" base compact both)
