#!/usr/bin/env bash
# Built source checkouts, each with the dogfood config. Output goes outside.
set -euo pipefail
root=$PWD
out=$root/repeat-real
mkdir -p "$out"
measure=$root/bench/harness/lib/measure.ts
for v in control hash; do
  (
    cd "real-$v"
    node bin/mootant.js list core/git --json > "$out/$v.json"
    id=$(node -p "require('$out/$v.json').mutants[0].id")
    node bin/mootant.js run core/git --config mootant.git.config.ts --mutant "$id" --concurrency 1 --json --verbose --all > "$out/$v.prime" 2> "$out/$v.prime.err"
  )
done
for n in 1 2 3 4 5; do
  order=(control hash lazy)
  if (( n % 2 == 0 )); then order=(lazy hash control); fi
  for v in "${order[@]}";do
    (
      cd "real-$v"
      if [[ $v != hash ]]; then
        node "$measure" "$out/list-$v-$n" node bin/mootant.js list core --json
        node "$measure" "$out/small-$v-$n" node bin/mootant.js list core/git --json
      fi
      if [[ $v != lazy ]]; then
        id=$(node -p "require('$out/$v.json').mutants[0].id")
        node "$measure" "$out/warm-$v-$n" node bin/mootant.js run core/git --config mootant.git.config.ts --mutant "$id" --concurrency 1 --json --verbose --all
      fi
    )
  done
done
