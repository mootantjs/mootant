#!/usr/bin/env bash
# A test's name uses an exported function which a mutation changes.
set -euo pipefail
root=$PWD
out=$1
[[ $out == /* ]]
mkdir -p "$out"
analysis=$(cd "$(dirname "$0")/../.." && pwd)
for runner in node-test mocha vitest jest; do
  (
    case "$runner" in
      node-test) command='node --test'; source='node:test';;
      jest) command='jest --runInBand'; source='@jest/globals'; export NODE_OPTIONS=--experimental-vm-modules;;
      mocha) command='mocha'; source='mocha';;
      vitest) command='vitest run'; source='vitest';;
    esac
    dir=$(mktemp -d "$root/dynamic-$runner-XXXXXXXX")
    trap 'rm -rf -- "$dir"' EXIT
    cd "$dir"
    mkdir test
    cat > package.json <<JSON
{ "name": "dynamic-name", "type":"module", "private":true,
  "scripts": { "test": "$command" }, "mootant": { "run": { "runner": "$runner" } } }
JSON
    if [[ $runner == jest ]]; then echo 'export default { transform: {} }' > jest.config.js; fi
    echo 'export function diff(a, b) { return a - b }' > fee.js
    cat > test/fee.test.js <<JS
import { strictEqual } from 'node:assert'
import { it } from '$source'
import { diff } from '../fee.js'
it('fee ' + diff(6, 1), () => strictEqual(diff(6, 1), 5))
JS
    if [[ $runner == node-test ]]; then sed -i 's/{ it }/{ test as it }/' test/fee.test.js; fi
    cmd=(node "$root/bin/mootant.js" run fee.js --all --verbose --json --concurrency 1)
    for step in fresh seed warm edit edited; do
      extra=()
      if [[ $step == fresh || $step == edited ]]; then extra=(--no-cache); fi
      if [[ $step == edit ]]; then sed -i "s/diff(6, 1), 5/typeof diff(6, 1), 'number'/" test/fee.test.js; fi
      "${cmd[@]}" "${extra[@]}" > "$out/$runner.$step.json"
    done
    for step in seed warm edit; do
      ref=fresh
      if [[ $step == edit ]]; then ref=edited; fi
      code=0
      node "$analysis/tools/compare-verdicts.mjs" "$out/$runner.$ref.json" "$out/$runner.$step.json" \
        --strict --json > "$out/$runner.$step.strict.json" || code=$?
      echo "$runner $step compare=$code"
      [[ $code -le 1 ]]
    done
  )
done
