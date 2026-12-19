#!/usr/bin/env bash
# Acceptance check for the next revision. No changes to the benchmark copy.
# Pass the pre-change and post-change dist directories and a new output path.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
bench=$(cd "${1:?pass the benchmark directory}" && pwd)
serial=${PERF_COMPARE_SERIAL:-no}
before=$(cd "${2:?pass the original dist}" && pwd)
candidate=$(cd "${3:?pass the new dist}" && pwd)
dest=$(realpath -m "${4:?pass an empty destination}")
export BENCH_HOME="$here" BENCH_PROJECTS="$bench/projects"
. "$BENCH_HOME/lib/env.sh"
bench_project ms
test ! -e "$dest"
mkdir -p "$dest"
cp -a --reflink=auto "$PROJECT_DIR" "$dest/project"
cd "$dest/project"
mv node_modules/mootant/dist "$dest/control"
for round in 1 2 3 4; do
  order=(before after)
  if [[ $round = 2 || $round = 4 ]]; then order=(after before); fi
  for variant in "${order[@]}"; do
    trial="$dest/$variant-$round"
    if [[ $variant = after ]]; then
      dist=$candidate
      option=--parallel-units
      if [[ $serial = yes ]]; then option=--no-parallel-units; fi
    else
      dist=$before
      option=--no-parallel-units
    fi
    cp -a "$dist" node_modules/mootant/dist
    if test -d node_modules/.cache; then mv node_modules/.cache "$trial.prior"; fi
    mkdir "$trial.tmp"
    TMPDIR="$trial.tmp" node "$here/lib/measure.ts" "$trial" node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose "$option"
    mv "$trial.partial" "$trial.time"
    mv "$trial.out" "$trial.json"
    mv node_modules/mootant/dist "$trial.build"
  done
done
for file in "$dest"/{before,after}-?.json; do
  node "$here/../../tools/compare-verdicts.mjs" "$dest/before-1.json" "$file" --strict --json > "${file%.json}.strict"
done
node --input-type=module - "$dest" "$serial" <<'JS'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import path from 'node:path'

for (let mode of ['before', 'after']) {
  let values = []
  for (let n = 1; n <= 4; n++) {
    let base = path.join(process.argv[2], mode + '-' + n)
    let report = JSON.parse(readFileSync(base + '.json', 'utf8'))
    let check = JSON.parse(readFileSync(base + '.strict', 'utf8'))
    let time = JSON.parse(readFileSync(base + '.time', 'utf8'))
    assert.equal(time.exit, 0)
    assert.equal(check.summary.same, report.mutants.length)
    assert.equal(report.parallelUnits === true, mode === 'after' && process.argv[3] !== 'yes')
    assert.equal(report.summary.totalCached, 0)
    assert.equal(report.summary.totalErrors, 0)
    assert.equal(report.summary.runs.dry, 1)
    assert.ok(report.summary.duration.typecheck > 0)
    assert.ok(!report.diagnostics.some(d => d.code === 'typecheck-skipped'))
    console.log(mode, n, time.start, time.end, report.summary)
    values.push(time.ms)
  }
  let [min, a, b, max] = values.toSorted((a, b) => a - b)
  console.log(mode, { median: (a + b) / 2, min, max })
}
JS
