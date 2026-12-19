#!/usr/bin/env bash
# Two boolean mutants suffice to leave a process-level value for the next unit.
set -euo pipefail
root=$PWD
here=$(cd "$(dirname "$0")" && pwd)
export PATH="$root/node_modules/.bin:$PATH"
dir=$(mktemp -d "$root/workers-XXXXXX")
echo "$dir"
mkdir -p "$dir/project/"{src,test} "$dir/tmp"
export TMPDIR="$dir/tmp"
cd "$dir/project"
cat > package.json <<'EOF'
{"name":"checks","private":true,"type":"commonjs","scripts":{"test":"jest --runInBand"}}
EOF
cat > src/settings.js <<'EOF'
/** Whether to raise the limit on subsequent calls. */
exports.raise = () => false

/** Whether the default limit is allowed. */
exports.allowDefault = () => true
EOF
cat > test/settings.test.js <<'EOF'
let { globalAgent } = require('node:http')
let { allowDefault, raise } = require('../src/settings')

test('uses a permitted connection limit', () => {
  expect(allowDefault() || globalAgent.maxSockets !== 50).toBe(true)
  if (raise()) {
    globalAgent.maxSockets = 50
    throw new Error('setup rejected')
  }
})
EOF
if [ "${1:-kill}" = mask ]; then
  sed -i "s/maxSockets !== 50/maxSockets === 50/; /throw new Error/d" test/settings.test.js
fi
node "$root/bin/mootant.js" list src --json --verbose > ../list.json
node "$here/oracle.mjs" --project . --report ../list.json --out ../oracle.jsonl --cmd 'jest --runInBand' --workers 1
for mode in warm cached alone fresh; do
  flags=()
  if [ "$mode" = fresh ]; then
    cat > mootant.config.mjs <<'EOF'
import { jestAdapter } from '../../dist/adapters/jest/index.js'

export default { run: { runner: jestAdapter({ freshWorkers: true }) } }
EOF
  elif [ "$mode" = alone ] || [ "$mode" = cached ]; then
    id=$(node -p "require('../list.json').mutants.find(m => m.original === 'true').id")
    flags=(--mutant "$id")
  fi
  if [ "$mode" = alone ]; then flags+=(--no-cache); fi
  node "$root/bin/mootant.js" run src --json --verbose --all --concurrency 1 "${flags[@]}" > "../$mode.json"
  node "$here/compare.mjs" --oracle ../oracle.jsonl --report "../$mode.json" --md --label "$mode" > "../$mode.md"
  cat "../$mode.md"
done
