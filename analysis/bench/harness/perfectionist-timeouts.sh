#!/usr/bin/env bash
# Run in an empty, disposable worktree, under the same lock as the benchmark.
# A source archive and private runner caches leave the benchmark untouched.
set -euo pipefail
bench=$(cd "${1:?pass the benchmark directory}" && pwd)
out=${2:?pass a new absolute directory}
[[ $out = /* && ! -e "$out" ]]
project="$bench/projects/perfectionist"
here=$(cd "$(dirname "$0")" && pwd)
patches="$here/../../experiments/bench/perfectionist-timeouts"
file=utils/compare/compare-by-custom-sort.ts
testfile=test/rules/sort-imports.test.ts
mkdir -p "$out/project/node_modules"
cd "$out/project"
test "$(git -C "$project" rev-parse bench/base~1)" = 486c3c85239e78a24aba2ade212cdef6acba1829
git -C "$project" archive bench/base | tar -x
# Only relative dependency links are allowed. Leave .cache, .vite,
# .vite-temp and .vitest-cache out of the hard-linked pnpm packages.
cp -al "$project/node_modules/"{*,.bin,.pnpm} node_modules/
if find node_modules -type l -lname '/*' -print -quit | grep -q .; then
  echo "Expected relative package links only" >&2
  exit 1
fi
cp "$file" "$out/original.ts"
cp "$testfile" "$out/original.test.ts"
for variant in asv80s0983n3 chxfh94ynfsp; do
  cp "$out/original.ts" "$file"
  patch --batch --fuzz=0 -p1 < "$patches/$variant.diff"
  cp "$file" "$out/$variant.ts"
done
cp "$out/original.ts" "$file"
node "$here/lib/check-perfectionist-inputs.ts" "$bench/runs" "$out"
unset NODE_OPTIONS NODE_COMPILE_CACHE
export CI=1 NO_COLOR=1
for series in default extended probe; do
  rounds=3
  if [[ $series = probe ]]; then rounds=1; fi
  for ((round=1; round<=rounds; round++)); do
    case "$round" in
      1) order=(original asv80s0983n3 chxfh94ynfsp);;
      2) order=(asv80s0983n3 chxfh94ynfsp original);;
      3) order=(chxfh94ynfsp original asv80s0983n3);;
    esac
    for variant in "${order[@]}"; do
      dest="$out/$series.$round.$variant"
      mkdir -p "$dest/tmp" "$dest/cache"
      export TMPDIR="$dest/tmp" XDG_CACHE_HOME="$dest/cache"
      cp "$out/$variant.ts" "$file"
      cp "$out/original.test.ts" "$testfile"
      args=()
      if [[ $series != default ]]; then args+=(--testTimeout=60000); fi
      if [[ $series = probe ]]; then
        patch --batch --fuzz=0 -p1 < "$patches/observe.diff"
        export OBSERVE_COMPARISONS="$dest/comparisons.json"
      fi
      # One fresh CLI process per file and per physical replacement.
      node "$here/lib/time-perfectionist.ts" "$dest" node node_modules/vitest/vitest.mjs run "$testfile" \
        --reporter=json "--outputFile=$dest/vitest.json" "${args[@]}"
      for cache in .cache .vite .vite-temp .vitest-cache; do
        if [[ -e node_modules/$cache ]]; then mv "node_modules/$cache" "$dest/"; fi
      done
    done
  done
done
cp "$out/original.ts" "$file"
cp "$out/original.test.ts" "$testfile"
