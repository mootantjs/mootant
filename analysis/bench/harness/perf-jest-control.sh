#!/usr/bin/env bash
# Run after perf-jest.sh in the same disposable directory. This is an
# intentionally observable event, accepted by the real Jest environment.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest="${1:-$PWD/jest-results}"
if [[ $# -gt 0 ]]; then shift; fi
if [[ $# -eq 0 ]]; then set -- base location compile; fi
cd "$dest/project"
test ! -e node_modules/mootant/dist
mkdir location-control
cd location-control
cat > package.json <<'JSON'
{
  "name": "location-control",
  "private": true,
  "scripts": { "test": "jest --runInBand" },
  "mootant": { "run": { "runner": "jest" } }
}
JSON
cat > jest.config.cjs <<'JS'
module.exports = { transform: {}, testEnvironment: './env.cjs' }
JS
cat > env.cjs <<'JS'
const { TestEnvironment } = require('jest-environment-node')

module.exports = class extends TestEnvironment {
  handleTestEvent(event) {
    if (event.name === 'include_test_location_in_result') {
      this.global.testLocations = true
    }
  }
}
JS
cat > price.js <<'JS'
module.exports = price => price >= 100
JS
cat > price.test.js <<'JS'
const isFree = require('./price.js')

it('waives delivery on large orders', () => {
  expect(isFree(200)).toBe(true)
  expect(globalThis.testLocations).toBe(true)
})
JS
for variant in "$@"; do
  trial="$dest/control-$variant"
  cp -a "$dest/$variant-1.build" ../node_modules/mootant/dist
  mkdir "$trial.tmp"
  TMPDIR="$trial.tmp" node ../node_modules/mootant/bin/mootant.js run price.js --no-cache --all --verbose --json --concurrency 1 >"$trial.json" 2>"$trial.err"
  mv ../node_modules/mootant/dist "$trial.build"
  node "$here/../../tools/compare-verdicts.mjs" "$dest/control-base.json" "$trial.json" --strict --json > "$trial.strict" || test "$?" = 1
done
