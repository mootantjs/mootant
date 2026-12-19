#!/usr/bin/env bash
# Usage: bash probe-number.sh /path/to/base /path/to/variant /absolute/output
set -euo pipefail
analysis=$(cd "$(dirname "$0")/../.." && pwd)
base=$(realpath "$1")
variant=$(realpath "$2")
out=$3
[[ "$out" = /* ]]
mkdir -p "$out"
for build in base variant; do
  for mode in simple observes; do
    name=$build-$mode
    cli=${!build}/bin/mootant.js
    (
      work=$(mktemp -d "$PWD/check-number-XXXXXXXX")
      trap 'rm -rf -- "$work"' EXIT
      cd "$work"
      mkdir test src
      echo '{"private":true,"type":"module","scripts":{"test":"node --test"}}' > package.json
      echo 'export function diff(a, b) { const marker = 1000; return a - b }' > src/math.js
      fee=1
      if [[ $mode == observes ]]; then
        fee="Function.prototype.toString.call(diff).includes('1_000') ? 0 : 1"
      fi
      cat > test/math.test.js <<JS
import { test } from 'node:test'
import { strictEqual } from 'node:assert'
import { diff } from '../src/math.js'

test('subtracts the fee', () => {
  let fee = $fee
  strictEqual(diff(10, fee), 10 - fee)
})
JS
      cmd=(node "$cli" run src --all --verbose --json --concurrency 1)
      "${cmd[@]}" > "$out/$name-cold.json"
      sed -i 's/1000/1_000/' src/math.js
      "${cmd[@]}" --incremental > "$out/$name-warm.json"
      "${cmd[@]}" --no-cache > "$out/$name-fresh.json"
      code=0
      node "$analysis/tools/compare-verdicts.mjs" "$out/$name-fresh.json" "$out/$name-warm.json" --strict --json > "$out/$name-compare.json" || code=$?
      [[ "$code" -le 1 ]]
      node --test > "$out/$name-ordinary.log" 2>&1
      sed -i 's/a - b/a + b/' src/math.js
      physical=0
      node --test > "$out/$name-physical.log" 2>&1 || physical=$?
      node --input-type=module - "$out/$name" "$code" "$physical" <<'JS'
import { readFileSync } from 'node:fs'
import { strictEqual } from 'node:assert'
let [name, code, physical] = process.argv.slice(2)
let read = tag => JSON.parse(readFileSync(name + '-' + tag + '.json'))
let output = ['cold', 'warm', 'fresh'].map(tag => {
  let report = read(tag)
  strictEqual(report.summary.totalErrors, 0)
  let target = report.mutants.find(m => m.original === 'a - b')
  strictEqual(target.replacement, 'a + b')
  let { id, status, killedIn, cached } = target
  return { tag, id, status, killedIn, cached }
})
strictEqual(physical, name.endsWith('simple') ? '1' : '0')
strictEqual(output[2].status, physical === '1' ? 'Killed' : 'Survived')
console.log(JSON.stringify({
  name: name.split('/').pop(), code, physical, output,
  differences: read('compare').differences
}))
JS
    )
  done
done
