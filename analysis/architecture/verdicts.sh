#!/usr/bin/env bash
# Compare two builds at the same project path. Output must be outside the checkout.
set -euo pipefail
root=$PWD
output=${1:?pass an absolute output directory}
case "$output" in
  /*) mkdir -p "$output";;
  *) exit 2;;
esac

for runner in node-test jest mocha vitest; do
  (
    case "$runner" in
      node-test) command='node --test'; source='node:test';;
      jest) command='jest --runInBand'; source='@jest/globals'; export NODE_OPTIONS=--experimental-vm-modules;;
      mocha) command='mocha'; source='mocha';;
      vitest) command='vitest run'; source='vitest';;
    esac
    dir=$(mktemp -d "$root/check-$runner-XXXXXXXX")
    trap 'rm -rf -- "$dir"' EXIT
    cd "$dir"
    mkdir test
    cat > package.json <<JSON
{
  "name": "contract-check",
  "private": true,
  "type": "module",
  "scripts": { "test": "$command" },
  "mootant": { "run": { "runner": "$runner" } }
}
JSON
    if test "$runner" = jest; then
      echo 'export default { transform: {} }' > jest.config.js
    fi
    cat > price.js <<'JS'
/**
 * Tells whether delivery is free.
 *
 * @param {number} price - Order total.
 * @returns {boolean} Whether delivery is free.
 */
export function isFree(price) {
  return price >= 100
}
JS
    cat > test/price.test.js <<JS
import { strictEqual } from 'node:assert'
import { it } from '$source'

import { isFree } from '../price.js'

it('waives delivery on large orders', () => {
  strictEqual(isFree(200), true)
})
JS
    if test "$runner" = node-test; then
      sed -i "s/{ it }/{ test as it }/" test/price.test.js
    fi
    node "$root/bin/mootant.js" run price.js --no-cache --all --verbose --json \
      --concurrency 1 > "$output/$runner.json"
    node --input-type=module - "$runner" "$output/$runner.json" <<'JS'
import { strictEqual } from 'node:assert'
import { readFileSync } from 'node:fs'

let report = JSON.parse(readFileSync(process.argv[3], 'utf8'))
strictEqual(report.runner, process.argv[2])
strictEqual(report.mutants.length, 3)
strictEqual(report.summary.score, 33.33)
for (let item of report.mutants) {
  console.log(report.runner, item.id, item.status, item.killedIn)
}
JS
  )
done
