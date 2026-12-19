#!/usr/bin/env bash
# Control only. A true-only type should reject the false mutant. In the
# changed case, wait for the probe's signal before changing its declaration.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest=${1:?pass ahead-results}
cd "$dest/project"
test ! -e node_modules/mootant/dist
mkdir -p type-check/{src,node_modules/flag-type}
cd type-check
cat > package.json <<'JSON'
{"name":"type-check","private":true,"scripts":{"test":"jest --env node"},"mootant":{"run":{"runner":"jest"}}}
JSON
cat > jest.config.cjs <<'JS'
module.exports = { transform: { '^.+\\.ts$': 'ts-jest' }, testMatch: ['**/src/*.test.js'] }
JS
cat > tsconfig.json <<'JSON'
{"compilerOptions":{"module":"esnext","moduleResolution":"bundler","target":"es2022","isolatedModules":true,"types":[],"strict":true,"skipLibCheck":true},"include":["src/*.ts"]}
JSON
echo '{"name":"flag-type","version":"1.0.0","types":"index.d.ts"}' > node_modules/flag-type/package.json
cat > src/flag.ts <<'TS'
import type { Flag } from 'flag-type'
export function enabled(): Flag {
  return true
}
TS
cat > src/flag.test.js <<'JS'
const fs = require('node:fs')
const { enabled } = require('./flag.ts')
if (process.env.JEST_TYPE_PROBE_SIGNAL) {
  const pause = new Int32Array(new SharedArrayBuffer(4))
  for (let i = 0; i < 1000 && !fs.existsSync(process.env.JEST_TYPE_PROBE_SIGNAL); i++) {
    Atomics.wait(pause, 0, 0, 10)
  }
  if (!fs.existsSync(process.env.JEST_TYPE_PROBE_SIGNAL)) throw new Error('preparation did not finish')
  fs.writeFileSync('node_modules/flag-type/index.d.ts', 'export type Flag = true\n')
}
test('returns a boolean', () => expect(typeof enabled()).toBe('boolean'))
JS
for kind in boolean true changed; do
  for variant in base ahead; do
    trial="$dest/flag-$kind-$variant"
    unset JEST_TYPE_PROBE_SIGNAL
    cp -a "$dest/$variant-1.build" ../node_modules/mootant/dist
    if [[ $kind = changed ]]; then
      export JEST_TYPE_PROBE_SIGNAL="$trial.ready"
      if [[ $variant = base ]]; then touch "$trial.ready"; fi
      echo 'export type Flag = boolean' > node_modules/flag-type/index.d.ts
    else
      echo "export type Flag = $kind" > node_modules/flag-type/index.d.ts
    fi
    mkdir "$trial.tmp"
    TMPDIR="$trial.tmp" node ../node_modules/mootant/bin/mootant.js run src/flag.ts --all --verbose --json --parallel-units --concurrency 3 --no-cache > "$trial.json" 2>"$trial.err"
    mv ../node_modules/mootant/dist "$trial.build"
    node "$here/../../tools/compare-verdicts.mjs" "$dest/flag-$kind-base.json" "$trial.json" --strict --json > "$trial.strict" || test "$?" = 1
  done
done
