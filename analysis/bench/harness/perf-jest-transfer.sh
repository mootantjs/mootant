#!/usr/bin/env bash
# Use three slots for test processes on both sides. The ahead variant
# also warms the compiler on a separate worker thread. Use one fresh tree.
set -euo pipefail
root=$PWD
bench=$(cd "${1:?pass the benchmark root}" && pwd)
cache=$(cd "${2:?pass the checkout with PERF-23 and PERF-21}" && pwd)
combined=$(cd "${3:?pass the checkout with transfer and compact formatting}" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
export BENCH_HOME="$bench/harness" BENCH_PROJECTS="$bench/projects"
. "$BENCH_HOME/lib/env.sh"
bench_project ms
dest="$root/transfer-results"
test ! -e "$dest"
mkdir -p "$dest"
cp -a --reflink=auto "$PROJECT_DIR" "$dest/project"
cd "$dest/project"
mv node_modules/mootant/dist "$dest/base"
echo "Start $(date -u +%FT%TZ)"
for round in 1 2 3 4; do
  case "$round" in
    1) order=(base ahead stryker combined);;
    2) order=(ahead combined base stryker);;
    3) order=(combined stryker ahead base);;
    4) order=(stryker base combined ahead);;
  esac
  for variant in "${order[@]}"; do
    unset MOOTANT_AUDIT_AHEAD
    cmd=(node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose --parallel-units)
    case "$variant" in
      base) dist="$cache/dist";;
      ahead) dist="$root/dist"; export MOOTANT_AUDIT_AHEAD=1;;
      combined) dist="$combined/dist"; export MOOTANT_AUDIT_AHEAD=1;;
      stryker)
        dist="$dest/base"
        cmd=(node node_modules/@stryker-mutator/core/bin/stryker.js run stryker.bench.json)
        ;;
    esac
    trial="$dest/$variant-$round"
    cp -a "$dist" node_modules/mootant/dist
    if test -d node_modules/.cache; then mv node_modules/.cache "$trial.prior"; fi
    if test -d reports/bench; then mv reports/bench "$trial.report"; fi
    mkdir "$trial.tmp"
    export TMPDIR="$trial.tmp"
    node "$BENCH_HOME/lib/measure.ts" "$trial" "${cmd[@]}"
    mv "$trial.partial" "$trial.time"
    if [[ $variant = stryker ]]; then
      cp reports/bench/mutation.json "$trial.json"
    else
      mv "$trial.out" "$trial.json"
    fi
    mv node_modules/mootant/dist "$trial.build"
  done
done
echo "End $(date -u +%FT%TZ)"
for file in "$dest"/{base,ahead,combined}-?.json; do
  node "$here/../../tools/compare-verdicts.mjs" "$dest/base-1.json" "$file" --strict --json > "${file%.json}.strict" || test "$?" = 1
done
export MOOTANT_AUDIT_AHEAD=1
(cd "$root" && bash "$here/perf-jest-control.sh" "$dest" base ahead combined)
(cd "$root" && bash "$here/perf-matrix.sh" "$dest" base ahead combined)
bash "$here/perf-ahead-control.sh" "$dest"
