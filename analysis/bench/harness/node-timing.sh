#!/usr/bin/env bash
# Base and variant are separate dist directories of the same disposable checkout.
set -euo pipefail
export NO_COLOR=1 FORCE_COLOR=0 CI=1
unset NODE_OPTIONS
root=$PWD
tools=$(cd "$(dirname "$0")" && pwd)
mode=${1:?PERF-13 or PERF-14}
bench=${2:-}
test -d baseline
test -d variant
test ! -e dist
test ! -e "measure-$mode"
mkdir -p "measure-$mode"
out="$root/measure-$mode"
args=(--all --json --verbose --concurrency 3 --no-cache)
if test "$mode" = PERF-13; then
  rounds=5
  for adapter in node-test mocha; do
    dir="$out/$adapter"
    mkdir -p "$dir"
    cd "$dir"
    mkdir -p test
    command='node --test'
    if test "$adapter" = mocha; then command='mocha'; fi
    echo "{\"name\":\"tiny-order\",\"type\":\"module\",\"scripts\":{\"test\":\"$command\"}}" >package.json
    echo 'export function free(price) { return price >= 100 }' >price.js
    if test "$adapter" = mocha; then
      echo "import { it } from 'mocha'" >test/price.test.js
    else
      echo "import { test as it } from 'node:test'" >test/price.test.js
    fi
    cat >>test/price.test.js <<'JS'
import { strictEqual } from 'node:assert'
import { free } from '../price.js'

it('waives delivery on large orders', () => { strictEqual(free(200), true) })
JS
    cd "$root"
  done
  projects=(node-test mocha)
  targets=(price.js)
elif test "$mode" = PERF-14; then
  rounds=3
  projects=(fast-json-stringify)
  targets=(lib/serializer.js lib/validator.js lib/standalone.js lib/location.js lib/merge-schemas.js)
  cp -a --reflink=auto "$bench" "$out/fast-json-stringify"
  mv baseline dist
  (
    cd "$out/fast-json-stringify"
    node "$root/bin/mootant.js" list "${targets[@]}" --json > "$out/list.json"
  )
  mv dist baseline
  mapfile -t ids < <(node -p "require('$out/list.json').mutants.filter(m=>m.status==='Pending').filter((m,i)=>i%20===9).map(m=>m.id).join('\n')")
  test "${#ids[@]}" = 16
  for id in "${ids[@]}"; do args+=(--mutant "$id"); done
else
  exit 2
fi
for adapter in "${projects[@]}"; do
  dir="$out/$adapter"
  for ((round=1;round<=rounds;round++)); do
    order=(baseline variant)
    if ((round%2==0)); then order=(variant baseline); fi
    for build in "${order[@]}"; do
      trial="$out/$adapter-$round-$build"
      mv "$build" dist
      mkdir "$trial.tmp"
      (
        cd "$dir"
        if test -d node_modules/.cache; then mv node_modules/.cache "$trial.cache"; fi
        export TMPDIR="$trial.tmp"
        node "$tools/measure.ts" "$trial" node "$root/bin/mootant.js" run "${targets[@]}" "${args[@]}"
      )
      mv dist "$build"
      mv "$trial.out" "$trial.json"
      cat "$trial.partial"
    done
  done
  for file in "$out/$adapter"-{1,2,3,4,5}-{baseline,variant}.json; do
    if test -s "$file"; then
      node "$tools/compare-verdicts.mjs" "$out/$adapter-1-baseline.json" "$file" --strict --json >"${file%.json}.strict" || test "$?" = 1
    fi
  done
done
