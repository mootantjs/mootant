#!/usr/bin/env bash
# Execute from an isolated checkout with a build and the project's locked dependencies.
set -euo pipefail
root=$PWD
here=$(cd "$(dirname "$0")" && pwd)
export PATH="$root/node_modules/.bin:$PATH"
runner=${1:?pass vitest, node-test, mocha or jest}
kind=${2:-matrix}
case $runner in
  node-test) command='node --test --test-reporter=tap'; import="import { test } from 'node:test'";;
  mocha) command='mocha'; import="import { it as test } from 'mocha'";;
  jest) command='jest --runInBand'; import="import { test } from '@jest/globals'"; export NODE_OPTIONS=--experimental-vm-modules;;
  vitest) command='vitest run'; import="import { test } from 'vitest'";;
  *) exit 2;;
esac
dir=$(mktemp -d "$root/lab-$runner-$kind-XXXXXX")
echo "$dir"
mkdir -p "$dir/project/"{src,test} "$dir/tmp"
export TMPDIR="$dir/tmp"
cd "$dir/project"
cat > package.json <<EOF
{"name":"adapter-check","private":true,"type":"module","scripts":{"test":"$command"},"mootant":{"run":{"runner":"$runner"}}}
EOF
if [ "$runner" = jest ]; then
  echo "export default { transform: {} }" > jest.config.js
fi
case $kind in
matrix)
  cp "$here/seen.js" src/seen.js
  for name in direct hidden plain; do
    cat > "src/$name.js" <<'EOF'
/** Adds two quantities. */
export function add(left, right) {
  return left + right
}
EOF
  done
  cat > helper.js <<'EOF'
/** Loads a module by name like a plug-in host. */
export function load(name) {
  let path = './src/' + name + '.js'
  return import(/* @vite-ignore */ path)
}
EOF
  cat > test/reads.test.js <<EOF
$import
import { strictEqual } from 'node:assert'
import { add as hidden } from '../src/hidden.js'
import { add as direct } from '../src/direct.js'
import { add as plain } from '../src/plain.js'

test('zeros', () => {
  strictEqual(hidden(0, 0), 0)
  strictEqual(direct(0, 0), 0)
  strictEqual(plain(0, 0), 0)
})
EOF
  cat > test/direct.test.js <<EOF
$import
import { strictEqual } from 'node:assert'

test('direct import', async () => {
  let specifier = '../src/' + ['di', 'rect'].join('') + '.js'
  let { add } = await import(/* @vite-ignore */ specifier)
  strictEqual(add(2, 3), 5)
})
EOF
  cat > test/hidden.test.js <<EOF
$import
import { strictEqual } from 'node:assert'
import { load } from '../helper.js'

test('indirect import', async () => {
  let { add } = await load('hidden')
  strictEqual(add(2, 3), 5)
})
EOF
  cat > test/state.test.js <<EOF
$import
import { strictEqual } from 'node:assert'
import { track, clear } from '../src/seen.js'

test('tracks a fresh id', () => {
  clear()
  strictEqual(track('x'), true)
})
EOF
  ;;
load|once|crash|dynamic|mixed)
  if [ "$kind" = dynamic ] || [ "$kind" = mixed ]; then
    echo "export function value() { return true }" > src/value.js
    echo "export { value } from './src/value.js'" > probe.js
  else
    echo "export let result = true" > src/value.js
    echo "import { result } from './src/value.js'" > probe.js
    echo "export function value() { return result }" >> probe.js
  fi
  cat > test/load.test.js <<EOF
$import
import { strictEqual } from 'node:assert'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

let count = existsSync('runs') ? Number(readFileSync('runs', 'utf8')) : 0
writeFileSync('runs', String(count + 1))
if (count === 1 || (count > 1 && '$kind' !== 'once')) {
  if ('$kind' === 'crash') {
    process.exit(12)
  }
  throw new Error('fixture unavailable before import')
}

test('returns boolean', async () => {
  let { value } = await import('../probe.js')
  strictEqual(typeof value(), 'boolean')
})
EOF
  if [ "$kind" = mixed ]; then
    cat > test/static.test.js <<EOF
$import
import { strictEqual } from 'node:assert'
import { value } from '../src/value.js'

let result = value()
test('also returns boolean at load', () => {
  strictEqual(typeof result, 'boolean')
})
EOF
  elif [ "$kind" != dynamic ]; then
    sed -i "s/test('returns boolean', async () => {/let { value } = await import('..\\/probe.js')\\ntest('returns boolean', () => {/; /  let { value } = await/d" test/load.test.js
  fi
  ;;
actual)
  echo "export function add(left, right) { return left + right }" > src/actual.js
  cat > test/read.test.js <<'EOF'
import { strictEqual } from 'node:assert'
import { test } from 'vitest'
import { add } from '../src/actual.js'

test('zeros', () => strictEqual(add(0, 0), 0))
EOF
  cat > test/actual.test.js <<'EOF'
import { strictEqual } from 'node:assert'
import { test, vi } from 'vitest'

test('module without mocks', async () => {
  let { add } = await vi.importActual('../src/actual.js')
  strictEqual(add(2, 3), 5)
})
EOF
  ;;
*) exit 2;;
esac
node "$root/bin/mootant.js" list src --json --verbose > ../list.json
node "$here/oracle.mjs" --project . --report ../list.json --out ../oracle.jsonl --cmd "$command" --workers 1
modes=${MODES:-single}
for mode in $modes; do
  case $mode in
    single) flags="--concurrency 1";;
    dual) flags="--concurrency 2";;
    fast) flags="--concurrency 2 --fast";;
    parallel) flags="--concurrency 2 --parallel-units";;
    *) exit 2;;
  esac
  if [ -e runs ]; then echo 0 > runs; fi
  node "$root/bin/mootant.js" run src --json --verbose --all --no-cache $flags > "../$mode.json" 2> "../$mode.stderr" || {
    code=$?
    if [ ! -s "../$mode.json" ]; then
      tail -n 3 "../$mode.stderr" >&2
      exit "$code"
    fi
    if [ "$code" != 1 ] || ! node -e "if (!require('../$mode.json').mutants?.length) process.exit(1)"; then
      cat "../$mode.json"
      exit "$code"
    fi
    echo "Mootant exited with 1 but emitted a complete report"
  }
  node "$here/compare.mjs" --oracle ../oracle.jsonl --report "../$mode.json" --md --label "$mode" > "../$mode.md"
  cat "../$mode.md"
done
