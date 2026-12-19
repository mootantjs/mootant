#!/usr/bin/env bash
# In a disposable, built tree with PERF-27. Bench is read-only.
set -euo pipefail
root=$PWD
bench=$(cd "${1:?pass the benchmark root}" && pwd)
cjs=$(cd "${2:?pass the built checkout with the first Mocha probe}" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
export BENCH_HOME="$bench/harness" BENCH_PROJECTS="$bench/projects"
. "$BENCH_HOME/lib/env.sh"
bench_project sprintf
dest="$root/mocha-results"
test ! -e "$dest"
mkdir -p "$dest"
cp -a --reflink=auto "$PROJECT_DIR" "$dest/project"
cd "$dest/project"
mv node_modules/mootant/dist "$dest/base"
echo "Start $(date -u +%FT%TZ)"
# One trial of every variant per position. Same file set and three slots.
for round in 1 2 3; do
  case "$round" in
    1) order=(base esm stryker);;
    2) order=(esm stryker base);;
    3) order=(stryker base esm);;
  esac
  for variant in "${order[@]}"; do
    unset MOOTANT_AUDIT_MOCHA
    cmd=(node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose --parallel-units)
    case "$variant" in
      base) dist="$dest/base";;
      esm) dist="$root/dist"; export MOOTANT_AUDIT_MOCHA=1;;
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
for file in "$dest"/{base,esm}-?.json; do
  node "$here/../../tools/compare-verdicts.mjs" "$dest/base-1.json" "$file" --strict --json > "${file%.json}.strict" || test "$?" = 1
done
cp -a "$cjs/dist" "$dest/cjs-1.build"
export MOOTANT_AUDIT_MOCHA=1
bash "$here/perf-mocha-control.sh" "$dest"
(cd "$root" && bash "$here/perf-matrix.sh" "$dest" base cjs esm)
