#!/usr/bin/env bash
# Dedicated experiment worktree with the clean-typecheck patch and a trusted,
# freshly created manifest outside both target projects. Never reuse a sidecar
# supplied by a repository. The source benchmark is read-only.
set -euo pipefail
bench=$(realpath "$1")
root=$PWD
analysis=$(cd "$(dirname "$0")/../.." && pwd)
export BENCH_HOME=$analysis/bench/harness BENCH_PROJECTS=$root/projects
. "$BENCH_HOME/lib/env.sh"
bench_project ms
out=$root/clean-runs
test ! -e "$out"
mkdir -m 700 "$out"
mkdir -p "$root/projects"
git clone --no-hardlinks --quiet --single-branch --branch bench/base "$bench/projects/ms" "$PROJECT_DIR"
cd "$PROJECT_DIR"
# Installed packages are read-only. Keep the per-project cache directories private.
if [[ ${BENCH_HARDLINK:-0} == 1 ]]; then
  cp -al "$bench/projects/ms/node_modules" .
else
  cp -a "$bench/projects/ms/node_modules" .
fi
cache=node_modules/.cache/mootant
if [[ -d $cache ]]; then mv "$cache" "$out/old-cache"; fi
core=node_modules/mootant/dist/core
mv "$core" "$out/old-core"
cp -a "$out/old-core" "$core"
for dir in node_modules/.vite node_modules/.vitest; do
  if [[ -d $dir ]]; then mv "$dir" "$out/old-${dir##*/}"; fi
done
export MOOTANT_REVIEW_PRIVATE_MANIFEST=$out/ms.snapshot
cmd=(node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose)
function choose_variant() {
  source_dir=$root/dist/core
  if [[ $1 == base ]]; then source_dir=$out/old-core; fi
  cp "$source_dir/run-mutants.js" "$core/"
  cp "$source_dir/typecheck/"{check-survivor-types,create-type-checker}.js "$core/typecheck/"
  if [[ $1 != base ]]; then cp "$source_dir/typecheck/probe-clean.js" "$core/typecheck/"; fi
}
function measure_point() {
  local label=$1 result=$out/$1
  node "$BENCH_HOME/lib/measure.ts" "$result" "${cmd[@]}"
  mv "$result.partial" "$result.time"
  mv "$result.out" "$result.json"
  if [[ -f "$MOOTANT_REVIEW_PRIVATE_MANIFEST.hit" ]]; then
    mv "$MOOTANT_REVIEW_PRIVATE_MANIFEST.hit" "$result.hit"
  fi
}
function compare_reports() {
  local code=0
  node "$analysis/tools/compare-verdicts.mjs" "$out/$1.json" "$out/$2.json" --strict --json > "$out/$2.strict.json" || code=$?
  if [[ $code != 0 ]]; then echo "difference $1 $2: $code"; fi
}
date -u
choose_variant probe
measure_point seed
cp -a "$cache" "$out/warm"
if [[ -f $out/ms.snapshot ]]; then cp "$out/ms.snapshot" "$out/original.snapshot"; fi
for round in 1 2 3 4; do
  order=(base probe)
  if [[ $round == 2 || $round == 4 ]]; then order=(probe base); fi
  for mode in "${order[@]}"; do
    choose_variant "$mode"
    mv "$cache" "$out/prior-$mode-$round"
    cp -a "$out/warm" "$cache"
    if [[ -f $out/original.snapshot ]]; then cp "$out/original.snapshot" "$out/ms.snapshot"; fi
    measure_point "$mode.$round"
    compare_reports seed "$mode.$round"
  done
done
date -u

# Negative control. A declaration under node_modules changes without touching
# application source or tests. No full or dry snapshot should mask this change.
cd "$root"
export MOOTANT_REVIEW_PRIVATE_MANIFEST=$out/flag.snapshot
mkdir -p flag/{src,test,node_modules/types-probe}
cd flag
echo '{"private":true,"type":"module","scripts":{"test":"node --test"}}' > package.json
echo '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler","strict":true,"skipLibCheck":true,"types":[],"target":"es2022"},"include":["src"]}' > tsconfig.json
echo '{"name":"types-probe","types":"index.d.ts","version":"1.0.0"}' > node_modules/types-probe/package.json
mkdir -p node_modules/types-probe/kind
echo 'export { type Flag } from "./kind"' > node_modules/types-probe/index.d.ts
echo 'export type Flag = boolean' > node_modules/types-probe/kind/index.d.ts
cat > src/flag.ts <<'TS'
import type { Flag } from 'types-probe'
export function enabled(): Flag {
  return true
}
TS
cat > test/flag.test.js <<'JS'
import { test } from 'node:test'
import { strictEqual } from 'node:assert'
import { enabled } from '../src/flag.ts'
test('returns a boolean', () => strictEqual(typeof enabled(), 'boolean'))
JS
cmd=(node "$root/bin/mootant.js" run src --all --json --verbose --concurrency 1)
measure_point flag.seed
measure_point flag.same
compare_reports flag.seed flag.same
echo 'export type Flag = true' > node_modules/types-probe/index.d.ts
measure_point flag.edit
(cmd+=(--no-cache); measure_point flag.fresh)
compare_reports flag.fresh flag.edit

# A missing higher-priority declaration appears. All previously read files
# have their original contents. A positive-read-only cache would be stale.
echo 'export { type Flag } from "./kind"' > node_modules/types-probe/index.d.ts
measure_point flag.restored
compare_reports flag.seed flag.restored
echo 'export type Flag = true' > node_modules/types-probe/kind.d.ts
measure_point flag.appeared
(cmd+=(--no-cache); measure_point flag.now)
compare_reports flag.now flag.appeared
date -u

# Optional four-runner control. The JS-only fixture checks unchanged routing.
control=${BASE_BUILD:-$root/../gen-base}
if [[ -f "$control/bin/mootant.js" ]]; then
  unset MOOTANT_REVIEW_PRIVATE_MANIFEST
  (cd "$control" && bash "$analysis/architecture/verdicts.sh" "$out/adapters/base")
  (cd "$root" && bash "$analysis/architecture/verdicts.sh" "$out/adapters/probe")
  for runner in node-test jest mocha vitest; do
    node "$analysis/tools/compare-verdicts.mjs" "$out/adapters/base/$runner.json" \
      "$out/adapters/probe/$runner.json" --strict --json > "$out/adapters/probe/$runner.strict.json"
  done
  date -u
fi
