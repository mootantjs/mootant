#!/usr/bin/env bash
# Compare the normal CLI with two direct launchers. First a process-level
# difference, then the TDD API configured in package.json.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest=${1:?pass mocha-results}
export MOOTANT_AUDIT_MOCHA=1
cd "$dest/project"
test ! -e node_modules/mootant/dist
for name in entry tdd; do
  mkdir -p "control-$name/test"
  (
    cd "control-$name"
    api=it
    if [[ $name = tdd ]]; then
      api=test
      echo '{"name":"tdd","private":true,"mocha":{"ui":"tdd"},"scripts":{"test":"mocha test/*.js"}}' > package.json
    else
      echo '{"name":"entry","private":true,"scripts":{"test":"mocha test/*.js"}}' > package.json
    fi
    echo 'module.exports = price => price >= 100' > price.js
    cat > test/price.test.js <<JS
const assert = require('node:assert/strict')
const isFree = require('../price.js')
$api('waives delivery on large orders', () => {
  assert.equal(isFree(200), true)
  assert.equal(typeof require.main, 'undefined')
})
JS
    node ../node_modules/mocha/bin/mocha.js 'test/*.js' > "$dest/$name-ordinary.log" 2>&1
    for variant in base cjs esm; do
      trial="$dest/$name-$variant"
      cp -a "$dest/$variant-1.build" ../node_modules/mootant/dist
      mkdir "$trial.tmp"
      code=0
      TMPDIR="$trial.tmp" node ../node_modules/mootant/bin/mootant.js run price.js --no-cache --parallel-units --all --verbose --json --concurrency 3 > "$trial.json" 2>"$trial.err" || code=$?
      echo "$code" > "$trial.exit"
      mv ../node_modules/mootant/dist "$trial.build"
      if test -s "$trial.json"; then
        node "$here/../../tools/compare-verdicts.mjs" "$dest/$name-base.json" "$trial.json" --strict --json > "$trial.strict" || test "$?" = 1
      fi
    done
  )
done
